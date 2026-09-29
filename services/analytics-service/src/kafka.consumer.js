const { Kafka, Partitioners } = require("kafkajs");
const RedirectEvent = require("./redirect-event.model");

const brokers = (process.env.KAFKA_BROKERS || "localhost:9092")
    .split(",")
    .map((broker) => broker.trim())
    .filter(Boolean);
const topic = process.env.KAFKA_TOPIC || "redirect-events";
const dlqTopic = process.env.KAFKA_DLQ_TOPIC || "redirect-events-dlq";
const groupId = process.env.KAFKA_CONSUMER_GROUP || "analytics-service";
const PERSISTENCE_MAX_ATTEMPTS = 3;
const PERSISTENCE_RETRY_DELAY_MS = 200;
const CONSUMER_RECOVERY_DELAY_MS = 1000;

const kafka = new Kafka({
    clientId: "analytics-service",
    brokers,
    connectionTimeout: 1000,
    requestTimeout: 1000,
    retry: {
        initialRetryTime: 300,
        maxRetryTime: 1000,
        retries: 5
    }
});
const consumer = kafka.consumer({ groupId });
const dlqProducer = kafka.producer({
    allowAutoTopicCreation: false,
    createPartitioner: Partitioners.DefaultPartitioner
});

class InvalidEventError extends Error {}

const delay = (milliseconds) => new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
});

const parseEvent = (message) => {
    let event;

    try {
        event = JSON.parse(message.value.toString());
    } catch (error) {
        throw new InvalidEventError("Redirect event is not valid JSON");
    }

    const timestamp = new Date(event?.timestamp);
    if (
        typeof event?.shortCode !== "string" ||
        !event.shortCode ||
        Number.isNaN(timestamp.getTime())
    ) {
        throw new InvalidEventError("Redirect event requires shortCode and timestamp");
    }

    return {
        shortCode: event.shortCode,
        timestamp
    };
};

const persistWithRetry = async (message) => {
    let lastError;

    for (let attempt = 1; attempt <= PERSISTENCE_MAX_ATTEMPTS; attempt += 1) {
        try {
            const event = parseEvent(message);
            await RedirectEvent.create(event);
            console.log("Analytics event persisted for code:", event.shortCode);
            return { persisted: true };
        } catch (error) {
            lastError = error;
            console.error(
                `Analytics persistence attempt ${attempt}/${PERSISTENCE_MAX_ATTEMPTS} failed:`,
                error.message
            );

            if (attempt < PERSISTENCE_MAX_ATTEMPTS) {
                await delay(PERSISTENCE_RETRY_DELAY_MS * attempt);
            }
        }
    }

    return {
        persisted: false,
        invalid: lastError instanceof InvalidEventError,
        error: lastError
    };
};

const publishToDlq = async ({ batch, message, error }) => {
    await dlqProducer.send({
        topic: dlqTopic,
        messages: [
            {
                value: JSON.stringify({
                    originalEvent: message.value?.toString() || null,
                    error: error.message,
                    sourceTopic: batch.topic,
                    partition: batch.partition,
                    offset: message.offset,
                    failedAt: new Date().toISOString()
                })
            }
        ]
    });
};

const retryUncommittedMessage = ({ batch, message, pause }) => {
    const resume = pause();
    consumer.seek({
        topic: batch.topic,
        partition: batch.partition,
        offset: message.offset
    });

    setTimeout(() => {
        try {
            resume();
        } catch (error) {
            console.error("Failed to resume analytics consumer:", error.message);
        }
    }, CONSUMER_RECOVERY_DELAY_MS);
};

const ensureTopic = async () => {
    const admin = kafka.admin();
    await admin.connect();

    try {
        await admin.createTopics({
            topics: [
                {
                    topic,
                    numPartitions: 1,
                    replicationFactor: 1
                },
                {
                    topic: dlqTopic,
                    numPartitions: 1,
                    replicationFactor: 1
                }
            ]
        });
    } finally {
        await admin.disconnect();
    }
};

const startConsumer = async () => {
    await ensureTopic();
    await dlqProducer.connect();
    await consumer.connect();
    await consumer.subscribe({ topic, fromBeginning: true });
    await consumer.run({
        autoCommit: false,
        eachBatchAutoResolve: false,
        eachBatch: async ({
            batch,
            heartbeat,
            isRunning,
            isStale,
            pause,
            resolveOffset
        }) => {
            for (const message of batch.messages) {
                if (!isRunning() || isStale()) {
                    break;
                }

                const result = await persistWithRetry(message);

                if (!result.persisted && result.invalid) {
                    try {
                        await publishToDlq({ batch, message, error: result.error });
                        console.error("Invalid analytics event published to DLQ");
                    } catch (error) {
                        console.error("DLQ publish failed; event remains uncommitted:", error.message);
                        retryUncommittedMessage({ batch, message, pause });
                        return;
                    }
                } else if (!result.persisted) {
                    console.error(
                        "Analytics MongoDB unavailable; event remains uncommitted:",
                        result.error.message
                    );
                    retryUncommittedMessage({ batch, message, pause });
                    return;
                }

                resolveOffset(message.offset);
                await consumer.commitOffsets([
                    {
                        topic: batch.topic,
                        partition: batch.partition,
                        offset: (BigInt(message.offset) + 1n).toString()
                    }
                ]);
                await heartbeat();
            }
        }
    });
};

module.exports = { startConsumer };
