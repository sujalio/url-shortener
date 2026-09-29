const app = require("./src/app");
const { connectRedis } = require("./src/config/redis");
const { connectKafka } = require("./src/config/kafka");
const PORT = process.env.PORT || 4000;

(async () => {
    await connectRedis();
    await connectKafka();
    app.listen(PORT, () => {
        console.log(`Redirect Service started at PORT : ${PORT}`);
    });
})();
