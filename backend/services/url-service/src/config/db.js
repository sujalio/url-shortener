const mongoose = require("mongoose");
const { log } = require("../observability");

const connectMongoDB = async () => {
    try {
        await mongoose.connect(process.env.MONGO_URI);
        log("info", "mongodb_connected");
    } catch (error) {
        log("error", "mongodb_connection_failed", {
            errorName: error.name,
            errorCode: error.code
        });
        process.exit(1);
    }
};

module.exports = connectMongoDB;
