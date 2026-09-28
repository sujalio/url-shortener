const express = require("express");
const controller = require("../controllers/url.controller");

const router = express.Router();

router.post("/api/url/shorten", controller.shortenUrl);
router.get("/internal/url/:code", controller.getUrlByCode);

module.exports = router;
