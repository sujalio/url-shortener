const app = require("./src/app");
const connectMongoDB = require("./src/config/db");
const PORT = process.env.PORT || 4000;

(async () => {
    await connectMongoDB();
    app.listen(PORT, () => {
        console.log(`URL Service started at PORT : ${PORT}`);
    });
})();
