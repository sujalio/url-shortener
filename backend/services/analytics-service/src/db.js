const mongoose = require("mongoose");
const { log } = require("./observability");

const connectMongoDB = async () => {
    mongoose.set("bufferCommands", false);
    await mongoose.connect(process.env.MONGO_URI, {
        serverSelectionTimeoutMS: 1000
    });
    log("info", "mongodb_connected");
};

module.exports = connectMongoDB;
