const { client } = require("../config/redis");

const URL_SERVICE_MAX_ATTEMPTS = 3;
const URL_SERVICE_TIMEOUT_MS = 1000;
const URL_SERVICE_RETRY_DELAY_MS = 100;

const delay = (milliseconds) => new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
});

const getFromUrlService = async (code) => {
    let lastError;

    for (let attempt = 1; attempt <= URL_SERVICE_MAX_ATTEMPTS; attempt += 1) {
        try {
            const response = await fetch(
                `${process.env.URL_SERVICE_URL}/internal/url/${encodeURIComponent(code)}`,
                { signal: AbortSignal.timeout(URL_SERVICE_TIMEOUT_MS) }
            );
            const responseBody = await response.json().catch(() => null);

            if (response.ok && responseBody?.originalUrl) {
                return responseBody.originalUrl;
            }

            if (responseBody?.message === "URL Not Found...") {
                const notFoundError = new Error(responseBody.message);
                notFoundError.status = response.status;
                notFoundError.retryable = false;
                throw notFoundError;
            }

            throw new Error(`URL Service responded with status ${response.status}`);
        } catch (error) {
            if (error.retryable === false) {
                throw error;
            }

            lastError = error;
            console.error(
                `URL Service attempt ${attempt}/${URL_SERVICE_MAX_ATTEMPTS} failed:`,
                error.message
            );

            if (attempt < URL_SERVICE_MAX_ATTEMPTS) {
                await delay(URL_SERVICE_RETRY_DELAY_MS * attempt);
            }
        }
    }

    const unavailableError = new Error("URL Service is temporarily unavailable");
    unavailableError.status = 503;
    unavailableError.cause = lastError;
    throw unavailableError;
};

exports.getOriginalUrl = async (code) => {
    if (client.isReady) {
        try {
            const cachedURL = await client.get(code);
            if (cachedURL) {
                console.log("Cache hit for code:", code);
                return cachedURL;
            }
        } catch (error) {
            console.error("Redis GET unavailable; using URL Service:", error.message);
        }
    } else {
        console.error("Redis unavailable; using URL Service");
    }

    console.log("Cache Miss...");

    if (!process.env.URL_SERVICE_URL) {
        throw new Error("URL_SERVICE_URL is required...");
    }

    const originalUrl = await getFromUrlService(code);

    if (client.isReady) {
        try {
            await client.set(code, originalUrl);
            console.log("Cached URL in Redis for code:", code);
        } catch (error) {
            console.error("Redis SET unavailable; continuing without cache:", error.message);
        }
    }

    return originalUrl;
};
