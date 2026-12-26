import fs from "node:fs";
import path from "node:path";
import { MongoClient } from "mongodb";

function loadDotEnv() {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

function roundMs(value) {
  return Math.round(Math.max(0, value) * 100) / 100;
}

function nearestRankPercentile(sorted, percentile) {
  if (sorted.length === 0) return 0;
  const idx = Math.ceil((percentile / 100) * sorted.length) - 1;
  return roundMs(sorted[Math.min(sorted.length - 1, Math.max(0, idx))]);
}

function computeStats(durations) {
  if (durations.length === 0) {
    return { minMs: 0, avgMs: 0, p50Ms: 0, p95Ms: 0, p99Ms: 0, maxMs: 0 };
  }
  const sorted = [...durations].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  return {
    minMs: roundMs(sorted[0]),
    avgMs: roundMs(sum / sorted.length),
    p50Ms: nearestRankPercentile(sorted, 50),
    p95Ms: nearestRankPercentile(sorted, 95),
    p99Ms: nearestRankPercentile(sorted, 99),
    maxMs: roundMs(sorted[sorted.length - 1]),
  };
}

function parseArgs(argv) {
  const opts = {
    url: "http://localhost:3000",
    allowProd: process.env.LOADTEST_ALLOW_PROD === "1",
    requests: 100,
    concurrency: 10,
    routes: ["/login", "/discover", "/api/v1/me"],
    token: "",
    label: "CLI Load Benchmark",
    save: true,
    notes: "",
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      opts.help = true;
    } else if (arg === "--url" && argv[i + 1]) {
      opts.url = argv[++i];
    } else if ((arg === "--requests" || arg === "-n") && argv[i + 1]) {
      opts.requests = Math.min(10000, Math.max(1, Number(argv[++i]) || 100));
    } else if ((arg === "--concurrency" || arg === "-c") && argv[i + 1]) {
      opts.concurrency = Math.min(200, Math.max(1, Number(argv[++i]) || 10));
    } else if (arg === "--routes" && argv[i + 1]) {
      opts.routes = argv[++i]
        .split(",")
        .map((r) => r.trim())
        .filter(Boolean)
        .map((r) => (r.startsWith("/") ? r : `/${r}`));
    } else if (arg === "--token" && argv[i + 1]) {
      opts.token = argv[++i];
    } else if (arg === "--label" && argv[i + 1]) {
      opts.label = argv[++i];
    } else if (arg === "--notes" && argv[i + 1]) {
      opts.notes = argv[++i];
    } else if (arg === "--allow-prod") {
      opts.allowProd = true;
    } else if (arg === "--no-save") {
      opts.save = false;
    } else if (arg === "--save") {
      opts.save = true;
    }
  }

  return opts;
}

function printHelp() {
  console.log(`Alma Performance & Load Test CLI

Usage:
  pnpm loadtest -- [options]

Options:
  --url <baseUrl>         Target base URL (default: http://localhost:3000)
  --allow-prod            Required for any non-loopback target (or LOADTEST_ALLOW_PROD=1)
  --requests, -n <num>    Total HTTP requests to execute (default: 100, max: 10000)
  --concurrency, -c <num> Concurrent worker count (default: 10, max: 200)
  --routes <list>         Comma-separated relative paths (default: /login,/discover,/api/v1/me)
  --token <jwt>           Optional access_token cookie value for authenticated endpoints
  --label "<text>"        Display label stored in /admin/performance (default: CLI Load Benchmark)
  --notes "<text>"        Optional notes saved alongside report
  --no-save               Print report only; skip persisting to MongoDB load_test_runs
  --help, -h              Show help
`);
}

