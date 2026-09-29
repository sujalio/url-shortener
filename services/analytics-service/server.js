const connectMongoDB = require("./src/db");
const mongoose = require("mongoose");
const { isKafkaReady, startConsumer } = require("./src/kafka.consumer");
const { log, startObservabilityServer } = require("./src/observability");
const PORT = process.env.PORT || 4000;

(async () => {
    await connectMongoDB();
    await startConsumer();
    startObservabilityServer({
        port: PORT,
        isReady: () => mongoose.connection.readyState === 1 && isKafkaReady()
    });
    log("info", "service_started", { port: Number(PORT) });
})().catch((error) => {
    log("error", "service_start_failed", {
        errorName: error.name,
        errorCode: error.code
    });
    process.exitCode = 1;
});
