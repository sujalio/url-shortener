const urlService = require("../services/url.service");
const { log, metrics } = require("../observability");

exports.shortenUrl = async (req, res, next) => {
    try {
        const result = await urlService.createShortUrl(req.body?.originalUrl);
        metrics.urlsCreated.inc();
        log("info", "short_url_created", { requestId: req.requestId });
        res.json(result);
    } catch (error) {
        next(error);
    }
};

exports.getUrlByCode = async (req, res, next) => {
    try {
        const originalUrl = await urlService.getOriginalUrl(req.params.code);
        metrics.urlLookups.inc({ outcome: "found" });
        log("info", "url_lookup_succeeded", {
            requestId: req.requestId,
            shortCode: req.params.code
        });
        res.json({ originalUrl });
    } catch (error) {
        metrics.urlLookups.inc({
            outcome: error.message === "URL Not Found..." ? "not_found" : "failed"
        });
        next(error);
    }
};
