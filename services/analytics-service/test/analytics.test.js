const test = require("node:test");
const assert = require("node:assert/strict");
const {
    parseEvent,
    persistWithRetry,
    publishToDlq
} = require("../src/kafka.consumer");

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
