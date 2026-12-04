const test = require("node:test");
const assert = require("node:assert/strict");

const BASE_URL = process.env.BASE_URL || "http://localhost:8080";

const postJson = (body) => fetch(`${BASE_URL}/api/url/shorten`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
});

test("public edge accepts a valid URL and preserves normal redirects", async () => {
    const destination = "https://example.com/security-phase-8";
    const created = await postJson({ originalUrl: destination });
    assert.equal(created.status, 200);

    const { shortuRL } = await created.json();
    const shortCode = new URL(shortuRL).pathname.split("/").pop();
    const redirected = await fetch(`${BASE_URL}/api/url/${shortCode}`, {
        redirect: "manual"
    });

    assert.equal(redirected.status, 302);
    assert.equal(redirected.headers.get("location"), destination);
});

test("public edge rejects invalid and oversized input", async () => {
    const invalid = await postJson({ originalUrl: "javascript:alert(1)" });
    assert.equal(invalid.status, 400);

    const oversized = await postJson({
        originalUrl: "https://example.com",
        padding: "x".repeat(5000)
    });
    assert.equal(oversized.status, 413);
    assert.deepEqual(await oversized.json(), { message: "Request body is too large" });
});

test("public edge blocks internal routes and returns security headers", async () => {
    const response = await fetch(`${BASE_URL}/internal/url/security-test`);

    assert.equal(response.status, 404);
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.equal(response.headers.get("x-frame-options"), "DENY");
    assert.equal(response.headers.get("referrer-policy"), "no-referrer");
    assert.equal(
        response.headers.get("permissions-policy"),
        "camera=(), microphone=(), geolocation=()"
    );
    assert.equal(response.headers.get("server"), "nginx");
    assert.equal(response.headers.has("x-powered-by"), false);
});

test("analytics query is available through Nginx for a code with a known click", async () => {
    const created = await postJson({
        originalUrl: "https://example.com/analytics-query-integration"
    });
    assert.equal(created.status, 200);
    const shortCode = new URL((await created.json()).shortuRL).pathname.split("/").pop();
    const redirected = await fetch(`${BASE_URL}/api/url/${shortCode}`, {
        redirect: "manual"
    });
    assert.equal(redirected.status, 302);

    let response;
    let body;
    for (let attempt = 0; attempt < 30; attempt += 1) {
        response = await fetch(`${BASE_URL}/api/analytics/${shortCode}`, {
            headers: { "X-Request-ID": "analytics-integration-test" }
        });
        assert.equal(response.status, 200);
        body = await response.json();
        if (body.totalClicks >= 1) {
            break;
        }
        await new Promise((resolve) => setTimeout(resolve, 200));
    }

    assert.equal(response.headers.get("x-request-id"), "analytics-integration-test");
    assert.equal(body.shortCode, shortCode);
    assert.equal(body.totalClicks, 1);
    assert.equal(body.clicksLast7Days, 1);
    assert.equal(body.dailyClicks.length, 1);
    assert.match(body.dailyClicks[0].date, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(body.dailyClicks[0].clicks, 1);
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
});

test("expiration stops redirects and events while preserving historical analytics", async () => {
    const expiresAt = new Date(Date.now() + 12000).toISOString();
    const created = await postJson({
        originalUrl: "https://example.com/expiration-integration",
        expiresAt
    });
    assert.equal(created.status, 200);
    const creation = await created.json();
    assert.equal(creation.expiresAt, expiresAt);
    const shortCode = new URL(creation.shortuRL).pathname.split("/").pop();

    const before = await fetch(`${BASE_URL}/api/url/${shortCode}`, {
        redirect: "manual"
    });
    assert.equal(before.status, 302);
    assert.equal(before.headers.get("location"),
        "https://example.com/expiration-integration");

    let analytics;
    for (let attempt = 0; attempt < 30; attempt += 1) {
        const response = await fetch(`${BASE_URL}/api/analytics/${shortCode}`);
        assert.equal(response.status, 200);
        analytics = await response.json();
        if (analytics.totalClicks === 1) {
            break;
        }
        await new Promise((resolve) => setTimeout(resolve, 200));
    }
    assert.equal(analytics.totalClicks, 1);
    assert.equal(analytics.clicksLast7Days, 1);

    await new Promise((resolve) => setTimeout(
        resolve,
        Math.max(0, Date.parse(expiresAt) - Date.now() + 100)
    ));
    const expiredFromCache = await fetch(`${BASE_URL}/api/url/${shortCode}`, {
        redirect: "manual"
    });
    assert.equal(expiredFromCache.status, 410);
    assert.deepEqual(await expiredFromCache.json(), { message: "URL has expired" });

    const expiredFromSource = await fetch(`${BASE_URL}/api/url/${shortCode}`, {
        redirect: "manual"
    });
    assert.equal(expiredFromSource.status, 410);
    assert.deepEqual(await expiredFromSource.json(), { message: "URL has expired" });

    const historical = await fetch(`${BASE_URL}/api/analytics/${shortCode}`);
    assert.equal(historical.status, 200);
    const history = await historical.json();
    assert.equal(history.totalClicks, 1);
    assert.equal(history.clicksLast7Days, 1);
    assert.equal(history.dailyClicks.reduce((sum, day) => sum + day.clicks, 0), 1);
});

test("URL creation rate limit returns 429 after the configured burst", async () => {
    const responses = await Promise.all(
        Array.from({ length: 120 }, () => postJson({}))
    );
    const statuses = responses.map((response) => response.status);
    const acceptedByNginx = statuses.filter((status) => status !== 429).length;

    assert.ok(statuses.includes(429), "expected the public edge to return 429");
    assert.ok(acceptedByNginx <= 101, "more requests passed than the configured burst");
    assert.ok(statuses.every((status) => status === 400 || status === 429));
});
