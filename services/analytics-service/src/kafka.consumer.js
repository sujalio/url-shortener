const { Kafka } = require("kafkajs");
const RedirectEvent = require("./redirect-event.model");

const brokers = (process.env.KAFKA_BROKERS || "localhost:9092")
    .split(",")
    .map((broker) => broker.trim())
    .filter(Boolean);
const topic = process.env.KAFKA_TOPIC || "redirect-events";
const groupId = process.env.KAFKA_CONSUMER_GROUP || "analytics-service";

const kafka = new Kafka({
    clientId: "analytics-service",
    brokers
});
const consumer = kafka.consumer({ groupId });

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
                }
            ]
        });
    } finally {
        await admin.disconnect();
    }
};

const startConsumer = async () => {
    await ensureTopic();
    await consumer.connect();
    await consumer.subscribe({ topic, fromBeginning: true });
    await consumer.run({
        eachMessage: async ({ message }) => {
            const event = JSON.parse(message.value.toString());
            const timestamp = new Date(event.timestamp);

            if (!event.shortCode || Number.isNaN(timestamp.getTime())) {
                throw new Error("Invalid redirect event received");
            }

            await RedirectEvent.create({
                shortCode: event.shortCode,
                timestamp
            });
            console.log("Analytics event persisted for code:", event.shortCode);
        }
    });
};

module.exports = { startConsumer };
