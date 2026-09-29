const { log } = require("../observability");

module.exports = (err, req, res, next) => {
    log("error", "request_failed", {
        requestId: req.requestId,
        error: err.message,
        statusCode: 500
    });
    res.status(500).json({ message: err.message });
};
