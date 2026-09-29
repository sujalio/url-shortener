const app = require("./src/app");
const connectMongoDB = require("./src/config/db");
const { log } = require("./src/observability");
const PORT = process.env.PORT || 4000;

(async () => {
    await connectMongoDB();
    app.listen(PORT, () => {
        log("info", "service_started", { port: Number(PORT) });
    });
})();
