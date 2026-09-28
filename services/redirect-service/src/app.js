const express = require("express");
const redirectRoutes = require("./routes/redirect.routes");

const app = express();

app.use("/api/url", redirectRoutes);

const errorMiddleware = require("./middlewares/error.middleware");
app.use(errorMiddleware);

module.exports = app;
