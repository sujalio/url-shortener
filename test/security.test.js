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
