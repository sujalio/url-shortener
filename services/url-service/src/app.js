const express = require("express");
const urlRoutes = require("./routes/url.routes");
const {
    healthHandler,
    metricsHandler,
    readyHandler,
    requestMiddleware
} = require("./observability");

const app = express();

app.disable("x-powered-by");
app.use(requestMiddleware);
app.get("/health", healthHandler);
app.get("/ready", readyHandler);
app.get("/metrics", metricsHandler);
app.use(express.json({ limit: "4kb" }));
app.use(urlRoutes);

const errorMiddleware = require("./middlewares/error.middleware");
app.use(errorMiddleware);

module.exports = app;
