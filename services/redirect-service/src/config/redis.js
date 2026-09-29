const redis = require("redis");
const { log } = require("../observability");

const client = redis.createClient({
    url: process.env.REDIS_URL || "redis://localhost:6379",
    disableOfflineQueue: true,
    socket: {
        reconnectStrategy: (retries) => Math.min(100 + (retries * 100), 1000)
    }
});

client.on("error", (err) => {
    log("error", "redis_error", {
        errorName: err.name,
        errorCode: err.code
    });
});

const connectRedis = async () => {
    await client.connect();
    log("info", "redis_connected");
};

module.exports = { client, connectRedis };
