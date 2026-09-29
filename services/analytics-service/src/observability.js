const { randomUUID } = require("crypto");
const http = require("http");
const client = require("@prometheus-io/client");

const SERVICE = "analytics-service";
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
    eventsPersisted: counter(
        "analytics_events_persisted_total",
        "Analytics events persisted successfully"
    ),
    persistenceFailures: counter(
        "analytics_persistence_failures_total",
        "Analytics persistence attempts that failed"
    ),
    dlqEvents: counter(
        "analytics_dlq_events_total",
        "Invalid analytics events published to the DLQ"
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

const sendJson = (res, statusCode, body, requestId) => {
    res.writeHead(statusCode, {
        "Content-Type": "application/json",
        "X-Request-ID": requestId
    });
    res.end(JSON.stringify(body));
};

const startObservabilityServer = ({ port, isReady }) => {
    const server = http.createServer(async (req, res) => {
        const startedAt = process.hrtime.bigint();
        const requestId = req.headers["x-request-id"] || randomUUID();
        const route = ["/health", "/ready", "/metrics"].includes(req.url)
            ? req.url
            : "unmatched";

        res.on("finish", () => {
            const durationSeconds = Number(process.hrtime.bigint() - startedAt) / 1e9;
            const labels = {
                method: req.method,
                route,
                status_class: `${Math.floor(res.statusCode / 100)}xx`
            };
            httpRequests.inc(labels);
            httpDuration.observe(labels, durationSeconds);
            log("info", "http_request_completed", {
                requestId,
                method: req.method,
                route,
                statusCode: res.statusCode,
                durationMs: Math.round(durationSeconds * 1000)
            });
        });

        if (req.method !== "GET") {
            sendJson(res, 405, { status: "method_not_allowed", service: SERVICE }, requestId);
            return;
        }

        if (req.url === "/health") {
            sendJson(res, 200, { status: "ok", service: SERVICE }, requestId);
            return;
        }

        if (req.url === "/ready") {
            const ready = isReady();
            sendJson(
                res,
                ready ? 200 : 503,
                { status: ready ? "ready" : "not_ready", service: SERVICE },
                requestId
            );
            return;
        }

        if (req.url === "/metrics") {
            res.writeHead(200, {
                "Content-Type": register.contentType,
                "X-Request-ID": requestId
            });
            res.end(await register.metrics());
            return;
        }

        sendJson(res, 404, { status: "not_found", service: SERVICE }, requestId);
    });

    server.listen(port, () => {
        log("info", "observability_server_started", { port });
    });

    return server;
};

module.exports = { log, metrics, register, startObservabilityServer };
