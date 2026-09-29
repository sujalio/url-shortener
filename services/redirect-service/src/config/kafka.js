const { Kafka, Partitioners } = require("kafkajs");
const { log, metrics } = require("../observability");

const brokers = (process.env.KAFKA_BROKERS || "localhost:9092")
    .split(",")
    .map((broker) => broker.trim())
    .filter(Boolean);
const topic = process.env.KAFKA_TOPIC || "redirect-events";
const PUBLISH_WAIT_TIMEOUT_MS = 1500;

const kafka = new Kafka({
    clientId: "redirect-service",
    brokers,
    connectionTimeout: 1000,
    requestTimeout: 1000,
    retry: {
        initialRetryTime: 100,
        maxRetryTime: 500,
        retries: 2
    }
});
const producer = kafka.producer({
    createPartitioner: Partitioners.DefaultPartitioner
});

let connected = false;
let connectionPromise;

const connectKafka = async () => {
    if (connected) {
        return true;
    }

    if (!connectionPromise) {
        connectionPromise = producer.connect()
            .then(() => {
                connected = true;
                log("info", "kafka_producer_connected");
                return true;
            })
            .catch((error) => {
                log("error", "kafka_producer_connection_failed", {
                    error: error.message
                });
                return false;
            })
            .finally(() => {
                connectionPromise = null;
            });
    }

    return connectionPromise;
};

const createPublisher = ({
    producerClient,
    connect,
    publishWaitTimeoutMs = PUBLISH_WAIT_TIMEOUT_MS,
    serviceLog = log,
    serviceMetrics = metrics
}) => async (event, { requestId } = {}) => {
    const isConnected = await connect();
    let failureRecorded = false;
    const recordFailure = (failureEvent, error) => {
        if (failureRecorded) {
            return;
        }

        failureRecorded = true;
        serviceMetrics.kafkaPublishFailures.inc();
        serviceLog("error", failureEvent, {
            requestId,
            shortCode: event.shortCode,
            error
        });
    };

    if (!isConnected) {
        recordFailure("kafka_publish_unavailable", "Kafka is unavailable");
        return false;
    }

    let timeoutId;
    const sendResult = producerClient.send({
        topic,
        messages: [
            { value: JSON.stringify(event) }
        ]
    }).then(
        () => ({ published: true }),
        (error) => {
            recordFailure("kafka_publish_failed", error.message);
            return { published: false, error };
        }
    );
    const timeoutResult = new Promise((resolve) => {
        timeoutId = setTimeout(() => {
            resolve({ published: false, timedOut: true });
        }, publishWaitTimeoutMs);
    });

    const result = await Promise.race([sendResult, timeoutResult]);
    clearTimeout(timeoutId);

    if (result.published) {
        return true;
    }

    if (result.timedOut) {
        recordFailure(
            "kafka_publish_timed_out",
            `Publish exceeded ${publishWaitTimeoutMs}ms`
        );
    }

    return false;
};

const publishRedirectEvent = createPublisher({
    producerClient: producer,
    connect: connectKafka
});

module.exports = { connectKafka, createPublisher, publishRedirectEvent };
