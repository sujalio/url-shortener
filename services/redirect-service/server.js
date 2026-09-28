const app = require("./src/app");
const { connectRedis } = require("./src/config/redis");
const PORT = process.env.PORT || 4000;

(async () => {
    await connectRedis();
    app.listen(PORT, () => {
        console.log(`Redirect Service started at PORT : ${PORT}`);
    });
})();
