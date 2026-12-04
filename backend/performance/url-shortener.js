import http from "k6/http";
import exec from "k6/execution";
import { check, sleep } from "k6";
import { Counter, Rate, Trend } from "k6/metrics";

const baseUrl = (__ENV.BASE_URL || "http://localhost:8080").replace(/\/$/, "");
const scenarioName = __ENV.SCENARIO || "warm-cache";
const vus = Number(__ENV.VUS || 10);
const iterations = Number(__ENV.ITERATIONS || 50);
const duration = __ENV.DURATION || "5s";
const rampDuration = __ENV.RAMP_DURATION || "2s";
const shortCode = __ENV.SHORT_CODE || "";
const missCodes = (__ENV.MISS_CODES || "")
    .split(",")
    .map((code) => code.trim())
    .filter(Boolean);
const runId = __ENV.RUN_ID || "local";
const pacingSeconds = Number(__ENV.PACING_SECONDS || 0.02);

const redirectDuration = new Trend("redirect_duration", true);
const creationDuration = new Trend("creation_duration", true);
const scenarioErrors = new Rate("scenario_error_rate");
const status200 = new Counter("http_status_200_total");
const status302 = new Counter("http_status_302_total");
const statusOther = new Counter("http_status_other_total");

const isWarmScenario = scenarioName === "warm-cache";

export const options = {
    discardResponseBodies: true,
    summaryTrendStats: ["avg", "med", "p(95)", "p(99)", "max"],
    scenarios: {
        selected: isWarmScenario
            ? {
                executor: "ramping-vus",
                exec: "runSelected",
                startVUs: 0,
                stages: [
                    { duration: rampDuration, target: vus },
                    { duration, target: vus },
                    { duration: rampDuration, target: 0 }
                ],
                gracefulRampDown: "2s"
            }
            : {
                executor: "shared-iterations",
                exec: "runSelected",
                vus,
                iterations,
                maxDuration: "2m"
            }
    }
};

const recordStatus = (response) => {
    if (response.status === 200) {
        status200.add(1);
    } else if (response.status === 302) {
        status302.add(1);
    } else {
        statusOther.add(1);
    }
};

const redirect = (code) => {
    const response = http.get(`${baseUrl}/api/url/${code}`, {
        redirects: 0,
        tags: { operation: "redirect", workload: scenarioName }
    });
    const valid = check(response, {
        "redirect returned 302": (result) => result.status === 302
    });

    redirectDuration.add(response.timings.duration);
    scenarioErrors.add(!valid);
    recordStatus(response);
};

const createUrl = () => {
    const sequence = exec.scenario.iterationInTest;
    const response = http.post(
        `${baseUrl}/api/url/shorten`,
        JSON.stringify({
            originalUrl: `https://example.com/performance/${runId}/${sequence}`
        }),
        {
            headers: { "Content-Type": "application/json" },
            tags: { operation: "create", workload: scenarioName }
        }
    );
    const valid = check(response, {
        "creation returned 200": (result) => result.status === 200
    });

    creationDuration.add(response.timings.duration);
    scenarioErrors.add(!valid);
    recordStatus(response);
};

export function setup() {
    if (["warm-cache", "mixed"].includes(scenarioName) && !shortCode) {
        throw new Error("SHORT_CODE is required for this scenario");
    }

    if (scenarioName === "cache-miss" && missCodes.length < iterations) {
        throw new Error("MISS_CODES must contain at least ITERATIONS unique codes");
    }

    if (!["warm-cache", "cache-miss", "create", "mixed"].includes(scenarioName)) {
        throw new Error(`Unsupported SCENARIO: ${scenarioName}`);
    }
}

export function runSelected() {
    if (scenarioName === "warm-cache") {
        redirect(shortCode);
    } else if (scenarioName === "cache-miss") {
        redirect(missCodes[exec.scenario.iterationInTest]);
    } else if (scenarioName === "create") {
        createUrl();
    } else {
        // Test-workload assumption: 90% redirects and 10% URL creation.
        if (exec.scenario.iterationInTest % 10 === 0) {
            createUrl();
        } else {
            redirect(shortCode);
        }
    }

    if (pacingSeconds > 0) {
        sleep(pacingSeconds);
    }
}
