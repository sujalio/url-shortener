const urlService = require("../services/url.service");
const { log, metrics } = require("../observability");

exports.shortenUrl = async (req, res, next) => {
    try {
        const result = await urlService.createShortUrl(
            req.body?.originalUrl,
            req.body?.expiresAt
        );
        metrics.urlsCreated.inc();
        log("info", "short_url_created", { requestId: req.requestId });
        res.json(result);
    } catch (error) {
        next(error);
    }
};

exports.getUrlByCode = async (req, res, next) => {
    try {
        const urlMetadata = await urlService.getOriginalUrl(req.params.code);
        metrics.urlLookups.inc({ outcome: "found" });
        log("info", "url_lookup_succeeded", {
            requestId: req.requestId,
            shortCode: req.params.code
        });
        res.json(urlMetadata);
    } catch (error) {
        metrics.urlLookups.inc({
            outcome: error.status === 410
                ? "expired"
                : error.message === "URL Not Found..." ? "not_found" : "failed"
        });
        next(error);
    }
};
