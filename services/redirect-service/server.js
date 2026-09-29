const app = require("./src/app");
const { connectRedis } = require("./src/config/redis");
const { connectKafka } = require("./src/config/kafka");
const { log } = require("./src/observability");
const PORT = process.env.PORT || 4000;

(async () => {
    await connectRedis();
    await connectKafka();
    app.listen(PORT, () => {
        log("info", "service_started", { port: Number(PORT) });
    });
})();
