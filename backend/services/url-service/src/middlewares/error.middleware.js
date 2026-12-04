const { log } = require("../observability");

module.exports = (err, req, res, next) => {
    let statusCode = Number.isInteger(err.status) ? err.status : 500;
    let message = err.expose ? err.message : "Internal server error";

    if (err.type === "entity.too.large") {
        statusCode = 413;
        message = "Request body is too large";
    } else if (err instanceof SyntaxError && err.status === 400 && "body" in err) {
        statusCode = 400;
        message = "Invalid JSON body";
    } else if (statusCode >= 500 && !err.expose) {
        message = "Internal server error";
    }

    log("error", "request_failed", {
        requestId: req.requestId,
        errorName: err.name,
        errorCode: err.code,
        statusCode
    });
    res.status(statusCode).json({ message });
};
