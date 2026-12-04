const FALLBACK_API_BASE_URL = "http://localhost:8080";
const configuredBase = (import.meta.env.VITE_API_BASE_URL || FALLBACK_API_BASE_URL).replace(/\/+$/, "");
const apiOrigin = new URL(configuredBase).origin;
const requestBase = import.meta.env.DEV ? "" : configuredBase;

function endpoint(path) {
  return requestBase + path;
}

async function request(path, { method = "GET", body, fallbackMessage } = {}) {
  let response;

  try {
    response = await fetch(endpoint(path), {
      method,
      headers: {
        Accept: "application/json",
        ...(body ? { "Content-Type": "application/json" } : {})
      },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
  } catch {
    throw new Error("Could not reach the URL Shortener API. Check that the backend is running.");
  }

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const safeMessage = response.status >= 500
      ? fallbackMessage
      : (typeof payload?.message === "string" ? payload.message : fallbackMessage);
    throw new Error(safeMessage);
  }

  return payload;
}

export function toPublicShortUrl(returnedShortUrl) {
  if (typeof returnedShortUrl !== "string" || !returnedShortUrl.trim()) {
    throw new Error("The URL Shortener returned an unexpected response.");
  }

  let returnedUrl;
  try {
    returnedUrl = new URL(returnedShortUrl, apiOrigin);
  } catch {
    throw new Error("The URL Shortener returned an invalid short link.");
  }

  if (!/^\/api\/url\/[0-9A-Za-z]{1,64}\/?$/.test(returnedUrl.pathname)) {
    throw new Error("The URL Shortener returned an unexpected short link.");
  }

  return new URL(returnedUrl.pathname.replace(/\/$/, ""), apiOrigin).toString();
}

export async function createShortUrl({ originalUrl, expiresAt }) {
  const body = { originalUrl };
  if (expiresAt) {
    body.expiresAt = expiresAt;
  }

  const payload = await request("/api/url/shorten", {
    method: "POST",
    body,
    fallbackMessage: "The short link could not be created. Please try again."
  });

  if (typeof payload?.shortuRL !== "string") {
    throw new Error("The URL Shortener returned an unexpected response.");
  }

  return {
    ...payload,
    shortuRL: toPublicShortUrl(payload.shortuRL)
  };
}

export function extractShortCode(value) {
  const input = value.trim();

  if (/^[0-9A-Za-z]{1,64}$/.test(input)) {
    return input;
  }

  let parsed;
  try {
    parsed = new URL(input);
  } catch {
    throw new Error("Enter a short code or a complete shortened URL.");
  }

  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error("Enter a short code or a complete HTTP or HTTPS short URL.");
  }

  const match = parsed.pathname.replace(/\/+$/, "").match(/\/api\/url\/([0-9A-Za-z]{1,64})$/);
  if (!match) {
    throw new Error("Enter a valid short code or a URL created by this service.");
  }

  return match[1];
}

export async function getAnalytics(shortCode) {
  const payload = await request("/api/analytics/" + encodeURIComponent(shortCode), {
    fallbackMessage: "Analytics are temporarily unavailable. Please try again."
  });

  if (
    !payload ||
    typeof payload.shortCode !== "string" ||
    !Number.isFinite(payload.totalClicks) ||
    !Number.isFinite(payload.clicksLast7Days) ||
    !Array.isArray(payload.dailyClicks) ||
    !payload.dailyClicks.every((entry) =>
      typeof entry?.date === "string" && Number.isFinite(entry.clicks)
    )
  ) {
    throw new Error("The Analytics API returned an unexpected response.");
  }

  return payload;
}
