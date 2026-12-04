# URL Shortener Frontend

A React and Vite interface for the existing URL Shortener APIs. It includes the short-link form, analytics lookup and chart, and an expired-link page. The frontend runs separately from the backend; it is not added to Docker Compose.

## Requirements

- Node.js 20.19 or later
- npm
- The existing backend stack running through Docker Compose for API-backed flows

## Local development

From the repository root:

PowerShell:

    Copy-Item frontend/.env.example frontend/.env.local
    Set-Location frontend
    npm.cmd install
    npm.cmd run dev

Bash:

    cp frontend/.env.example frontend/.env.local
    cd frontend
    npm install
    npm run dev

Open http://localhost:5173. The example environment file points the API proxy at http://localhost:8081. Start the backend from the repository root with `docker compose -p url-shortener -f backend/docker-compose.yml -f backend/compose.local.yaml up -d` to bind Nginx to `127.0.0.1:8081` while retaining its internal port 8080. Vite forwards /api requests to that target so local browser requests remain same-origin; this avoids the current backend's lack of CORS headers without changing backend or Nginx files.

Set VITE_API_BASE_URL to the public API origin for a different local target. The URL Service hardcodes `http://localhost:8080` in its response, so direct API clients must use the correct gateway origin. The frontend keeps the returned short-link path and uses the configured API origin when displaying and copying the link.

Build the production assets with npm run build. The output is written to frontend/dist. The application does not currently have a production web server or Compose service.

## Routes and API

- / — create a short URL with optional expiration.
- /analytics — look up a short code or a complete generated short URL.
- /expired/:shortCode — display the HTTP 410 expired-link screen and link to historical analytics.

The centralized API module calls POST /api/url/shorten and GET /api/analytics/:shortCode. The redirect link is opened directly in the browser; the frontend does not fetch it for analytics or link creation.

## Expired-link integration limitation

The backend returns links such as http://localhost:8080/api/url/:code; with the local override, the frontend displays those paths at http://localhost:8081 instead. Nginx sends /api/url/ requests to the Redirect Service, which returns HTTP 410 JSON for expired links. Nginx does not serve this React app or route that 410 response to the frontend. Therefore, /expired/:shortCode is available when opened directly on the Vite frontend (for example, http://localhost:5173/expired/abc), but an expired generated short link will not automatically display the React expired page.

To make that transition automatic, a later integration must serve the built SPA on the public origin and add an Nginx edge rule that handles the Redirect Service's 410 response and sends the browser to the SPA's /expired/:shortCode route. This repository's backend and Nginx configuration have not been changed for this frontend task.

For a production frontend hosted on a separate origin, the backend currently has no CORS configuration. Serve the frontend and API from the same origin or add an explicitly reviewed edge integration before using a split-origin deployment.
