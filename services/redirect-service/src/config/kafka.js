const { Kafka, Partitioners } = require("kafkajs");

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
                console.log("Kafka producer connected successfully");
                return true;
            })
            .catch((error) => {
                console.error("Kafka producer connection failed...", error.message);
                return false;
            })
            .finally(() => {
                connectionPromise = null;
            });
    }

    return connectionPromise;
};

const publishRedirectEvent = async (event) => {
    const isConnected = await connectKafka();
    if (!isConnected) {
        console.error("Redirect event was not published because Kafka is unavailable");
        return false;
    }

    let timeoutId;
    const sendResult = producer.send({
        topic,
        messages: [
            { value: JSON.stringify(event) }
        ]
    }).then(
        () => ({ published: true }),
        (error) => {
            console.error("Failed to publish redirect event...", error.message);
            return { published: false, error };
        }
    );
    const timeoutResult = new Promise((resolve) => {
        timeoutId = setTimeout(() => {
            resolve({ published: false, timedOut: true });
        }, PUBLISH_WAIT_TIMEOUT_MS);
    });

    const result = await Promise.race([sendResult, timeoutResult]);
    clearTimeout(timeoutId);

    if (result.published) {
        return true;
    }

    if (result.timedOut) {
        console.error(
            `Kafka publish exceeded ${PUBLISH_WAIT_TIMEOUT_MS}ms; continuing redirect`
        );
    }

    return false;
};

module.exports = { connectKafka, publishRedirectEvent };
