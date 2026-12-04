# URL Shortener

A Dockerized URL-shortening backend built with Node.js, Express, MongoDB, Redis, Apache Kafka, and Nginx. The application is split into three services for URL creation and lookup, redirects, and asynchronous click analytics.

> **Project status:** The backend services, Docker Compose topology, automated service tests, security checks, and k6 performance scenarios are implemented. Cloud deployment is pending; the repository is not currently a live hosted URL-shortening service.

## Highlights

- Three independently structured Node.js services: URL Service, Redirect Service, and Analytics Service.
- Base62 short-code generation backed by a MongoDB counter.
- Redis cache-aside lookup path for redirects.
- Kafka-based asynchronous redirect-event delivery and analytics ingestion.
- Analytics queries for total clicks and daily click counts over the last seven days.
- Optional URL expiration, with expired links returning HTTP `410 Gone`.
- Nginx reverse proxy, request-size limits, rate limiting, and security response headers.
- Structured JSON logs, request IDs, health/readiness endpoints, and Prometheus-format metrics.
- Automated Node.js service tests, public-edge security/integration tests, and k6 performance scenarios.

## Architecture

The Docker Compose stack contains **10 containers**:

| Component | Containers | Responsibility |
|---|---:|---|
| Nginx | 1 | Public entry point and routing to application services |
| URL Service | 2 | URL validation, Base62 code creation, MongoDB persistence, and internal URL lookup |
| Redirect Service | 3 | Public redirects, Redis cache-aside reads, and Kafka event publishing |
| Analytics Service | 1 | Kafka event consumption, MongoDB event persistence, and analytics queries |
| MongoDB | 1 | Stores URL records and redirect-event analytics data |
| Redis | 1 | Caches URL metadata for redirect lookups |
| Kafka | 1 | Carries redirect events asynchronously to the Analytics Service |
| **Total** | **10** | |

### Request flows

**Create a short URL**

1. A client sends `POST /api/url/shorten` to Nginx.
2. Nginx forwards the request to the URL Service.
3. The URL Service validates the destination, allocates an ID using its MongoDB counter, encodes the ID as Base62, and stores the short-code mapping.
4. The API responds with the short URL in the existing `shortuRL` response field.

**Redirect a short URL**

1. A client requests `GET /api/url/:code`.
2. Nginx forwards the request to the Redirect Service.
3. The Redirect Service checks Redis first. On a cache miss, it requests URL metadata from the URL Service's internal lookup endpoint and populates Redis when available.
4. The Redirect Service publishes a redirect event to Kafka and returns an HTTP `302` redirect. Kafka publication is designed not to block a successful redirect when publishing fails.

**Process and query analytics**

1. The Redirect Service publishes events to Kafka's `redirect-events` topic.
2. The Analytics Service consumes the events and persists valid events in its MongoDB database.
3. Invalid events are sent to the `redirect-events-dlq` dead-letter topic; transient persistence failures are retried.
4. Clients can query total clicks and daily click counts for the rolling seven-day window through the Analytics Service.

## Technology stack

| Area | Technologies |
|---|---|
| Runtime and API | Node.js, Express |
| URL persistence | MongoDB, Mongoose |
| Short-code generation | Base62 |
| Redirect cache | Redis |
| Event streaming | Apache Kafka, KafkaJS |
| Reverse proxy and edge controls | Nginx |
| Containerization | Docker, Docker Compose |
| Metrics and logging | Prometheus-compatible metrics, structured JSON logs |
| Automated tests | Node.js built-in test runner |
| Performance testing | k6 |

## API reference

All public API examples below assume the Compose stack is running locally and Nginx is reachable at `http://localhost:8080`.

### Create a short URL

`POST /api/url/shorten`

Request:

```json
{
  "originalUrl": "https://example.com/some/long/path"
}
```

Optional expiration:

```json
{
  "originalUrl": "https://example.com/some/long/path",
  "expiresAt": "2027-01-01T12:00:00Z"
}
```

Example:

```sh
curl -i -X POST http://localhost:8080/api/url/shorten \
  -H "Content-Type: application/json" \
  -d '{"originalUrl":"https://example.com/some/long/path"}'
```

The response preserves the current `shortuRL` field:

```json
{
  "shortuRL": "http://localhost:8080/api/url/<code>"
}
```

When an expiration is supplied, the response also includes `expiresAt`.

### Redirect

`GET /api/url/:code`

Example:

```sh
curl -i http://localhost:8080/api/url/<code>
```

