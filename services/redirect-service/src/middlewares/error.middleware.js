const { log, metrics } = require("../observability");

module.exports = (err, req, res, next) => {
    const statusCode = Number.isInteger(err.status) ? err.status : 500;
    const message = err.expose ? err.message : "Internal server error";
    metrics.redirectErrors.inc({ status_class: `${Math.floor(statusCode / 100)}xx` });
    log("error", "redirect_failed", {
        requestId: req.requestId,
        shortCode: req.params?.code,
        errorName: err.name,
        errorCode: err.code,
        statusCode
    });
    res.status(statusCode).json({ message });
};
