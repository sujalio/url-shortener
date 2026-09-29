const redirectService = require("../services/redirect.service");
const { publishRedirectEvent } = require("../config/kafka");
const { log, metrics } = require("../observability");

const createRedirectController = ({ service, publisher }) => async (req, res, next) => {
    try {
        const shortCode = req.params.code;
        const originalUrl = await service.getOriginalUrl(shortCode, {
            requestId: req.requestId
        });

        await publisher(
            {
                shortCode,
                timestamp: new Date().toISOString()
            },
            { requestId: req.requestId }
        );

        metrics.redirectSuccesses.inc();
        log("info", "redirect_succeeded", {
            requestId: req.requestId,
            shortCode,
            statusCode: 302
        });
        res.redirect(originalUrl);
    } catch (error) {
        next(error);
    }
};

exports.createRedirectController = createRedirectController;
exports.redirectUrl = createRedirectController({
    service: redirectService,
    publisher: publishRedirectEvent
});
