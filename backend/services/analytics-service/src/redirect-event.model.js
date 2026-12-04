const mongoose = require("mongoose");

const redirectEventSchema = new mongoose.Schema({
    shortCode: {type: String, required: true},
    timestamp: {type: Date, required: true}
});

redirectEventSchema.index({ shortCode: 1, timestamp: 1 });

module.exports = mongoose.model("RedirectEvent", redirectEventSchema);
