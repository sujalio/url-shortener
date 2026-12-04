# Distributed URL Shortener with Event-Driven Analytics

A Dockerized Node.js URL shortener built as three services: a URL Service for persistence and code generation, a Redirect Service for cached redirects, and an Analytics Service for asynchronous click processing and queries. Nginx routes public requests and balances traffic across service replicas. MongoDB stores URL records and analytics events in separate databases, Redis caches redirect metadata, and Kafka decouples redirect handling from analytics persistence.

The system also includes URL expiration, bounded dependency retries, controlled errors, request correlation IDs, structured logs, Prometheus-compatible metrics, security controls, automated tests, and k6 performance scenarios. It is intended to run locally with Docker Compose; cloud deployment is not complete.

## Table of contents

- [Key features](#key-features)
- [Technology stack](#technology-stack)
- [System architecture](#system-architecture)
- [Request lifecycle](#request-lifecycle)
- [Repository structure](#repository-structure)
- [API](#api)
- [Local setup and execution](#local-setup-and-execution)
- [Configuration](#configuration)
- [Testing](#testing)
- [Performance benchmarking](#performance-benchmarking)
- [Security and resilience](#security-and-resilience)
- [Limitations and future scope](#limitations-and-future-scope)

## Key features

### URL management

- Generates short codes by encoding a MongoDB counter value with Base62.
- Creates and redirects short URLs.
- Accepts destination URLs using only HTTP or HTTPS, up to 2,048 characters.
- Supports an optional future <code>expiresAt</code> value. Expired links return HTTP 410.

### Caching

- Uses Redis as a cache-aside lookup layer for redirects.
- Falls back to the URL Service on a cache miss or when Redis is unavailable.
- Caches the original URL together with expiration metadata and checks expiration on cache hits.

### Event-driven analytics

- Publishes successful redirect events to Kafka for asynchronous processing.
- Uses an independent Analytics Service and a separate MongoDB database for click events.
- Provides an Analytics Query API with total clicks, a rolling seven-day count, and daily counts.
- Groups daily counts by UTC calendar date.

### Resilience

- Retries URL Service lookups up to three times with a one-second request timeout and bounded delays.
- Continues redirect handling when Redis is unavailable.
- Isolates Kafka publish failures from the redirect response.
- Retries analytics persistence up to three times. Invalid events are sent to a dead-letter topic; transient persistence failures remain uncommitted for consumer retry.

### Observability

- Provides service-level health, readiness, and Prometheus-format metrics endpoints.
- Accepts or generates request correlation IDs and returns them in <code>X-Request-ID</code>.
- Writes structured JSON logs to standard output.

### Security

- Validates URL format, scheme, expiration, request body size, and analytics short-code input.
- Applies Nginx request limits and security headers.
- Blocks internal lookup paths at the public Nginx edge.
- Returns controlled error messages and avoids logging submitted destination URLs.

### Performance

- Includes k6 scenarios for warm-cache redirects, cache misses, URL creation, and a mixed workload.
- Records request throughput, response latency, status counts, and scenario errors.

## Technology stack

| Technology | Role |
|---|---|
| Node.js 24 | Runtime used by the service containers |
| Express 5 | HTTP routing for the URL and Redirect Services |
| Node.js HTTP module | HTTP server for the Analytics Service |
| MongoDB 8 | URL and analytics persistence, in separate databases on one container |
| Mongoose 9 | MongoDB models and queries |
| Redis | Redirect metadata cache |
| Redis client for Node.js | Redis connection and cache operations |
| Apache Kafka 4.3.1 | Redirect event and dead-letter topics |
| KafkaJS | Kafka producer and consumer clients |
| Nginx | Public reverse proxy, upstream load balancing, request limits, and headers |
| Docker | Service and dependency containers |
| Docker Compose | Local multi-container topology |
| <code>@prometheus-io/client</code> | Prometheus-compatible counters and histograms |
| Node.js built-in test runner | Service tests and live security/integration tests |
| Grafana k6 | Temporary-container load testing |

## System architecture

The Compose topology contains ten containers: one Nginx, two URL Service replicas, three Redirect Service replicas, one Analytics Service, one Kafka broker, one MongoDB container, and one Redis container. MongoDB hosts the URL database and the separate analytics database.

```mermaid
flowchart LR
    client["Client"]

    subgraph compose["Docker Compose network ΓÇö 10 containers"]
        nginx["Nginx<br/>only published host port: 8080"]
        url1["URL Service 1"]
        url2["URL Service 2"]
        redirect1["Redirect Service 1"]
        redirect2["Redirect Service 2"]
        redirect3["Redirect Service 3"]
        analytics["Analytics Service"]
        kafka[("Kafka broker<br/>redirect-events<br/>redirect-events-dlq")]
        mongo[("MongoDB container<br/>url_shortener<br/>url_shortener_analytics")]
        redis[("Redis container")]

        nginx -->|"POST /api/url/shorten"| url1
        nginx -->|"POST /api/url/shorten"| url2
        nginx -->|"GET /api/url/:code"| redirect1
        nginx -->|"GET /api/url/:code"| redirect2
        nginx -->|"GET /api/url/:code"| redirect3
        nginx -->|"GET /api/analytics/:shortCode"| analytics

        url1 -->|"URL records"| mongo
        url2 -->|"URL records"| mongo

        redirect1 -->|"cache"| redis
        redirect2 -->|"cache"| redis
        redirect3 -->|"cache"| redis
        redirect1 -->|"cache miss via url-service"| url1
        redirect1 -->|"cache miss via url-service"| url2
        redirect2 -->|"cache miss via url-service"| url1
        redirect2 -->|"cache miss via url-service"| url2
        redirect3 -->|"cache miss via url-service"| url1
        redirect3 -->|"cache miss via url-service"| url2

        redirect1 -->|"redirect event"| kafka
        redirect2 -->|"redirect event"| kafka
        redirect3 -->|"redirect event"| kafka
        kafka -->|"consume redirect-events"| analytics
        analytics -->|"invalid event to DLQ"| kafka
        analytics -->|"analytics records"| mongo
    end

    client -->|"HTTP :8080"| nginx
```

Only Nginx publishes a host port (<code>8080:8080</code>). The URL, Redirect, Analytics, MongoDB, Redis, and Kafka containers communicate over the Compose network and have no published host ports. The Redirect Service calls the URL Service through the Compose DNS alias <code>url-service</code> on cache misses. The Redirect Service has no direct MongoDB access; the URL Service does not use Redis or Kafka; and analytics uses its own MongoDB database.

## Request lifecycle

```mermaid
flowchart TD
    client["Client"] -->|"POST /api/url/shorten"| nginx["Nginx"]
    nginx --> urlsvc["URL Service"]
    urlsvc --> urldb[("MongoDB: url_shortener")]

    client -->|"GET /api/url/:code"| nginx
    nginx --> redirect["Redirect Service"]
    redirect --> cache{"Valid cached metadata?"}
    cache -->|"hit, not expired"| resolved["Destination resolved"]
    cache -->|"expired"| gone["HTTP 410<br/>no event"]
    cache -->|"miss or Redis unavailable"| lookup["URL Service internal lookup"]
    lookup -->|"found and valid"| populate["Best-effort Redis cache population"]
    populate --> resolved
    lookup -->|"expired"| gone
    lookup -->|"missing"| missing["Current not-found response<br/>HTTP 500"]

    resolved --> publish["Attempt Kafka publish"]
    publish -->|"published, failed, or timed out"| hop["HTTP 302"]
    publish -. "redirect-events" .-> kafka[("Kafka: redirect-events")]
    kafka --> analytics["Analytics Service"]
    analytics --> analyticsdb[("MongoDB: url_shortener_analytics")]

    client -->|"GET /api/analytics/:shortCode"| nginx
    nginx --> analytics
    analytics --> analyticsdb
    analyticsdb --> result["JSON analytics response"]
```

1. **URL creation:** Client ΓåÆ Nginx ΓåÆ URL Service ΓåÆ MongoDB.
2. **Cache-hit redirect:** Client ΓåÆ Nginx ΓåÆ Redirect Service ΓåÆ Redis ΓåÆ Kafka publish attempt ΓåÆ HTTP 302. A Kafka publish failure does not cancel the redirect.
3. **Cache-miss redirect:** Client ΓåÆ Nginx ΓåÆ Redirect Service ΓåÆ URL Service internal lookup ΓåÆ best-effort Redis population ΓåÆ HTTP 302. Redis errors do not prevent the fallback lookup.
4. **Analytics processing:** Successful redirect ΓåÆ Kafka producer ΓåÆ <code>redirect-events</code> ΓåÆ Analytics Service consumer ΓåÆ analytics MongoDB. Expired or otherwise unsuccessful redirects do not publish an event.
5. **Analytics query:** Client ΓåÆ Nginx ΓåÆ Analytics Service ΓåÆ analytics MongoDB ΓåÆ JSON response.
6. **Expiration and missing links:** A valid link returns HTTP 302. An expired link returns HTTP 410, including when the cached metadata has expired. An unknown code currently returns HTTP 500 with <code>{"message":"URL Not Found..."}</code> because the URL Service does not assign a 404 status to that error.

Analytics processing is asynchronous, so a query immediately after a redirect may not yet include the new event.

## Repository structure

The tracked project files are organized as follows (installed dependencies are omitted):

```text
url-shortener/
|-- backend/
|   |-- services/
|   |   |-- url-service/
|   |   |-- redirect-service/
|   |   `-- analytics-service/
|   |-- performance/
|   |-- test/
|   |-- docker-compose.yml
|   |-- compose.local.yaml
|   |-- docker-nginx.conf
|   |-- .dockerignore
|   `-- .env.example
|-- frontend/
|-- .gitignore
`-- README.md
```

The backend `.env.example` contains old monolith values and is not used by the Compose services. The relocated Compose configuration uses `backend/docker-nginx.conf`. A container created before this move retains its original bind-mount source path; until it is recreated using the relocated Compose configuration, the running Nginx process can serve its loaded configuration but cannot read or reload the moved file. The ignored backend `node_modules` folder contains dependencies from the older monolith; each service also has its own installed dependencies.

## API

With the local Compose override, the public entry point is <code>http://localhost:8081</code>. The URL Service still returns a hard-coded port 8080 in <code>shortuRL</code>; replace that origin with the public gateway origin when using the API directly.

### Create a short URL

<code>POST /api/url/shorten</code>

Request body:

```json
{
  "originalUrl": "https://example.com/some/long/path?ref=project"
}
```

The response preserves the current field name, <code>shortuRL</code>:

```json
{
  "shortuRL": "http://localhost:8080/api/url/<generated-code>"
}
```

To create an expiring URL, include a future ISO 8601 date-time with a timezone:

```json
{
  "originalUrl": "https://example.com/temporary",
  "expiresAt": "2027-01-31T18:00:00Z"
}
```

For an expiring URL, the response also includes the normalized expiration timestamp:

```json
{
  "shortuRL": "http://localhost:8080/api/url/<generated-code>",
  "expiresAt": "2027-01-31T18:00:00.000Z"
}
```

<code>originalUrl</code> must be a valid HTTP or HTTPS URL no longer than 2,048 characters. <code>expiresAt</code> is optional; when supplied it must be a valid future ISO 8601 date-time containing a timezone. The JSON request body is limited to 4 KiB.

Common responses:

| Status | Meaning |
|---|---|
| <code>200</code> | URL created |
| <code>400</code> | Missing or invalid URL, unsupported scheme, or invalid/past expiration |
| <code>413</code> | Request body exceeds the configured size limit |
| <code>500</code> | Controlled internal error |

PowerShell example:

```powershell
Invoke-RestMethod -Method Post `
  -Uri http://localhost:8081/api/url/shorten `
  -ContentType "application/json" `
  -Body '{"originalUrl":"https://example.com/some/long/path"}'
```

### Redirect

<code>GET /api/url/:code</code>

A valid short code returns HTTP <code>302</code> with a <code>Location</code> header. The Redirect Service checks Redis first. On a miss it calls the URL Service internal lookup, caches the returned URL and expiration metadata when Redis is available, and then redirects.

An expired URL returns <code>410</code> with <code>{"message":"URL has expired"}</code>. An unknown code currently returns <code>500</code> with <code>{"message":"URL Not Found..."}</code>. If the URL Service cannot resolve a cache miss after bounded retries, the response is <code>503</code> with <code>{"message":"URL Service is temporarily unavailable"}</code>. Kafka publishing failures are isolated from the redirect response; analytics may therefore miss an event if Kafka is unavailable.

### Analytics query

<code>GET /api/analytics/:shortCode</code>

The short code must contain 1ΓÇô64 ASCII letters or digits. The response contains only click-count data:

```json
{
  "shortCode": "11",
  "totalClicks": 12,
  "clicksLast7Days": 5,
  "dailyClicks": [
    { "date": "2026-12-01", "clicks": 2 },
    { "date": "2026-12-04", "clicks": 3 }
  ]
}
```

- <code>totalClicks</code> counts every persisted event for the code.
- <code>clicksLast7Days</code> counts events in the rolling 168-hour window ending at query time.
- <code>dailyClicks</code> groups events in that same rolling window by UTC date. Dates with no events are omitted, and results are sorted by date.
- A valid code with no analytics records returns HTTP <code>200</code> with zero counts and an empty <code>dailyClicks</code> array.
- Invalid codes return <code>400</code>; query failures return a controlled <code>503</code>.

### Internal URL lookup

<code>GET /internal/url/:code</code> is for service-to-service use by the Redirect Service. It returns <code>originalUrl</code> and <code>expiresAt</code> metadata, or an expiration error when the link has expired. Nginx returns <code>404</code> for every public request under <code>/internal/</code>; this route is not publicly accessible through the configured edge.

### Health and observability

Each service implements <code>/health</code>, <code>/ready</code>, and <code>/metrics</code> on its internal HTTP listener. They are service-level endpoints and are not routed publicly through Nginx.

- <code>/health</code> reports whether the service process responds.
- <code>/ready</code> reports dependency readiness: MongoDB for URL Service; URL Service reachability for Redirect Service (with Redis availability reported as <code>available</code> or <code>degraded</code>); and MongoDB plus Kafka consumer readiness for Analytics Service.
- <code>/metrics</code> returns Prometheus exposition format for that service.

## Local setup and execution

Docker Compose is the primary way to run the application. No root <code>.env</code> file is required: Compose sets the service environment directly.

1. Install Docker Desktop on Windows or Docker Engine with the Docker Compose plugin on Linux/macOS.
2. Clone the repository and enter its root:

   ```bash
   git clone https://github.com/sujalio/url-shortener.git
   cd url-shortener
   ```

3. Validate the Compose configuration:

   ```bash
   docker compose -p url-shortener -f backend/docker-compose.yml -f backend/compose.local.yaml config
   ```

4. Build and start the stack:

   ```bash
   docker compose -p url-shortener -f backend/docker-compose.yml -f backend/compose.local.yaml build
   docker compose -p url-shortener -f backend/docker-compose.yml -f backend/compose.local.yaml up -d
   ```

5. Check container status:

   ```bash
   docker compose -p url-shortener -f backend/docker-compose.yml -f backend/compose.local.yaml ps
   ```

6. Use the Nginx entry point at <code>http://localhost:8081</code>. The local override binds only to 127.0.0.1.

Compose dependencies wait for containers to start, not for application readiness. If a service exits during startup, inspect its logs with <code>docker compose -p url-shortener -f backend/docker-compose.yml -f backend/compose.local.yaml logs &lt;service-name&gt;</code> and check status again. The application containers do not publish their ports to the host.

To stop the stack:

```bash
docker compose -p url-shortener -f backend/docker-compose.yml -f backend/compose.local.yaml down
```

The `down` command above removes the containers and default network while preserving the named <code>mongo_data</code> volume. Adding `-v` also removes named volumes and deletes the persisted MongoDB URL and analytics data. Use that option only when you intend to reset that data.

## Configuration

Compose supplies the following values directly. The fallback column describes the service code when an environment variable is not set.

| Service | Variable | Purpose | Code fallback | Local Compose value |
|---|---|---|---|---|
| URL | <code>PORT</code> | HTTP listener port | <code>4000</code> | <code>4000</code> |
| URL | <code>MONGO_URI</code> | URL database connection | None; required | <code>mongodb://mongo:27017/url_shortener</code> |
| Redirect | <code>PORT</code> | HTTP listener port | <code>4000</code> | <code>4000</code> |
| Redirect | <code>REDIS_URL</code> | Redis connection | <code>redis://localhost:6379</code> | <code>redis://redis:6379</code> |
| Redirect | <code>URL_SERVICE_URL</code> | URL Service base address | None; required for cache misses and readiness checks | <code>http://url-service:4000</code> |
| Redirect | <code>KAFKA_BROKERS</code> | Comma-separated Kafka broker list | <code>localhost:9092</code> | <code>kafka:9092</code> |
| Redirect | <code>KAFKA_TOPIC</code> | Successful redirect event topic | <code>redirect-events</code> | <code>redirect-events</code> |
| Analytics | <code>PORT</code> | HTTP listener port | <code>4000</code> | <code>4000</code> |
| Analytics | <code>MONGO_URI</code> | Analytics database connection | None; required | <code>mongodb://mongo:27017/url_shortener_analytics</code> |
| Analytics | <code>KAFKA_BROKERS</code> | Comma-separated Kafka broker list | <code>localhost:9092</code> | <code>kafka:9092</code> |
| Analytics | <code>KAFKA_TOPIC</code> | Consumed redirect event topic | <code>redirect-events</code> | <code>redirect-events</code> |
| Analytics | <code>KAFKA_DLQ_TOPIC</code> | Dead-letter topic for invalid events | <code>redirect-events-dlq</code> | <code>redirect-events-dlq</code> |
| Analytics | <code>KAFKA_CONSUMER_GROUP</code> | Kafka consumer group ID | <code>analytics-service</code> | <code>analytics-service</code> |

The current backend <code>.env.example</code> has <code>PORT=4000</code> and a localhost MongoDB URI from the older monolith. <code>docker-compose.yml</code> does not reference that file, and none of the services need a root <code>.env</code> for the documented Compose setup. Treat <code>.env.example</code> as obsolete until it is updated or removed in a separate cleanup.

## Testing

Each service has a <code>test</code> script that runs Node.js's built-in test runner. Install the service dependencies with <code>npm ci</code>, then run its tests from that service directory.

URL Service:

```bash
cd backend/services/url-service
npm ci
npm test
```

Redirect Service:

```bash
cd backend/services/redirect-service
npm ci
npm test
```

Analytics Service:

```bash
cd backend/services/analytics-service
npm ci
npm test
```

The service suites use mocks or injected stubs for MongoDB, Redis, URL Service calls, and Kafka. Some tests also start a local ephemeral HTTP server. They do not require the Docker stack.

The backend security/integration suite makes live requests through Nginx and requires the Compose stack to be built and running:

```bash
BASE_URL=http://localhost:8081 node --test backend/test/security.test.js
```

In PowerShell, set `$env:BASE_URL = 'http://localhost:8081'` before running `node --test backend/test/security.test.js`.

On 2026-12-04, the three service suites ran successfully: URL Service **13/13**, Redirect Service **11/11**, and Analytics Service **9/9** ΓÇö **33 tests passed, 0 failed**. The live integration suite was not run because the Docker API was inaccessible in the current environment.

## Performance benchmarking

The k6 script is <code>backend/performance/url-shortener.js</code>. It is run as a temporary Docker container on the Compose network; k6 is not a permanent application service.

Supported scenarios:

| Scenario | Workload |
|---|---|
| <code>warm-cache</code> | Repeated redirects for one already-cached code; ramping VUs |
| <code>cache-miss</code> | Redirects for unique uncached codes; uses shared iterations |
| <code>create</code> | Creates URLs with run-specific destinations |
| <code>mixed</code> | 90% redirects to one code and 10% URL creation; shared iterations |

The script reads these environment variables:

| Variable | Purpose |
|---|---|
| <code>BASE_URL</code> | Target base URL; defaults to <code>http://localhost:8080</code> |
| <code>SCENARIO</code> | Workload; defaults to <code>warm-cache</code> |
| <code>VUS</code> | Virtual users; defaults to <code>10</code> |
| <code>ITERATIONS</code> | Shared iterations for non-warm scenarios; defaults to <code>50</code> |
| <code>DURATION</code> | Steady stage duration for warm-cache; defaults to <code>5s</code> |
| <code>RAMP_DURATION</code> | Warm-cache ramp-up and ramp-down duration; defaults to <code>2s</code> |
| <code>SHORT_CODE</code> | Existing code required for <code>warm-cache</code> and <code>mixed</code> |
| <code>MISS_CODES</code> | Comma-separated codes for <code>cache-miss</code>; script requires at least <code>ITERATIONS</code> entries, and the workload expects unique valid uncached codes |
| <code>RUN_ID</code> | Destination path prefix for created URLs; defaults to <code>local</code> |
| <code>PACING_SECONDS</code> | Delay after each iteration; defaults to <code>0.02</code> |

For <code>warm-cache</code>, create a URL and request it once through Nginx before the run so its cache entry is warm. Replace <code>YOUR_SHORT_CODE</code> below with that code. Run from the repository root with the default Compose project name.

PowerShell:

```powershell
docker run --rm --network url-shortener_default `
  --mount "type=bind,source=$($PWD.Path)\backend\performance,target=/scripts,readonly" `
  -e BASE_URL=http://nginx:8080 `
  -e SCENARIO=warm-cache `
  -e VUS=10 `
  -e DURATION=30s `
  -e SHORT_CODE=YOUR_SHORT_CODE `
  grafana/k6 run /scripts/url-shortener.js
```

For Bash, use <code>--mount "type=bind,source=$(pwd)/backend/performance,target=/scripts,readonly"</code> and shell line continuations (<code>\</code>) in place of the PowerShell mount. The Compose network is named <code>url-shortener_default</code> for this repository directory; adjust it if you use a custom Compose project name. For <code>cache-miss</code>, provide at least one unique, valid, not-yet-requested URL code per iteration in <code>MISS_CODES</code>.

The following finite runs were measured in a local test environment. They are observations from that environment, not cloud capacity guarantees:

| Scenario | Load | Throughput | p50 | p95 | p99 |
|---|---|---:|---:|---:|---:|
| Warm cache | 10 VUs | 347.71 req/s | 1.66 ms | 2.41 ms | 2.76 ms |
| Warm cache | 25 VUs | 879.64 req/s | 1.50 ms | 2.43 ms | 2.96 ms |
| Cache miss | 10 VUs / 50 iterations | 252.58 req/s | 5.34 ms | 72.08 ms | 75.05 ms |
| Cache miss | 25 VUs / 100 iterations | 704.84 req/s | 7.92 ms | 26.39 ms | 28.20 ms |
| URL creation | 10 VUs / 50 iterations | 354.65 req/s | 6.60 ms | 10.34 ms | 10.70 ms |
| URL creation | 25 VUs / 100 iterations | 750.56 req/s | 8.45 ms | 21.23 ms | 23.14 ms |
| Mixed 90/10 | 10 VUs / 200 iterations | 429.24 req/s | 2.14 ms | 4.68 ms | 7.71 ms |
| Mixed 90/10 | 25 VUs / 500 iterations | 1,088.92 req/s | 1.95 ms | 4.34 ms | 4.89 ms |

These finite runs do not establish maximum capacity or a production SLA.

## Security and resilience

### Implemented protections

- Accepts only valid HTTP and HTTPS destination URLs; rejects other schemes and URLs longer than 2,048 characters.
- Limits JSON bodies to 4 KiB in the URL Service and Nginx.
- Applies Nginx rate limits per client IP:
  - URL creation: <code>10r/s</code>, <code>burst=100</code>, <code>nodelay</code>.
  - Redirect and analytics routes: <code>1000r/s</code>, <code>burst=2000</code>, <code>nodelay</code>.
  - Nginx returns HTTP <code>429</code> when a limit is exceeded.
- Adds <code>X-Content-Type-Options: nosniff</code>, <code>X-Frame-Options: DENY</code>, <code>Referrer-Policy: no-referrer</code>, and <code>Permissions-Policy: camera=(), microphone=(), geolocation=()</code>. Nginx also hides its version and the upstream <code>X-Powered-By</code> header.
- Returns <code>404</code> for <code>/internal/</code> at the Nginx edge and does not publish backend ports.
- Uses controlled error responses and logs request IDs, route information, status, and error metadata without logging submitted destination URLs.

### Failure handling

- Redis lookup and write failures are logged; cache misses fall back to the URL Service.
- URL Service requests use a one-second timeout and up to three attempts.
- Kafka publish failure is logged and does not prevent an otherwise successful redirect. A failed publish can mean the analytics event is missing.
- Analytics persistence is retried up to three times with increasing delays. Invalid messages are written to the dead-letter topic. The consumer commits offsets manually after persistence or successful dead-letter publication; transient persistence or DLQ failures are left uncommitted for retry.

These controls reduce specific failure modes but do not make the system fully secure or fault tolerant.

## Limitations and future scope

### Current limitations

- The stack is a single-host Docker Compose deployment; cloud deployment is not complete.
- Kafka is a single broker. The Analytics Service creates one partition with replication factor one for each topic.
- Redis and MongoDB are single instances; there is no multi-node high availability.
- Analytics events store only a short code and timestamp.
- Kafka publishing is not backed by an outbox, so a broker failure can result in missing analytics events.
- Created links use the hard-coded local base URL <code>http://localhost:8080</code>; a public deployment URL is not configured.
- Compose startup dependencies wait for container start, not health checks or readiness.

### Future scope

Possible future work includes cloud deployment, richer analytics dimensions, custom aliases, URL deactivation, QR-code generation, more robust event delivery, and high-availability infrastructure. These are not implemented features.
