const mongoose = require("mongoose");

const connectMongoDB = async () => {
    mongoose.set("bufferCommands", false);
    await mongoose.connect(process.env.MONGO_URI, {
        serverSelectionTimeoutMS: 1000
    });
    console.log("Analytics MongoDB connected successfully...");
};

module.exports = connectMongoDB;
