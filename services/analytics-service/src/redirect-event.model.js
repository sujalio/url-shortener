const mongoose = require("mongoose");

const redirectEventSchema = new mongoose.Schema({
    shortCode: {type: String, required: true},
    timestamp: {type: Date, required: true}
});

module.exports = mongoose.model("RedirectEvent", redirectEventSchema);
