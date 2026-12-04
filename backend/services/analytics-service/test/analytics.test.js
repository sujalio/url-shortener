const test = require("node:test");
const assert = require("node:assert/strict");
const {
    parseEvent,
    persistWithRetry,
    publishToDlq
} = require("../src/kafka.consumer");
const RedirectEvent = require("../src/redirect-event.model");
const { getAnalytics } = require("../src/analytics.query");
const { register, startObservabilityServer } = require("../src/observability");

const counter = () => {
    let value = 0;
    return {
        inc: () => { value += 1; },
        value: () => value
    };
};

const createMetrics = () => ({
    eventsPersisted: counter(),
    persistenceFailures: counter(),
    dlqEvents: counter()
});

const message = (value) => ({ value: Buffer.from(value), offset: "4" });

test("parses and persists a valid analytics event", async () => {
    const testMetrics = createMetrics();
    let persisted;
    const validMessage = message(JSON.stringify({
        shortCode: "valid",
        timestamp: "2026-01-01T00:00:00.000Z"
    }));

    const parsed = parseEvent(validMessage);
    assert.equal(parsed.shortCode, "valid");
    assert.equal(parsed.timestamp.toISOString(), "2026-01-01T00:00:00.000Z");

    const result = await persistWithRetry(validMessage, {
        model: { create: async (event) => { persisted = event; } },
        serviceLog: () => {},
        serviceMetrics: testMetrics
    });

    assert.equal(result.persisted, true);
    assert.equal(persisted.shortCode, "valid");
    assert.equal(testMetrics.eventsPersisted.value(), 1);
});

test("retries transient persistence failures with bounded delays", async () => {
    const testMetrics = createMetrics();
    const delays = [];
    let attempts = 0;
    const result = await persistWithRetry(message(JSON.stringify({
        shortCode: "retry",
        timestamp: "2026-01-01T00:00:00.000Z"
    })), {
        model: {
            create: async () => {
                attempts += 1;
                if (attempts < 3) {
                    throw new Error("Mongo unavailable");
                }
            }
        },
        wait: async (milliseconds) => { delays.push(milliseconds); },
        serviceLog: () => {},
        serviceMetrics: testMetrics
    });

    assert.equal(result.persisted, true);
    assert.equal(attempts, 3);
    assert.deepEqual(delays, [200, 400]);
    assert.equal(testMetrics.persistenceFailures.value(), 2);
});

test("marks malformed events invalid after bounded attempts", async () => {
    const testMetrics = createMetrics();
    const delays = [];
    let createCalls = 0;
    const result = await persistWithRetry(message("not-json"), {
        model: { create: async () => { createCalls += 1; } },
        wait: async (milliseconds) => { delays.push(milliseconds); },
        serviceLog: () => {},
        serviceMetrics: testMetrics
    });

    assert.equal(result.persisted, false);
    assert.equal(result.invalid, true);
    assert.equal(createCalls, 0);
    assert.deepEqual(delays, [200, 400]);
    assert.equal(testMetrics.persistenceFailures.value(), 0);
});

test("publishes original poison-event context to the DLQ", async () => {
    const testMetrics = createMetrics();
    let record;
    await publishToDlq({
        batch: { topic: "redirect-events", partition: 0 },
        message: message("not-json"),
        error: new Error("Redirect event is not valid JSON"),
        producerClient: {
            send: async (payload) => { record = payload; }
        },
        serviceMetrics: testMetrics
    });

    assert.equal(record.topic, "redirect-events-dlq");
    const context = JSON.parse(record.messages[0].value);
    assert.equal(context.originalEvent, "not-json");
    assert.equal(context.sourceTopic, "redirect-events");
    assert.equal(context.partition, 0);
    assert.equal(context.offset, "4");
    assert.match(context.error, /not valid JSON/);
    assert.equal(testMetrics.dlqEvents.value(), 1);
});

test("analytics index supports code and timestamp queries", () => {
    assert.ok(RedirectEvent.schema.indexes().some(([keys]) =>
        keys.shortCode === 1 && keys.timestamp === 1
    ));
});

test("returns zero counts when a code has no events", async () => {
    const model = {
        countDocuments: async () => 0,
        aggregate: async () => []
    };

    assert.deepEqual(await getAnalytics("999", { model }), {
        shortCode: "999",
        totalClicks: 0,
        clicksLast7Days: 0,
        dailyClicks: []
    });
});