A valid, unexpired code returns HTTP `302` with a `Location` header pointing to its original URL. An expired code returns HTTP `410`.

### Analytics

`GET /api/analytics/:shortCode`

Example:

```sh
curl -i http://localhost:8080/api/analytics/<code>
```

Response shape:

```json
{
  "shortCode": "<code>",
  "totalClicks": 12,
  "clicksLast7Days": 8,
  "dailyClicks": [
    {
      "date": "2026-12-01",
      "clicks": 3
    },
    {
      "date": "2026-12-02",
      "clicks": 5
    }
  ]
}
```

The date values are UTC calendar dates. `totalClicks` counts all persisted events for the code, while `clicksLast7Days` and `dailyClicks` use the rolling seven-day query window.

### Internal URL lookup

`GET /internal/url/:code` is an internal URL Service endpoint used by the Redirect Service on cache misses. It is not exposed through the public Nginx entry point; requests to `/internal/` at the public edge return `404`.

### HTTP behavior

| Situation | Response |
|---|---|
| URL created | `200 OK` |
| Successful redirect | `302 Found` |
| Invalid URL or expiration input | `400 Bad Request` |
| Request body exceeds the edge limit | `413 Payload Too Large` |
| Rate limit exceeded | `429 Too Many Requests` |
| Expired short URL | `410 Gone` |
| Unexpected service error | `500 Internal Server Error` |
| Analytics query temporarily unavailable | `503 Service Unavailable` |

## Repository structure

```text
.
├── docker-compose.yml
├── docker-nginx.conf
├── performance/
│   └── url-shortener.js
├── services/
│   ├── url-service/
│   │   ├── server.js
│   │   ├── src/
│   │   └── test/
│   ├── redirect-service/
│   │   ├── server.js
│   │   ├── src/
│   │   └── test/
│   └── analytics-service/
│       ├── server.js
│       ├── src/
│       └── test/
└── test/
    └── security.test.js
```

### Service boundaries

- **URL Service:** Owns URL creation, Base62 encoding, MongoDB URL records and counters, and the internal lookup API. It does not use Redis.
- **Redirect Service:** Owns public redirect handling, Redis cache access, and Kafka event publishing. It resolves cache misses through the URL Service rather than connecting directly to MongoDB.
- **Analytics Service:** Owns Kafka event consumption, analytics-event persistence, dead-letter handling, and read-only analytics queries.

## Run locally with Docker Compose

### Prerequisites

- Docker Engine or Docker Desktop with Docker Compose support
- Git

No separately installed local MongoDB, Redis, or Kafka instance is required when using the Compose stack.

### Start the application

Clone the repository and enter its directory:

```sh
git clone https://github.com/sujalio/url-shortener.git
cd url-shortener
```

Build and start the services:

```sh
docker compose up --build -d
```

Check container status:

```sh
docker compose ps
```

The public entry point is:

```text
http://localhost:8080
```

Stop the stack:

```sh
docker compose down
```

The Compose configuration declares a named `mongo_data` volume for MongoDB persistence. To remove containers and the persisted database volume as well, use `docker compose down -v`; this permanently deletes that local Compose database volume.

## Configuration

The Compose file currently supplies service configuration directly through container environment variables. The principal settings are:

| Variable | Used by | Purpose |
|---|---|---|
| `PORT` | URL, Redirect, Analytics services | Internal service listening port; Compose sets it to `4000` |
| `MONGO_URI` | URL, Analytics services | MongoDB connection URI |
| `REDIS_URL` | Redirect Service | Redis connection URI |
| `URL_SERVICE_URL` | Redirect Service | Internal URL Service base URL |
| `KAFKA_BROKERS` | Redirect, Analytics services | Kafka broker list |
| `KAFKA_TOPIC` | Redirect, Analytics services | Redirect-event topic |
| `KAFKA_DLQ_TOPIC` | Analytics Service | Dead-letter topic for invalid events |
| `KAFKA_CONSUMER_GROUP` | Analytics Service | Kafka consumer group ID |

The Compose defaults use service DNS names such as `mongo`, `redis`, `kafka`, and `url-service`; these names are for communication inside the Compose network. The short URL returned by the current implementation uses `http://localhost:8080`, which is appropriate for the local Compose setup and must be configured appropriately for a future hosted environment.

## Tests

Each Node.js service has its own test suite using the built-in Node.js test runner:

