const { randomUUID } = require("crypto");
const client = require("@prometheus-io/client");

const SERVICE = "redirect-service";
const register = new client.Registry();
register.setDefaultLabels({ service: SERVICE });

const counter = (name, help, labelNames = []) => new client.Counter({
    name,
    help,
    labelNames,
    registers: [register]
});

const httpRequests = counter(
    "http_requests_total",
    "Total HTTP requests",
    ["method", "route", "status_class"]
);
const httpDuration = new client.Histogram({
    name: "http_request_duration_seconds",
    help: "HTTP request duration in seconds",
    labelNames: ["method", "route", "status_class"],
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
    registers: [register]
});
const metrics = {
    redirectSuccesses: counter("redirect_success_total", "Successful redirects"),
    expiredRedirects: counter("expired_redirect_total", "Expired redirect attempts"),
    redirectErrors: counter("redirect_errors_total", "Redirect errors", ["status_class"]),
    cacheHits: counter("redirect_cache_hits_total", "Redirect cache hits"),
    cacheMisses: counter("redirect_cache_misses_total", "Redirect cache misses"),
    urlServiceFailures: counter(
        "redirect_url_service_failures_total",
        "URL Service resolution failures"
    ),
    kafkaPublishFailures: counter(
        "redirect_kafka_publish_failures_total",
        "Kafka publish failures"
    )
};

const log = (level, event, fields = {}) => {
    process.stdout.write(`${JSON.stringify({
        timestamp: new Date().toISOString(),
        service: SERVICE,
        level,
        event,
        ...fields
    })}\n`);
};

const routeLabel = (req) => {
    if (!req.route?.path) {
        return "unmatched";
    }

    return `${req.baseUrl || ""}${req.route.path}`;
};

const requestMiddleware = (req, res, next) => {
    const startedAt = process.hrtime.bigint();
    req.requestId = req.get("X-Request-ID") || randomUUID();
    res.set("X-Request-ID", req.requestId);

    res.on("finish", () => {
        const durationSeconds = Number(process.hrtime.bigint() - startedAt) / 1e9;
        const labels = {
            method: req.method,
            route: routeLabel(req),
            status_class: `${Math.floor(res.statusCode / 100)}xx`
        };

        httpRequests.inc(labels);
        httpDuration.observe(labels, durationSeconds);
        log("info", "http_request_completed", {
            requestId: req.requestId,
            method: req.method,
            route: labels.route,
            statusCode: res.statusCode,
            durationMs: Math.round(durationSeconds * 1000)
        });
    });

    next();
};

const healthHandler = (req, res) => {
    res.json({ status: "ok", service: SERVICE });
};

const createReadyHandler = ({ redisClient, urlServiceUrl, fetchImpl = fetch }) => {
    return async (req, res) => {
        let urlServiceReady = false;

        try {
            const response = await fetchImpl(`${urlServiceUrl}/health`, {
                signal: AbortSignal.timeout(500),
                headers: { "X-Request-ID": req.requestId }
            });
            urlServiceReady = response.ok;
        } catch (error) {
            log("warn", "readiness_url_service_failed", {
                requestId: req.requestId,
                errorName: error.name,
                errorCode: error.code
            });
        }

        res.status(urlServiceReady ? 200 : 503).json({
            status: urlServiceReady ? "ready" : "not_ready",
            service: SERVICE,
            cache: redisClient.isReady ? "available" : "degraded"
        });
    };
};

const metricsHandler = async (req, res, next) => {
    try {
        res.set("Content-Type", register.contentType);
        res.end(await register.metrics());
    } catch (error) {
        next(error);
    }
};

module.exports = {
    createReadyHandler,
    healthHandler,
    log,
    metrics,
    metricsHandler,
    register,
    requestMiddleware
};
