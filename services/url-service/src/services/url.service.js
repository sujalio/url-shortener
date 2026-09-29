const repository = require("../repositories/url.repository");
const base62 = require("../utils/base62");

exports.createShortUrl = async (originalUrl) => {
    if (!originalUrl) {
        throw new Error("Original URL is required...");
    }

    const id = await repository.create(originalUrl);
    const shortCode = base62.encode(id);
    await repository.updatedCode(id, shortCode);

    return {
        shortuRL: `http://localhost:8080/api/url/${shortCode}`
    };
};

exports.getOriginalUrl = async (code) => {
    const data = await repository.findByCode(code);

    if (!data) {
        throw new Error("URL Not Found...");
    }

    return data.originalUrl;
};
