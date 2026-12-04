const repository = require("../repositories/url.repository");
const base62 = require("../utils/base62");

const MAX_URL_LENGTH = 2048;
const DATE_TIME_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/i;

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

const validateExpiresAt = (expiresAt, now = new Date()) => {
    if (expiresAt === undefined) {
        return null;
    }

    if (typeof expiresAt !== "string" || !DATE_TIME_PATTERN.test(expiresAt)) {
        throw validationError("Expiration must be an ISO 8601 date-time string with a timezone");
    }

    const [, year, month, day] = expiresAt.match(DATE_TIME_PATTERN);
    const monthNumber = Number(month);
    const dayNumber = Number(day);
    const daysInMonth = new Date(Date.UTC(Number(year), monthNumber, 0)).getUTCDate();
    const parsed = new Date(expiresAt);
    if (monthNumber < 1 || monthNumber > 12 || dayNumber < 1 ||
        dayNumber > daysInMonth || Number.isNaN(parsed.getTime())) {
        throw validationError("Expiration must be a valid date-time");
    }

    if (parsed.getTime() <= now.getTime()) {
        throw validationError("Expiration must be in the future");
    }

    return parsed;
};

exports.createShortUrl = async (originalUrl, expiresAt, { now = () => new Date() } = {}) => {
    validateOriginalUrl(originalUrl);
    const expiration = validateExpiresAt(expiresAt, now());

    const id = await repository.create(originalUrl, expiration);
    const shortCode = base62.encode(id);
    await repository.updatedCode(id, shortCode);

    const result = {
        shortuRL: `http://localhost:8080/api/url/${shortCode}`
    };
    if (expiration) {
        result.expiresAt = expiration.toISOString();
    }
    return result;
};

exports.getOriginalUrl = async (code, { now = () => new Date() } = {}) => {
    const data = await repository.findByCode(code);

    if (!data) {
        const error = new Error("URL Not Found...");
        error.expose = true;
        throw error;
    }

    const expiresAt = data.expiresAt ? new Date(data.expiresAt) : null;
    if (expiresAt && expiresAt.getTime() <= now().getTime()) {
        const error = new Error("URL has expired");
        error.status = 410;
        error.expose = true;
        throw error;
    }

    return {
        originalUrl: data.originalUrl,
        expiresAt: expiresAt ? expiresAt.toISOString() : null
    };
};

exports.MAX_URL_LENGTH = MAX_URL_LENGTH;
exports.validateOriginalUrl = validateOriginalUrl;