test("counts all clicks and groups only the rolling seven-day window by UTC date", async () => {
    const now = new Date("2026-10-02T12:00:00.000Z");
    const records = [
        { shortCode: "6", timestamp: new Date("2026-09-25T11:59:59.999Z") },
        { shortCode: "6", timestamp: new Date("2026-09-25T12:00:00.000Z") },
        { shortCode: "6", timestamp: new Date("2026-10-01T23:59:59.000Z") },
        { shortCode: "6", timestamp: new Date("2026-10-02T00:00:01.000Z") },
        { shortCode: "6", timestamp: new Date("2026-10-02T11:59:59.000Z") },
        { shortCode: "6", timestamp: new Date("2026-10-02T12:00:00.001Z") },
        { shortCode: "other", timestamp: new Date("2026-10-02T10:00:00.000Z") }
    ];
    const model = {
        countDocuments: async ({ shortCode }) =>
            records.filter((record) => record.shortCode === shortCode).length,
        aggregate: async (pipeline) => {
            const filter = pipeline[0].$match;
            assert.equal(filter.timestamp.$gte.toISOString(), "2026-09-25T12:00:00.000Z");
            assert.equal(filter.timestamp.$lte.toISOString(), now.toISOString());
            assert.equal(pipeline[1].$group._id.$dateToString.timezone, "UTC");
            assert.deepEqual(pipeline[2], { $sort: { _id: 1 } });

            const grouped = new Map();
            for (const record of records) {
                if (record.shortCode !== filter.shortCode ||
                    record.timestamp < filter.timestamp.$gte ||
                    record.timestamp > filter.timestamp.$lte) {
                    continue;
                }
                const date = record.timestamp.toISOString().slice(0, 10);
                grouped.set(date, (grouped.get(date) || 0) + 1);
            }
            return [...grouped].sort(([a], [b]) => a.localeCompare(b))
                .map(([_id, clicks]) => ({ _id, clicks }));
        }
    };

    assert.deepEqual(await getAnalytics("6", { model, now }), {
        shortCode: "6",
        totalClicks: 6,
        clicksLast7Days: 4,
        dailyClicks: [
            { date: "2026-09-25", clicks: 1 },
            { date: "2026-10-01", clicks: 1 },
            { date: "2026-10-02", clicks: 2 }
        ]
    });
});

test("analytics HTTP route preserves request IDs, validates paths, and records bounded metrics", async (t) => {
    const calls = [];
    const server = startObservabilityServer({
        port: 0,
        isReady: () => true,
        queryAnalytics: async (shortCode) => {
            calls.push(shortCode);
            return { shortCode, totalClicks: 2, clicksLast7Days: 1, dailyClicks: [] };
        }
    });
    t.after(() => new Promise((resolve) => server.close(resolve)));
    await new Promise((resolve) => server.once("listening", resolve));
    const base = `http://127.0.0.1:${server.address().port}`;

    const response = await fetch(`${base}/api/analytics/6?view=daily`, {
        headers: { "X-Request-ID": "analytics-test-id" }
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-request-id"), "analytics-test-id");
    assert.equal((await response.json()).totalClicks, 2);
    assert.deepEqual(calls, ["6"]);

    const generated = await fetch(`${base}/api/analytics/999`);
    assert.match(generated.headers.get("x-request-id"), /^[0-9a-f-]{36}$/);

    const invalid = await fetch(`${base}/api/analytics/%`);
    assert.equal(invalid.status, 400);
    assert.deepEqual(await invalid.json(), { message: "Invalid short code" });
    const unsupported = await fetch(`${base}/api/analytics/6`, { method: "POST" });
    assert.equal(unsupported.status, 405);
    const unknown = await fetch(`${base}/api/unknown`);
    assert.equal(unknown.status, 404);
    assert.deepEqual(calls, ["6", "999"]);

    const metricsResponse = await fetch(`${base}/metrics`);
    assert.equal(metricsResponse.status, 200);
    const exposition = await metricsResponse.text();
    assert.match(exposition, /analytics_queries_total\{[^\n]*status_class="2xx"[^\n]*\} 2/);
    assert.match(exposition, /analytics_queries_total\{[^\n]*status_class="4xx"[^\n]*\} 2/);
    assert.match(exposition, /analytics_query_duration_seconds/);
    assert.match(exposition, /route="\/api\/analytics\/:shortCode"/);
    assert.doesNotMatch(exposition, /route="\/api\/analytics\/999"/);
});

test("analytics query failures return a controlled 503 without internal details", async (t) => {
    const server = startObservabilityServer({
        port: 0,
        isReady: () => true,
        queryAnalytics: async () => {
            throw new Error("mongodb://user:secret@mongo:27017/private");
        }
    });
    t.after(() => new Promise((resolve) => server.close(resolve)));
    await new Promise((resolve) => server.once("listening", resolve));

    const response = await fetch(
        `http://127.0.0.1:${server.address().port}/api/analytics/6`
    );
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), {
        message: "Analytics temporarily unavailable"
    });
});
