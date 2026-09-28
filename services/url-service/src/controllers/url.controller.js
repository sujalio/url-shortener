const urlService = require("../services/url.service");

exports.shortenUrl = async (req, res, next) => {
    try {
        const result = await urlService.createShortUrl(req.body.originalUrl);
        res.json(result);
    } catch (error) {
        next(error);
    }
};

exports.getUrlByCode = async (req, res, next) => {
    try {
        const originalUrl = await urlService.getOriginalUrl(req.params.code);
        res.json({ originalUrl });
    } catch (error) {
        next(error);
    }
};
