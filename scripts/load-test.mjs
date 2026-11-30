import { performance } from 'node:perf_hooks';

const MAX_REQUESTS = 20;
const MAX_CONCURRENCY = 5;
const REQUEST_TIMEOUT_MS = 5000;

function readBoundedInteger(name, defaultValue, maximum) {
  const rawValue = process.env[name];
  if (rawValue === undefined) {
    return defaultValue;
  }

  if (!/^[1-9]\d*$/.test(rawValue)) {
    throw new Error(`${name} must be a positive integer`);
  }

  const value = Number(rawValue);
  if (!Number.isSafeInteger(value) || value > maximum) {
    throw new Error(`${name} must not exceed ${maximum}`);
  }
  return value;
}

function getLocalUrl() {
  const url = new URL(process.env.LOAD_TEST_URL ?? 'http://127.0.0.1:3000/');
  const localHosts = new Set(['127.0.0.1', 'localhost', '[::1]']);

  if (
    !['http:', 'https:'].includes(url.protocol) ||
    !localHosts.has(url.hostname) ||
    url.username ||
    url.password ||
    !['/', '/v1/courses'].includes(url.pathname) ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      'LOAD_TEST_URL must be a local GET to / or /v1/courses without query parameters',
    );
  }
  return url;
}

function percentile(values, fraction) {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.ceil(sorted.length * fraction) - 1];
}

async function main() {
  const url = getLocalUrl();
  const requests = readBoundedInteger('LOAD_TEST_REQUESTS', 12, MAX_REQUESTS);
  const concurrency = readBoundedInteger(
    'LOAD_TEST_CONCURRENCY',
    2,
    MAX_CONCURRENCY,
  );
  if (concurrency > requests) {
    throw new Error('LOAD_TEST_CONCURRENCY cannot exceed request count');
  }

  const latenciesMs = [];
  const statusCounts = {};
  const failureReasons = {};
  let failures = 0;
  let nextRequest = 0;
  const startedAtUtc = new Date().toISOString();
  const startedAt = performance.now();

  async function worker() {
    while (nextRequest < requests) {
      nextRequest += 1;
      const requestStartedAt = performance.now();
      try {
        const response = await fetch(url, {
          method: 'GET',
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        await response.arrayBuffer();
        latenciesMs.push(performance.now() - requestStartedAt);
        statusCounts[response.status] =
          (statusCounts[response.status] ?? 0) + 1;
        if (!response.ok) {
          failures += 1;
          const reason = `HTTP_${response.status}`;
          failureReasons[reason] = (failureReasons[reason] ?? 0) + 1;
        }
      } catch (error) {
        latenciesMs.push(performance.now() - requestStartedAt);
        failures += 1;
        const reason = error instanceof Error ? error.name : 'UnknownError';
        failureReasons[reason] = (failureReasons[reason] ?? 0) + 1;
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  const durationMs = performance.now() - startedAt;
  const successfulResponses = Object.entries(statusCounts)
    .filter(([status]) => Number(status) >= 200 && Number(status) < 300)
    .reduce((total, [, count]) => total + count, 0);
  const metrics = {
    startedAtUtc,
    nodeVersion: process.version,
    target: `${url.hostname}:${url.port || (url.protocol === 'https:' ? 443 : 80)}${url.pathname}`,
    method: 'GET',
    requests,
    concurrency,
    durationMs: Number(durationMs.toFixed(2)),
    requestsPerSecond: Number((requests / (durationMs / 1000)).toFixed(2)),
    statusCounts,
    failures,
    failureReasons,
    latencyMs: {
      min: Number(Math.min(...latenciesMs).toFixed(2)),
      median: Number(percentile(latenciesMs, 0.5).toFixed(2)),
      p95: Number(percentile(latenciesMs, 0.95).toFixed(2)),
      max: Number(Math.max(...latenciesMs).toFixed(2)),
    },
  };

  console.log(JSON.stringify(metrics, null, 2));
  if (successfulResponses !== requests || failures > 0) {
    process.exitCode = 1;
  }
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Load test failed');
  process.exitCode = 1;
}
