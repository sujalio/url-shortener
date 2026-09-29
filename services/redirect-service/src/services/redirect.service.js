const { client } = require("../config/redis");
const { log, metrics } = require("../observability");

const URL_SERVICE_MAX_ATTEMPTS = 3;
const URL_SERVICE_TIMEOUT_MS = 1000;
const URL_SERVICE_RETRY_DELAY_MS = 100;

const delay = (milliseconds) => new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
});

const createRedirectService = ({
    redisClient = client,
    fetchImpl = fetch,
    wait = delay,
    urlServiceUrl = process.env.URL_SERVICE_URL,
    serviceLog = log,
    serviceMetrics = metrics
} = {}) => {
    const getFromUrlService = async (code, requestId) => {
        let lastError;

        for (let attempt = 1; attempt <= URL_SERVICE_MAX_ATTEMPTS; attempt += 1) {
            try {
                const response = await fetchImpl(
                    `${urlServiceUrl}/internal/url/${encodeURIComponent(code)}`,
                    {
                        signal: AbortSignal.timeout(URL_SERVICE_TIMEOUT_MS),
                        headers: { "X-Request-ID": requestId }
                    }
                );
                const responseBody = await response.json().catch(() => null);

                if (response.ok && responseBody?.originalUrl) {
                    return responseBody.originalUrl;
                }

                if (responseBody?.message === "URL Not Found...") {
                    const notFoundError = new Error(responseBody.message);
                    notFoundError.status = response.status;
                    notFoundError.retryable = false;
                    notFoundError.expose = true;
                    throw notFoundError;
                }

                throw new Error(`URL Service responded with status ${response.status}`);
            } catch (error) {
                if (error.retryable === false) {
                    throw error;
                }

                lastError = error;
                serviceLog("warn", "url_service_attempt_failed", {
                    requestId,
                    shortCode: code,
                    attempt,
                    maxAttempts: URL_SERVICE_MAX_ATTEMPTS,
                    errorName: error.name,
                    errorCode: error.code
                });

                if (attempt < URL_SERVICE_MAX_ATTEMPTS) {
                    await wait(URL_SERVICE_RETRY_DELAY_MS * attempt);
                }
            }
        }

        serviceMetrics.urlServiceFailures.inc();
        const unavailableError = new Error("URL Service is temporarily unavailable");
        unavailableError.status = 503;
        unavailableError.cause = lastError;
        unavailableError.expose = true;
        throw unavailableError;
    };

    const getOriginalUrl = async (code, { requestId } = {}) => {
        if (redisClient.isReady) {
            try {
                const cachedURL = await redisClient.get(code);
                if (cachedURL) {
                    serviceMetrics.cacheHits.inc();
                    serviceLog("info", "cache_hit", { requestId, shortCode: code });
                    return cachedURL;
                }
            } catch (error) {
                serviceLog("warn", "redis_get_failed", {
                    requestId,
                    shortCode: code,
                    errorName: error.name,
                    errorCode: error.code
                });
            }
        } else {
            serviceLog("warn", "redis_unavailable", { requestId, shortCode: code });
        }

        serviceMetrics.cacheMisses.inc();
        serviceLog("info", "cache_miss", { requestId, shortCode: code });

        if (!urlServiceUrl) {
            throw new Error("URL_SERVICE_URL is required...");
        }

        const originalUrl = await getFromUrlService(code, requestId);

        if (redisClient.isReady) {
            try {
                await redisClient.set(code, originalUrl);
                serviceLog("info", "cache_populated", { requestId, shortCode: code });
            } catch (error) {
                serviceLog("warn", "redis_set_failed", {
                    requestId,
                    shortCode: code,
                    errorName: error.name,
                    errorCode: error.code
                });
            }
        }

        return originalUrl;
    };

    return { getOriginalUrl };
};

const redirectService = createRedirectService();

module.exports = {
    ...redirectService,
    createRedirectService
};
