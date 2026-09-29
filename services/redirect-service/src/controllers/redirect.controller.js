const redirectService = require("../services/redirect.service");
const { publishRedirectEvent } = require("../config/kafka");

exports.redirectUrl = async (req, res, next) => {
    try {
        const shortCode = req.params.code;
        const originalUrl = await redirectService.getOriginalUrl(shortCode);

        await publishRedirectEvent({
            shortCode,
            timestamp: new Date().toISOString()
        });

        res.redirect(originalUrl);
    } catch (error) {
        next(error);
    }
};
