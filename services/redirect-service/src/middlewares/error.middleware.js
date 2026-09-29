const { log, metrics } = require("../observability");

module.exports = (err, req, res, next) => {
    const statusCode = err.status || 500;
    metrics.redirectErrors.inc({ status_class: `${Math.floor(statusCode / 100)}xx` });
    log("error", "redirect_failed", {
        requestId: req.requestId,
        shortCode: req.params?.code,
        error: err.message,
        statusCode
    });
    res.status(statusCode).json({ message: err.message });
};
