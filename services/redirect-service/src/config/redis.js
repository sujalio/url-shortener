const redis = require("redis");

const client = redis.createClient({
    url: process.env.REDIS_URL || "redis://localhost:6379",
    disableOfflineQueue: true,
    socket: {
        reconnectStrategy: (retries) => Math.min(100 + (retries * 100), 1000)
    }
});

client.on("error", (err) => {
    console.error("Redis error:", err);
});

const connectRedis = async () => {
    await client.connect();
    console.log("Redis connected successfully");
};

module.exports = { client, connectRedis };
