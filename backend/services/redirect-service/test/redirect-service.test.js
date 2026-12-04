const test = require("node:test");
const assert = require("node:assert/strict");
const { createRedirectService } = require("../src/services/redirect.service");
const { createRedirectController } = require("../src/controllers/redirect.controller");
const { createPublisher } = require("../src/config/kafka");

const counter = () => {
    let value = 0;
    return {
        inc: () => { value += 1; },
        value: () => value
    };
};

const createMetrics = () => ({
    cacheHits: counter(),
    cacheMisses: counter(),
    urlServiceFailures: counter(),
    kafkaPublishFailures: counter()
});

const jsonResponse = (body, status = 200) => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body
});

test("returns a cached URL without calling URL Service", async () => {
    const testMetrics = createMetrics();
    const service = createRedirectService({
        redisClient: {
            isReady: true,
            get: async () => JSON.stringify({
                originalUrl: "https://example.com/cached",
                expiresAt: null
            })
        },
        fetchImpl: async () => assert.fail("URL Service should not be called"),
        urlServiceUrl: "http://url-service",
        serviceLog: () => {},
        serviceMetrics: testMetrics
    });

    assert.equal(
        await service.getOriginalUrl("cached", { requestId: "cache-hit" }),
        "https://example.com/cached"
    );
    assert.equal(testMetrics.cacheHits.value(), 1);
    assert.equal(testMetrics.cacheMisses.value(), 0);
});

test("redirects from a cache entry with future expiration", async () => {
    const testMetrics = createMetrics();
    const service = createRedirectService({
        redisClient: {
            isReady: true,
            get: async () => JSON.stringify({
                originalUrl: "https://example.com/future",
                expiresAt: "2026-10-10T18:00:00.000Z"
            })
        },
        fetchImpl: async () => assert.fail("URL Service should not be called"),
        serviceLog: () => {},
        serviceMetrics: testMetrics,
        now: () => Date.parse("2026-10-02T00:00:00Z")
    });

    assert.equal(await service.getOriginalUrl("future"), "https://example.com/future");
    assert.equal(testMetrics.cacheHits.value(), 1);
});

test("deletes an expired cached entry and returns 410 without URL lookup", async () => {
    const testMetrics = createMetrics();
    const deleted = [];
    const service = createRedirectService({
        redisClient: {
            isReady: true,
            get: async () => JSON.stringify({
                originalUrl: "https://example.com/expired",
                expiresAt: "2026-10-02T00:00:00.000Z"
            }),
            del: async (code) => { deleted.push(code); }
        },
        fetchImpl: async () => assert.fail("URL Service should not be called"),
        serviceLog: () => {},
        serviceMetrics: testMetrics,
        now: () => Date.parse("2026-10-02T00:00:00Z")
    });

    await assert.rejects(
        service.getOriginalUrl("expired"),
        (error) => error.status === 410 && error.message === "URL has expired"
    );
    assert.deepEqual(deleted, ["expired"]);
    assert.equal(testMetrics.cacheMisses.value(), 0);
});

test("resolves a cache miss, propagates request ID, and populates Redis", async () => {
    const testMetrics = createMetrics();
    let cached;
    let propagatedRequestId;
    const service = createRedirectService({
        redisClient: {
            isReady: true,
            get: async () => null,
            set: async (code, url) => { cached = { code, url }; }
        },
        fetchImpl: async (url, options) => {
            propagatedRequestId = options.headers["X-Request-ID"];
            return jsonResponse({
                originalUrl: "https://example.com/source",
                expiresAt: null
            });
        },
        urlServiceUrl: "http://url-service",
        serviceLog: () => {},
        serviceMetrics: testMetrics
    });

    const result = await service.getOriginalUrl("miss", { requestId: "propagated-id" });

    assert.equal(result, "https://example.com/source");
    assert.equal(propagatedRequestId, "propagated-id");
    assert.deepEqual(cached, {
        code: "miss",
        url: JSON.stringify({ originalUrl: "https://example.com/source", expiresAt: null })
    });
    assert.equal(testMetrics.cacheMisses.value(), 1);
});

