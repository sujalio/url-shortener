const express = require("express");
const redirectRoutes = require("./routes/redirect.routes");
const { client } = require("./config/redis");
const {
    createReadyHandler,
    healthHandler,
    metricsHandler,
    requestMiddleware
} = require("./observability");

const app = express();

app.disable("x-powered-by");
app.use(requestMiddleware);
app.get("/health", healthHandler);
app.get("/ready", createReadyHandler({
    redisClient: client,
    urlServiceUrl: process.env.URL_SERVICE_URL
}));
app.get("/metrics", metricsHandler);
app.use("/api/url", redirectRoutes);

const errorMiddleware = require("./middlewares/error.middleware");
app.use(errorMiddleware);

module.exports = app;
