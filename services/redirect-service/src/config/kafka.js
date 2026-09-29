const { Kafka } = require("kafkajs");

const brokers = (process.env.KAFKA_BROKERS || "localhost:9092")
    .split(",")
    .map((broker) => broker.trim())
    .filter(Boolean);
const topic = process.env.KAFKA_TOPIC || "redirect-events";

const kafka = new Kafka({
    clientId: "redirect-service",
    brokers
});
const producer = kafka.producer();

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

    try {
        await producer.send({
            topic,
            messages: [
                { value: JSON.stringify(event) }
            ]
        });
        return true;
    } catch (error) {
        console.error("Failed to publish redirect event...", error.message);
        return false;
    }
};

module.exports = { connectKafka, publishRedirectEvent };
