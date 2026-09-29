const connectMongoDB = require("./src/db");
const { startConsumer } = require("./src/kafka.consumer");

(async () => {
    await connectMongoDB();
    await startConsumer();
    console.log("Analytics Service started successfully");
})().catch((error) => {
    console.error("Analytics Service failed to start...", error.message);
    process.exitCode = 1;
});