```sh
docker compose exec url-service-1 sh -c "npm test"
docker compose exec redirect-service-1 sh -c "npm test"
docker compose exec analytics-service sh -c "npm test"
```

The repository also contains public-edge security/integration tests in `test/security.test.js`. These tests require the Docker Compose stack to be running and target Nginx at `http://localhost:8080` by default:

```sh
node --test test/security.test.js
```

To target another local edge URL, set `BASE_URL` before running the test command.

**Previously recorded service-test results:** URL Service 13/13, Redirect Service 11/11, and Analytics Service 9/9 — 33 passing tests in total. A live run of the public-edge security/integration suite was not completed in the validation session documented for this README because Docker API access was denied. These results are reported separately; the service-unit results should not be interpreted as proof that the live multi-container integration suite passed.

## Performance testing

The repository includes a k6 workload script at `performance/url-shortener.js`. It supports these scenarios:

| Scenario | Workload |
|---|---|
| `warm-cache` | Repeated redirects for a supplied short code |
| `cache-miss` | Redirect requests using supplied cache-miss codes |
| `create` | Short URL creation requests |
| `mixed` | A mixed workload with 90% redirects and 10% URL creation |

The script accepts configuration through k6 environment variables, including `BASE_URL`, `SCENARIO`, `VUS`, `ITERATIONS`, `DURATION`, `RAMP_DURATION`, `SHORT_CODE`, `MISS_CODES`, `RUN_ID`, and `PACING_SECONDS`.

Example warm-cache run (replace `<code>` with a valid short code):

```sh
k6 run -e SCENARIO=warm-cache -e SHORT_CODE=YOUR_SHORT_CODE performance/url-shortener.js
```

Example URL-creation run:

```sh
k6 run -e SCENARIO=create performance/url-shortener.js
```

The script reports request timing trends, including average, median, p95, p99, and maximum values, along with status counters and an error rate. Performance results depend on the machine, Docker resources, workload parameters, and cache state. Run the scenarios in your own environment and record the resulting output before publishing benchmark claims. No benchmark numbers are asserted here because the exact result table was not available in the repository content inspected for this README review.

## Security, resilience, and observability

### Edge security

The Nginx configuration includes:

- A request-body limit of 4 KB for public requests.
- Separate rate-limit zones for URL creation and redirect/analytics requests.
- A `429` response for requests that exceed configured limits.
- Security response headers: `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, and `Permissions-Policy`.
- Hiding of the `X-Powered-By` header and disabling Nginx server-version disclosure.
- A public `404` response for internal and unmatched paths.

The URL Service validates that destination URLs are valid HTTP or HTTPS URLs and validates optional ISO 8601 expiration timestamps. Internal error details are not returned in unexpected server-error responses.

### Resilience behavior

- Redirect resolution checks Redis first and falls back to the URL Service when the cache is unavailable or misses.
- URL Service calls use bounded retries and timeouts.
- Kafka publish failure is recorded without intentionally failing an otherwise successful redirect.
- Analytics event persistence uses bounded retries.
- Invalid analytics events are routed to a dead-letter topic. Events that cannot be persisted or safely moved to the dead-letter topic are left uncommitted for retry.

These mechanisms provide application-level fallback and retry behavior; they do not imply that the system has been deployed or validated under every production failure condition.

### Observability

The application services expose:

- `/health` — process-level health response.
- `/ready` — service readiness response based on required dependencies.
- `/metrics` — Prometheus-format metrics.

Requests receive or propagate an `X-Request-ID` value. Services emit structured JSON logs with request context and operation details.

## Current status and limitations

- The three backend services and their Compose-based local topology are implemented.
- Service-level automated tests are present and the previously recorded service test run passed 33 tests.
- Security/integration tests and k6 workload scripts are present in the repository.
- Deployment to a cloud environment is pending. No public production endpoint is currently claimed.
- The URL Service currently builds returned short URLs with the local base address `http://localhost:8080`; a hosted deployment will need an externally configurable public base URL and corresponding deployment configuration.
- Performance measurements should be regenerated and reported with their exact test environment and workload parameters before being used as reproducible benchmark claims.

## Future scope

- Complete a cloud deployment after selecting and verifying a suitable hosting environment and cost model.
- Configure an environment-specific public URL, domain, HTTPS, and production secrets for the hosted environment.
- Add dashboards and alerting around the existing service metrics and structured logs.
- Evaluate multi-broker Kafka and MongoDB deployment strategies for higher availability and operational resilience.
- Extend load testing with repeatable test profiles and documented environment-specific results.