test("legacy raw-string cache entries fall back to URL Service and are replaced", async () => {
    const testMetrics = createMetrics();
    let stored;
    let lookups = 0;
    const service = createRedirectService({
        redisClient: {
            isReady: true,
            get: async () => "https://example.com/legacy",
            set: async (code, value) => { stored = { code, value }; }
        },
        fetchImpl: async () => {
            lookups += 1;
            return jsonResponse({
                originalUrl: "https://example.com/current",
                expiresAt: null
            });
        },
        urlServiceUrl: "http://url-service",
        serviceLog: () => {},
        serviceMetrics: testMetrics
    });

    assert.equal(await service.getOriginalUrl("legacy"), "https://example.com/current");
    assert.equal(lookups, 1);
    assert.deepEqual(stored, {
        code: "legacy",
        value: JSON.stringify({ originalUrl: "https://example.com/current", expiresAt: null })
    });
    assert.equal(testMetrics.cacheHits.value(), 0);
    assert.equal(testMetrics.cacheMisses.value(), 1);
});

test("URL Service 410 is propagated without retries or cache writes", async () => {
    const testMetrics = createMetrics();
    let lookups = 0;
    const service = createRedirectService({
        redisClient: {
            isReady: true,
            get: async () => null,
            set: async () => assert.fail("Expired URL must not be cached")
        },
        fetchImpl: async () => {
            lookups += 1;
            return jsonResponse({ message: "URL has expired" }, 410);
        },
        urlServiceUrl: "http://url-service",
        serviceLog: () => {},
        serviceMetrics: testMetrics
    });

    await assert.rejects(
        service.getOriginalUrl("expired"),
        (error) => error.status === 410 && error.message === "URL has expired"
    );
    assert.equal(lookups, 1);
    assert.equal(testMetrics.urlServiceFailures.value(), 0);
});

test("falls back to URL Service when Redis is unavailable", async () => {
    const testMetrics = createMetrics();
    const service = createRedirectService({
        redisClient: { isReady: false },
        fetchImpl: async () => jsonResponse({
            originalUrl: "https://example.com/fallback",
            expiresAt: null
        }),
        urlServiceUrl: "http://url-service",
        serviceLog: () => {},
        serviceMetrics: testMetrics
    });

    assert.equal(
        await service.getOriginalUrl("fallback"),
        "https://example.com/fallback"
    );
    assert.equal(testMetrics.cacheMisses.value(), 1);
});

test("bounds URL Service retries and returns controlled 503", async () => {
    const testMetrics = createMetrics();
    const delays = [];
    let attempts = 0;
    const service = createRedirectService({
        redisClient: { isReady: false },
        fetchImpl: async () => {
            attempts += 1;
            throw new Error("connection refused");
        },
        wait: async (milliseconds) => { delays.push(milliseconds); },
        urlServiceUrl: "http://url-service",
        serviceLog: () => {},
        serviceMetrics: testMetrics
    });

    await assert.rejects(
        service.getOriginalUrl("unavailable"),
        (error) => error.status === 503 &&
            error.message === "URL Service is temporarily unavailable"
    );
    assert.equal(attempts, 3);
    assert.deepEqual(delays, [100, 200]);
    assert.equal(testMetrics.urlServiceFailures.value(), 1);
});

test("Kafka publication failure does not break a successful redirect", async () => {
    const controller = createRedirectController({
        service: {
            getOriginalUrl: async () => "https://example.com/redirect"
        },
        publisher: async () => false
    });
    const req = {
        params: { code: "ok" },
        requestId: "redirect-test"
    };
    let redirectedTo;
    const res = {
        redirect: (url) => { redirectedTo = url; }
    };

    await controller(req, res, assert.fail);
    assert.equal(redirectedTo, "https://example.com/redirect");
});

test("an expired redirect does not publish a Kafka event", async () => {
    let publications = 0;
    const controller = createRedirectController({
        service: {
            getOriginalUrl: async () => {
                const error = new Error("URL has expired");
                error.status = 410;
                error.expose = true;
                throw error;
            }
        },
        publisher: async () => { publications += 1; }
    });
    let forwardedError;
    await controller(
        { params: { code: "expired" }, requestId: "expired-test" },
        { redirect: () => assert.fail("Expired URL must not redirect") },
        (error) => { forwardedError = error; }
    );

    assert.equal(forwardedError.status, 410);
    assert.equal(publications, 0);
});

test("Kafka publisher reports success and bounded failure", async () => {
    const testMetrics = createMetrics();
    const published = createPublisher({
        producerClient: { send: async () => {} },
        connect: async () => true,
        serviceLog: () => {},
        serviceMetrics: testMetrics
    });
    assert.equal(await published({ shortCode: "ok" }), true);

    const unavailable = createPublisher({
        producerClient: { send: async () => assert.fail("send should not run") },
        connect: async () => false,
        serviceLog: () => {},
        serviceMetrics: testMetrics
    });
    assert.equal(await unavailable({ shortCode: "ok" }), false);
    assert.equal(testMetrics.kafkaPublishFailures.value(), 1);
});
