const express = require("express");
const urlRoutes = require("./routes/url.routes");

const app = express();

app.use(express.json());
app.use(urlRoutes);

const errorMiddleware = require("./middlewares/error.middleware");
app.use(errorMiddleware);

module.exports = app;
