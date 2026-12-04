const Url = require("../models/url.model");
const Counter = require("../models/url.counter.model");

const getNextSequence = async () => {
    const counter = await Counter.findOneAndUpdate(
        {name: "url_counter"},
        {$inc: {value: 1}},
        {new: true, upsert: true}
    );
    return counter.value;
};

exports.create = async (originalUrl, expiresAt = null) => {
    const numericId = await getNextSequence();
    await Url.create({
        _id: numericId,
        originalUrl,
        expiresAt
    });
    return numericId;
};

exports.updatedCode = async (id, code) => {
    return Url.findByIdAndUpdate(id, {shortCode: code});
};

exports.findByCode = async (code) => {
    return Url.findOne({shortCode: code});
};
