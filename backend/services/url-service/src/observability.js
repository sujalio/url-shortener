const { randomUUID } = require("crypto");
const mongoose = require("mongoose");
const client = require("@prometheus-io/client");

const SERVICE = "url-service";
const register = new client.Registry();
register.setDefaultLabels({ service: SERVICE });

const httpRequests = new client.Counter({
    name: "http_requests_total",
    help: "Total HTTP requests",
    labelNames: ["method", "route", "status_class"],
    registers: [register]
});
const httpDuration = new client.Histogram({
    name: "http_request_duration_seconds",
    help: "HTTP request duration in seconds",
    labelNames: ["method", "route", "status_class"],
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
    registers: [register]
});
const urlsCreated = new client.Counter({
    name: "url_service_urls_created_total",
    help: "Total shortened URLs created",
    registers: [register]
});
const urlLookups = new client.Counter({
    name: "url_service_lookups_total",
    help: "Total URL lookups",
    labelNames: ["outcome"],
    registers: [register]
});

const log = (level, event, fields = {}) => {
    const entry = {
        timestamp: new Date().toISOString(),
        service: SERVICE,
        level,
        event,
        ...fields
    };

    process.stdout.write(`${JSON.stringify(entry)}\n`);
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

const readyHandler = (req, res) => {
    const ready = mongoose.connection.readyState === 1;
    res.status(ready ? 200 : 503).json({
        status: ready ? "ready" : "not_ready",
        service: SERVICE
    });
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
    healthHandler,
    log,
    metrics: { urlsCreated, urlLookups },
    metricsHandler,
    readyHandler,
    register,
    requestMiddleware
};
