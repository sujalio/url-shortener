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
