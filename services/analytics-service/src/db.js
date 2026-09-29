const mongoose = require("mongoose");

const connectMongoDB = async () => {
    await mongoose.connect(process.env.MONGO_URI);
    console.log("Analytics MongoDB connected successfully...");
};

module.exports = connectMongoDB;
