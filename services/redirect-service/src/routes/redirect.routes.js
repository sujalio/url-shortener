const express = require("express");
const controller = require("../controllers/redirect.controller");

const router = express.Router();

router.get("/:code", controller.redirectUrl);

module.exports = router;
