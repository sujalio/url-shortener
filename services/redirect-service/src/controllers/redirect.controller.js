const redirectService = require("../services/redirect.service");

exports.redirectUrl = async (req, res, next) => {
    try {
        const originalUrl = await redirectService.getOriginalUrl(req.params.code);
        res.redirect(originalUrl);
    } catch (error) {
        next(error);
    }
};
