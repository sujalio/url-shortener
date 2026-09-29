const test = require("node:test");
const assert = require("node:assert/strict");
const repository = require("../src/repositories/url.repository");
const urlService = require("../src/services/url.service");
const app = require("../src/app");

const originalRepository = {
    create: repository.create,
    updatedCode: repository.updatedCode,
    findByCode: repository.findByCode
};

test.afterEach(() => {
    Object.assign(repository, originalRepository);
});

const startTestServer = async (t) => {
    const server = app.listen(0);
    t.after(() => new Promise((resolve) => server.close(resolve)));
    await new Promise((resolve) => server.once("listening", resolve));
    return `http://127.0.0.1:${server.address().port}`;
};

const postJson = (baseUrl, body) => fetch(`${baseUrl}/api/url/shorten`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
});

test("creates a short URL with the existing response format", async () => {
    let update;
    repository.create = async () => 63;
    repository.updatedCode = async (id, code) => {
        update = { id, code };
    };

    const result = await urlService.createShortUrl("https://example.com/test");

    assert.deepEqual(result, { shortuRL: "http://localhost:8080/api/url/11" });
    assert.deepEqual(update, { id: 63, code: "11" });
});

test("accepts valid http and https URLs", async () => {
    let nextId = 1;
    repository.create = async () => nextId++;
    repository.updatedCode = async () => {};

    await assert.doesNotReject(urlService.createShortUrl("http://example.com/path"));
    await assert.doesNotReject(urlService.createShortUrl("https://example.com/path?q=1"));
});

test("rejects missing, non-string, malformed, and unsupported URLs", async () => {
    const invalidInputs = [
        { value: undefined, message: /required/ },
        { value: 42, message: /must be a string/ },
        { value: "not a URL", message: /valid URL/ },
        { value: "javascript:alert(1)", message: /http or https/ },
        { value: "data:text/plain,test", message: /http or https/ },
        { value: "file:///tmp/test", message: /http or https/ },
        { value: "ftp://example.com/file", message: /http or https/ }
    ];

    for (const input of invalidInputs) {
        await assert.rejects(
            urlService.createShortUrl(input.value),
            (error) => error.status === 400 && input.message.test(error.message)
        );
    }
});

test("rejects URLs longer than 2048 characters", async () => {
    const oversizedUrl = `https://example.com/${"a".repeat(2049)}`;

    await assert.rejects(
        urlService.createShortUrl(oversizedUrl),
        (error) => error.status === 400 && /2048/.test(error.message)
    );
});

test("returns controlled errors for oversized and malformed JSON bodies", async (t) => {
    const baseUrl = await startTestServer(t);
    const oversized = await postJson(baseUrl, {
        originalUrl: "https://example.com",
        padding: "x".repeat(5000)
    });
    assert.equal(oversized.status, 413);
    assert.deepEqual(await oversized.json(), { message: "Request body is too large" });

    const malformed = await fetch(`${baseUrl}/api/url/shorten`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{not-json"
    });
    assert.equal(malformed.status, 400);
    assert.deepEqual(await malformed.json(), { message: "Invalid JSON body" });
});

test("does not expose internal error details", async (t) => {
    repository.create = async () => {
        throw new Error("mongodb://user:secret@mongo:27017 C:\\private\\service.js");
    };
    const baseUrl = await startTestServer(t);
    const response = await postJson(baseUrl, {
        originalUrl: "https://example.com/internal-error"
    });
    const body = await response.text();

    assert.equal(response.status, 500);
    assert.equal(body, JSON.stringify({ message: "Internal server error" }));
    assert.doesNotMatch(body, /mongodb|secret|private|service\.js/i);
});

test("looks up an existing short code", async () => {
    repository.findByCode = async () => ({ originalUrl: "https://example.com/found" });

    assert.equal(
        await urlService.getOriginalUrl("found"),
        "https://example.com/found"
    );
});

test("rejects a nonexistent short code with existing semantics", async () => {
    repository.findByCode = async () => null;

    await assert.rejects(
        urlService.getOriginalUrl("missing"),
        /URL Not Found\.\.\./
    );
});

test("health endpoints return and preserve request IDs", async (t) => {
    const server = app.listen(0);
    t.after(() => new Promise((resolve) => server.close(resolve)));
    await new Promise((resolve) => server.once("listening", resolve));
    const { port } = server.address();

    const supplied = await fetch(`http://127.0.0.1:${port}/health`, {
        headers: { "X-Request-ID": "url-test-request" }
    });
    assert.equal(supplied.status, 200);
    assert.equal(supplied.headers.get("x-request-id"), "url-test-request");
    assert.deepEqual(await supplied.json(), { status: "ok", service: "url-service" });

    const generated = await fetch(`http://127.0.0.1:${port}/health`);
    assert.match(generated.headers.get("x-request-id"), /^[0-9a-f-]{36}$/);

    const readiness = await fetch(`http://127.0.0.1:${port}/ready`);
    assert.equal(readiness.status, 503);
});
