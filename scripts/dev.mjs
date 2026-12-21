import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const rootDir = process.cwd();
const backendDir = path.join(rootDir, "backend");
const mlOnly = process.argv.includes("--ml-only");
const nextArgs = process.argv.slice(2).filter((arg) => arg !== "--ml-only");

const mlUrl = (process.env.ALMA_ML_SERVICE_URL || process.env.ML_SERVICE_URL || "http://127.0.0.1:8000").replace(/\/+$/, "");
let mlHost = "127.0.0.1";
let mlPort = "8000";
try {
  const parsed = new URL(mlUrl);
  mlHost = parsed.hostname || "127.0.0.1";
  mlPort = parsed.port || (parsed.protocol === "https:" ? "443" : "8000");
} catch {
  // Keep defaults
}

function getPythonExecutable() {
  const candidates =
    process.platform === "win32"
      ? [
          path.join(backendDir, ".venv", "Scripts", "python.exe"),
          "python",
        ]
      : [
          path.join(backendDir, ".venv", "bin", "python"),
          "python3",
          "python",
        ];

  for (const candidate of candidates) {
    if (candidate === "python" || candidate === "python3" || fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

async function isMlHealthy() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 350);
  try {
    const res = await fetch(`${mlUrl}/api/health`, { signal: controller.signal });
    if (!res.ok) return false;
    const data = await res.json();
    return Boolean(data?.model_loaded);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function waitForMlReady(timeoutMs = 15000, hasExited = () => false) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (hasExited()) return false;
    if (await isMlHealthy()) return true;
    await new Promise((resolve) => setTimeout(resolve, 350));
  }
  return false;
}

function hasPythonMlDeps(pythonExe) {
  try {
    const res = spawnSync(pythonExe, ["-c", "import uvicorn, fastembed"], {
      cwd: rootDir,
      stdio: "ignore",
      timeout: 5000,
    });
    return res.status === 0;
  } catch {
    return false;
  }
}

function startMlServer(pythonExe) {
  console.log(`[ALMA Dev] Starting FastAPI BGE embedding service on ${mlHost}:${mlPort}...`);
  const proc = spawn(
    pythonExe,
    ["-m", "uvicorn", "app.main:app", "--app-dir", "backend", "--host", mlHost, "--port", mlPort],
    {
      cwd: rootDir,
      stdio: "inherit",
      env: { ...process.env },
    }
  );
  proc.on("error", (err) => {
    console.warn(`[ALMA Dev] Could not start FastAPI ML service: ${err.message}`);
  });
  return proc;
}

async function main() {
  const pythonExe = getPythonExecutable();
  let mlProc = null;

  if (mlOnly) {
    if (!pythonExe || !hasPythonMlDeps(pythonExe)) {
      console.error(
        "[ALMA Dev] Python ML dependencies (`uvicorn`, `fastembed`) not found. " +
          "Set up `backend/.venv`, install `backend/requirements.txt`, and run `python backend/scripts/download_model.py`."
      );
      process.exit(1);
    }
    mlProc = startMlServer(pythonExe);
    const forwardStop = () => {
      if (mlProc && !mlProc.killed) mlProc.kill("SIGTERM");
      process.exit(0);
    };
    process.on("SIGINT", forwardStop);
    process.on("SIGTERM", forwardStop);
    mlProc.on("exit", (code) => process.exit(code ?? 0));
    return;
  }

  const alreadyRunning = await isMlHealthy();
  if (alreadyRunning) {
    console.log(`[ALMA Dev] FastAPI BGE embedding service already active at ${mlUrl}`);
  } else if (pythonExe && fs.existsSync(path.join(backendDir, "app", "main.py"))) {
    if (!hasPythonMlDeps(pythonExe)) {
      console.warn(
        `[ALMA Dev] Python ML dependencies missing in '${pythonExe}'; starting Next.js without local ML sidecar (using structured fallback). ` +
          "To enable BGE semantic search, set up backend/.venv (`pip install -r backend/requirements.txt` and `python backend/scripts/download_model.py`)."
      );
    } else {
      let mlExited = false;
      mlProc = startMlServer(pythonExe);
      mlProc.on("exit", () => {
        mlExited = true;
      });
      void waitForMlReady(15000, () => mlExited).then((ready) => {
        if (ready) {
          console.log(`[ALMA Dev] FastAPI BGE embedding service ready at ${mlUrl}`);
        } else if (mlExited) {
          console.warn(
            "[ALMA Dev] FastAPI ML sidecar exited during startup; Next.js will continue with structured fallback."
          );
        } else {
          console.warn(
            `[ALMA Dev] FastAPI ML service did not finish startup within 15s; Next.js will retry automatically once ready.`
          );
        }
      });
    }
  } else {
    console.warn("[ALMA Dev] backend/.venv not found; starting Next.js without local ML sidecar.");
  }

  const nextCli = path.join(rootDir, "node_modules", "next", "dist", "bin", "next");

  const nextProc = spawn(process.execPath, [nextCli, "dev", ...nextArgs], {
    cwd: rootDir,
    stdio: "inherit",
    env: {
      ...process.env,
      ALMA_ML_SERVICE_URL: mlUrl,
    },
  });

  const cleanup = () => {
    if (nextProc && !nextProc.killed) {
      nextProc.kill("SIGTERM");
    }
    if (mlProc && !mlProc.killed) {
      mlProc.kill("SIGTERM");
    }
  };

  process.on("SIGINT", () => {
    cleanup();
    process.exit(0);
  });
  process.on("SIGTERM", () => {
    cleanup();
    process.exit(0);
  });

  nextProc.on("exit", (code) => {
    if (mlProc && !mlProc.killed) {
      mlProc.kill("SIGTERM");
    }
    process.exit(code ?? 0);
  });
}

main().catch((err) => {
  console.error("[ALMA Dev] Startup error:", err);
  process.exit(1);
});
