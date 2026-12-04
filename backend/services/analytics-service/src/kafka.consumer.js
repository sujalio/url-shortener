const { Kafka, Partitioners } = require("kafkajs");
const RedirectEvent = require("./redirect-event.model");
const { log, metrics } = require("./observability");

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
let kafkaReady = false;

consumer.on(consumer.events.CONNECT, () => {
    kafkaReady = true;
    log("info", "kafka_consumer_connected");
});
consumer.on(consumer.events.DISCONNECT, () => {
    kafkaReady = false;
    log("warn", "kafka_consumer_disconnected");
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

const persistWithRetry = async (message, {
    model = RedirectEvent,
    wait = delay,
    serviceLog = log,
    serviceMetrics = metrics
} = {}) => {
    let lastError;

    for (let attempt = 1; attempt <= PERSISTENCE_MAX_ATTEMPTS; attempt += 1) {
        try {
            const event = parseEvent(message);
            await model.create(event);
            serviceMetrics.eventsPersisted.inc();
            serviceLog("info", "analytics_event_persisted", {
                shortCode: event.shortCode
            });
            return { persisted: true };
        } catch (error) {
            lastError = error;
            const invalid = error instanceof InvalidEventError;
            if (!invalid) {
                serviceMetrics.persistenceFailures.inc();
            }
            serviceLog("error", invalid
                ? "invalid_analytics_event_attempt_failed"
                : "analytics_persistence_attempt_failed", {
                attempt,
                maxAttempts: PERSISTENCE_MAX_ATTEMPTS,
                errorName: error.name,
                errorCode: error.code
            });

            if (attempt < PERSISTENCE_MAX_ATTEMPTS) {
                await wait(PERSISTENCE_RETRY_DELAY_MS * attempt);
            }
        }
    }

    return {
        persisted: false,
        invalid: lastError instanceof InvalidEventError,
        error: lastError
    };
};

const publishToDlq = async ({
    batch,
    message,
    error,
    producerClient = dlqProducer,
    serviceMetrics = metrics
}) => {
    await producerClient.send({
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
    serviceMetrics.dlqEvents.inc();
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
            log("error", "analytics_consumer_resume_failed", {
                errorName: error.name,
                errorCode: error.code
            });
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
                        log("warn", "invalid_event_published_to_dlq", {
                            partition: batch.partition,
                            offset: message.offset,
                            errorName: result.error.name,
                            errorCode: result.error.code
                        });
                    } catch (error) {
                        log("error", "dlq_publish_failed", {
                            partition: batch.partition,
                            offset: message.offset,
                            errorName: error.name,
                            errorCode: error.code
                        });
                        retryUncommittedMessage({ batch, message, pause });
                        return;
                    }
                } else if (!result.persisted) {
                    log("error", "analytics_event_uncommitted", {
                        partition: batch.partition,
                        offset: message.offset,
                        errorName: result.error.name,
                        errorCode: result.error.code
                    });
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

module.exports = {
    isKafkaReady: () => kafkaReady,
    parseEvent,
    persistWithRetry,
    publishToDlq,
    startConsumer
};
