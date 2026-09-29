const repository = require("../repositories/url.repository");
const base62 = require("../utils/base62");

const MAX_URL_LENGTH = 2048;

const validationError = (message) => {
    const error = new Error(message);
    error.status = 400;
    error.expose = true;
    return error;
};

const validateOriginalUrl = (originalUrl) => {
    if (originalUrl === undefined || originalUrl === null || originalUrl === "") {
        throw validationError("Original URL is required");
    }

    if (typeof originalUrl !== "string") {
        throw validationError("Original URL must be a string");
    }

    if (originalUrl.length > MAX_URL_LENGTH) {
        throw validationError(`Original URL must not exceed ${MAX_URL_LENGTH} characters`);
    }

    let parsedUrl;
    try {
        parsedUrl = new URL(originalUrl);
    } catch (error) {
        throw validationError("Original URL must be a valid URL");
    }

    if (!["http:", "https:"].includes(parsedUrl.protocol)) {
        throw validationError("Original URL must use http or https");
    }
};

exports.createShortUrl = async (originalUrl) => {
    validateOriginalUrl(originalUrl);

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
        const error = new Error("URL Not Found...");
        error.expose = true;
        throw error;
    }

    return data.originalUrl;
};

exports.MAX_URL_LENGTH = MAX_URL_LENGTH;
exports.validateOriginalUrl = validateOriginalUrl;
