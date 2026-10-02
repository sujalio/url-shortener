const { client } = require("../config/redis");
const { log, metrics } = require("../observability");

const URL_SERVICE_MAX_ATTEMPTS = 3;
const URL_SERVICE_TIMEOUT_MS = 1000;
const URL_SERVICE_RETRY_DELAY_MS = 100;

const delay = (milliseconds) => new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
});

const parseUrlMetadata = (value) => {
    try {
        const metadata = typeof value === "string" ? JSON.parse(value) : value;
        if (!metadata || typeof metadata !== "object" ||
            typeof metadata.originalUrl !== "string" || !metadata.originalUrl ||
            !(metadata.expiresAt === null ||
                (typeof metadata.expiresAt === "string" &&
                    !Number.isNaN(new Date(metadata.expiresAt).getTime())))) {
            return null;
        }
        return {
            originalUrl: metadata.originalUrl,
            expiresAt: metadata.expiresAt
        };
    } catch (error) {
        return null;
    }
};

const expiredError = () => {
    const error = new Error("URL has expired");
    error.status = 410;
    error.expose = true;
    error.retryable = false;
    return error;
};

const createRedirectService = ({
    redisClient = client,
    fetchImpl = fetch,
    wait = delay,
    urlServiceUrl = process.env.URL_SERVICE_URL,
    serviceLog = log,
    serviceMetrics = metrics,
    now = () => Date.now()
} = {}) => {
    const isExpired = (metadata) => metadata.expiresAt !== null &&
        new Date(metadata.expiresAt).getTime() <= now();

    const deleteExpiredCache = async (code, requestId) => {
        try {
            await redisClient.del(code);
            serviceLog("info", "expired_cache_entry_deleted", {
                requestId,
                shortCode: code
            });
        } catch (error) {
            serviceLog("warn", "expired_cache_delete_failed", {
                requestId,
                shortCode: code,
                errorName: error.name,
                errorCode: error.code
            });
        }
    };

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

                if (response.status === 410) {
                    throw expiredError();
                }

                const metadata = parseUrlMetadata(responseBody);
                if (response.ok && metadata) {
                    return metadata;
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
            let cachedURL;
            try {
                cachedURL = await redisClient.get(code);
            } catch (error) {
                serviceLog("warn", "redis_get_failed", {
                    requestId,
                    shortCode: code,
                    errorName: error.name,
                    errorCode: error.code
                });
            }
            if (cachedURL) {
                const metadata = parseUrlMetadata(cachedURL);
                if (metadata) {
                    serviceMetrics.cacheHits.inc();
                    serviceLog("info", "cache_hit", { requestId, shortCode: code });
                    if (isExpired(metadata)) {
                        await deleteExpiredCache(code, requestId);
                        throw expiredError();
                    }
                    return metadata.originalUrl;
                }
                serviceLog("info", "legacy_cache_entry_ignored", {
                    requestId,
                    shortCode: code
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

        const metadata = await getFromUrlService(code, requestId);
        if (isExpired(metadata)) {
            throw expiredError();
        }

        if (redisClient.isReady) {
            try {
                await redisClient.set(code, JSON.stringify(metadata));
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

        if (isExpired(metadata)) {
            if (redisClient.isReady) {
                await deleteExpiredCache(code, requestId);
            }
            throw expiredError();
        }

        return metadata.originalUrl;
    };

    return { getOriginalUrl };
};

const redirectService = createRedirectService();

module.exports = {
    ...redirectService,
    createRedirectService
};