async function main() {
  loadDotEnv();
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    process.exit(0);
  }

  const baseUrl = args.url.replace(/\/+$/, "");
  let hostname = "";
  try { hostname = new URL(baseUrl).hostname; } catch { /* refused below */ }
  const isLoopback = ["localhost", "127.0.0.1", "::1"].includes(hostname);
  if (!isLoopback && !args.allowProd) {
    console.error(`Refusing to load-test non-loopback target ${baseUrl}. Pass --allow-prod if you mean it.`);
    process.exit(1);
  }
  if (args.routes.length === 0) {
    console.error("Error: At least one route must be specified via --routes.");
    process.exit(1);
  }

  console.log(
    `Starting load test: "${args.label}" -> ${baseUrl} (${args.requests} requests @ concurrency ${args.concurrency})`
  );
  console.log(`Routes: ${args.routes.join(", ")}`);

  const results = [];
  let nextIndex = 0;
  const startedAt = performance.now();

  async function worker() {
    while (true) {
      const idx = nextIndex++;
      if (idx >= args.requests) break;
      const route = args.routes[idx % args.routes.length];
      const reqStart = performance.now();
      let status = 0;
      let isError = false;

      try {
        const res = await fetch(`${baseUrl}${route}`, {
          method: "GET",
          redirect: "manual",
          headers: args.token ? { Cookie: `access_token=${args.token}` } : undefined,
        });
        status = res.status;
        await res.arrayBuffer().catch(() => {});
        if (status >= 500) {
          isError = true;
        }
      } catch {
        isError = true;
      }

      results.push({
        route,
        status,
        isError,
        durationMs: performance.now() - reqStart,
      });
    }
  }

  const workerCount = Math.min(args.concurrency, args.requests);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  const durationTotalMs = Math.max(1, performance.now() - startedAt);

  const allDurations = results.map((r) => r.durationMs);
  const overall = computeStats(allDurations);
  const errorCount = results.filter((r) => r.isError).length;
  const successCount = results.length - errorCount;
  const errorRatePct = Math.round((errorCount / results.length) * 10000) / 100;
  const rps = Math.round((results.length / (durationTotalMs / 1000)) * 100) / 100;

  const perRouteBreakdown = args.routes.map((route) => {
    const subset = results.filter((r) => r.route === route);
    const stats = computeStats(subset.map((s) => s.durationMs));
    return {
      route,
      requests: subset.length,
      errorCount: subset.filter((s) => s.isError).length,
      avgMs: stats.avgMs,
      p50Ms: stats.p50Ms,
      p95Ms: stats.p95Ms,
      p99Ms: stats.p99Ms,
    };
  });

  console.log("\n=== Benchmark Summary ===");
  console.log(`Requests:   ${results.length} total (${successCount} ok, ${errorCount} >=500/net errors, ${errorRatePct}% error rate)`);
  console.log(`Duration:   ${Math.round(durationTotalMs)} ms (${rps} req/sec)`);
  console.log(
    `Latency:    min=${overall.minMs}ms  avg=${overall.avgMs}ms  p50=${overall.p50Ms}ms  p95=${overall.p95Ms}ms  p99=${overall.p99Ms}ms  max=${overall.maxMs}ms`
  );
  console.log("\nPer-route breakdown:");
  for (const row of perRouteBreakdown) {
    console.log(
      `  ${row.route.padEnd(28)} n=${String(row.requests).padEnd(5)} err=${String(row.errorCount).padEnd(4)} p50=${row.p50Ms}ms  p95=${row.p95Ms}ms  p99=${row.p99Ms}ms`
    );
  }

  if (args.save) {
    const uri = process.env.MONGODB_URI;
    if (!uri) {
      console.warn("\nSkipped saving report: MONGODB_URI is not defined.");
    } else {
      const client = new MongoClient(uri, {
        serverSelectionTimeoutMS: 10000,
        ...(uri.startsWith("mongodb+srv://") ? { family: 4 } : {}),
      });
      try {
        await client.connect();
        const db = client.db(process.env.MONGODB_DB || "alumni_network");
        const inserted = await db.collection("load_test_runs").insertOne({
          label: args.label,
          source: "cli_benchmark",
          targetBaseUrl: baseUrl,
          routesTested: args.routes,
          totalRequests: results.length,
          concurrency: workerCount,
          successCount,
          errorCount,
          errorRatePct,
          rps,
          minMs: overall.minMs,
          avgMs: overall.avgMs,
          p50Ms: overall.p50Ms,
          p95Ms: overall.p95Ms,
          p99Ms: overall.p99Ms,
          maxMs: overall.maxMs,
          durationTotalMs: roundMs(durationTotalMs),
          perRouteBreakdown,
          notes: args.notes || undefined,
          createdAt: new Date(),
        });
        console.log(`\nSaved benchmark report to MongoDB load_test_runs (_id=${inserted.insertedId}).`);
      } finally {
        await client.close().catch(() => {});
      }
    }
  }
}

main().catch((err) => {
  console.error("Load test failed:", err);
  process.exit(1);
});
