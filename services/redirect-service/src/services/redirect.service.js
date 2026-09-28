const { client } = require("../config/redis");

exports.getOriginalUrl = async (code) => {
    const cachedURL = await client.get(code);
    if (cachedURL) {
        console.log("Cache hit for code:", code);
        return cachedURL;
    }

    console.log("Cache Miss...");

    if (!process.env.URL_SERVICE_URL) {
        throw new Error("URL_SERVICE_URL is required...");
    }

    const response = await fetch(
        `${process.env.URL_SERVICE_URL}/internal/url/${encodeURIComponent(code)}`
    );

    if (!response.ok) {
        const errorBody = await response.json().catch(() => null);
        throw new Error(errorBody?.message || "URL Not Found...");
    }

    const data = await response.json();
    await client.set(code, data.originalUrl);
    console.log("Cached URL in Redis for code:", code);

    return data.originalUrl;
};
