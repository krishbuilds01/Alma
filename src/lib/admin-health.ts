import os from "node:os";
import mongoose from "mongoose";
import { cloudinary } from "@/lib/cloudinary";
import { connectDB } from "@/lib/db";
import {
  getConfiguredMlServiceUrl,
  probeMlServiceHealth,
} from "@/lib/recommendation/embedding";
import { redis, isRedisAvailable } from "@/lib/redis";
import { getPusherServer } from "@/lib/pusher-server";
import { probeGrafanaLoki } from "@/lib/loki-logger";

export type HealthProbeState = "healthy" | "degraded" | "down" | "unconfigured";

export interface HealthServiceProbe {
  key: string;
  label: string;
  status: HealthProbeState;
  latencyMs?: number;
  detail: string;
}

export interface DatabaseStatsSnapshot {
  dbName: string;
  collections: number;
  objects: number;
  dataSizeMb: number;
  storageSizeMb: number;
  indexSizeMb: number;
  totalSizeMb: number;
}

export interface AdminHealthSnapshot {
  checkedAt: string;
  overallStatus: "healthy" | "degraded" | "critical";
  services: HealthServiceProbe[];
  runtime: {
    nodeVersion: string;
    platform: string;
    uptimeSeconds: number;
    rssMb: number;
    heapUsedMb: number;
    heapTotalMb: number;
    cpuCount: number;
    renderServiceName: string | null;
    renderInstanceId: string | null;
    renderGitCommit: string | null;
    renderExternalUrl: string | null;
  };
  databaseStats: DatabaseStatsSnapshot;
}

function roundMb(bytes: number): number {
  return Math.round((Math.max(0, bytes) / (1024 * 1024)) * 100) / 100;
}

async function probeMongoAndStats(): Promise<{
  probe: HealthServiceProbe;
  stats: DatabaseStatsSnapshot;
}> {
  const start = Date.now();
  try {
    await connectDB();
    const db = mongoose.connection.db;
    if (!db) {
      return {
        probe: {
          key: "mongodb",
          label: "MongoDB Atlas",
          status: "degraded",
          latencyMs: Date.now() - start,
          detail: "Connection established without active database handle.",
        },
        stats: {
          dbName: "unknown",
          collections: 0,
          objects: 0,
          dataSizeMb: 0,
          storageSizeMb: 0,
          indexSizeMb: 0,
          totalSizeMb: 0,
        },
      };
    }

    await db.admin().ping();
    const latencyMs = Date.now() - start;
    const rawStats = await db.stats();
    const dataSizeMb = roundMb(Number(rawStats.dataSize || 0));
    const storageSizeMb = roundMb(Number(rawStats.storageSize || 0));
    const indexSizeMb = roundMb(Number(rawStats.indexSize || 0));

    return {
      probe: {
        key: "mongodb",
        label: "MongoDB Atlas",
        status: latencyMs > 1200 ? "degraded" : "healthy",
        latencyMs,
        detail: `Database "${db.databaseName}" reachable (${rawStats.collections || 0} collections).`,
      },
      stats: {
        dbName: db.databaseName,
        collections: Number(rawStats.collections || 0),
        objects: Number(rawStats.objects || 0),
        dataSizeMb,
        storageSizeMb,
        indexSizeMb,
        totalSizeMb: Math.round((storageSizeMb + indexSizeMb) * 100) / 100,
      },
    };
  } catch (err) {
    return {
      probe: {
        key: "mongodb",
        label: "MongoDB Atlas",
        status: "down",
        latencyMs: Date.now() - start,
        detail: err instanceof Error ? err.message : "Database ping failed.",
      },
      stats: {
        dbName: "unavailable",
        collections: 0,
        objects: 0,
        dataSizeMb: 0,
        storageSizeMb: 0,
        indexSizeMb: 0,
        totalSizeMb: 0,
      },
    };
  }
}

async function probeRedisService(): Promise<HealthServiceProbe> {
  if (!isRedisAvailable() || !redis) {
    return {
      key: "redis",
      label: "Upstash Redis",
      status: "unconfigured",
      detail: "UPSTASH_REDIS_REST_URL / TOKEN not configured; MongoDB rate-limit fallback active.",
    };
  }
  const start = Date.now();
  try {
    const pong = await redis.ping();
    const latencyMs = Date.now() - start;
    return {
      key: "redis",
      label: "Upstash Redis",
      status: pong ? "healthy" : "degraded",
      latencyMs,
      detail: `PING responded cleanly (${String(pong)}).`,
    };
  } catch (err) {
    return {
      key: "redis",
      label: "Upstash Redis",
      status: "down",
      latencyMs: Date.now() - start,
      detail: err instanceof Error ? err.message : "Redis PING failed.",
    };
  }
}

async function probeMlService(): Promise<HealthServiceProbe> {
  const mlUrl = getConfiguredMlServiceUrl();
  if (!mlUrl) {
    return {
      key: "ml_service",
      label: "ML Recommendation Engine",
      status: "unconfigured",
      detail:
        "Neither ALMA_ML_SERVICE_URL nor ML_SERVICE_URL is set. The ML client falls back to localhost; deployed searches need a reachable service URL.",
    };
  }
  const start = Date.now();
  try {
    const result = await probeMlServiceHealth();
    const latencyMs = Date.now() - start;
    return {
      key: "ml_service",
      label: "ML Recommendation Engine",
      status: result.healthy ? "healthy" : "down",
      latencyMs,
      detail: result.healthy
        ? `FastAPI embedding service reachable at ${mlUrl}.`
        : `${result.detail} Target: ${mlUrl}.`,
    };
  } catch (err) {
    return {
      key: "ml_service",
      label: "ML Recommendation Engine",
      status: "down",
      latencyMs: Date.now() - start,
      detail: err instanceof Error ? err.message : "ML health probe failed.",
    };
  }
}

function probeResendService(): HealthServiceProbe {
  const key = process.env.RESEND_API_KEY?.trim();
  const from = process.env.RESEND_FROM_EMAIL?.trim() || "onboarding@resend.dev";
  if (!key) {
    return {
      key: "resend",
      label: "Resend Transactional Email",
      status: "unconfigured",
      detail: "RESEND_API_KEY missing; verification & alert emails cannot send.",
    };
  }
  return {
    key: "resend",
    label: "Resend Transactional Email",
    status: from === "onboarding@resend.dev" ? "degraded" : "healthy",
    detail:
      from === "onboarding@resend.dev"
        ? `API key active with sandbox sender (${from}). Set a verified domain sender for production.`
        : `Configured with sender ${from}.`,
  };
}

function probePusherService(): HealthServiceProbe {
  const server = getPusherServer();
  const clientKey = process.env.NEXT_PUBLIC_PUSHER_KEY?.trim();
  if (!server || !clientKey) {
    return {
      key: "pusher",
      label: "Pusher Real-Time Channels",
      status: "unconfigured",
      detail: "Pusher server/client keys incomplete; support chat uses polling fallback.",
    };
  }
  return {
    key: "pusher",
    label: "Pusher Real-Time Channels",
    status: "healthy",
    detail: `Cluster "${process.env.NEXT_PUBLIC_PUSHER_CLUSTER || process.env.PUSHER_CLUSTER || "mt1"}" ready.`,
  };
}

function isCloudinaryConfigured(): boolean {
  const cloudName =
    process.env.CLOUDINARY_CLOUD_NAME || process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
  return Boolean(
    process.env.CLOUDINARY_URL ||
      (cloudName && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET)
  );
}

async function probeCloudinaryService(): Promise<HealthServiceProbe> {
  if (!isCloudinaryConfigured()) {
    return {
      key: "cloudinary",
      label: "Cloudinary Asset Storage",
      status: "unconfigured",
      detail: "Cloudinary credentials not configured.",
    };
  }
  const start = Date.now();
  try {
    const res = await cloudinary.api.ping();
    const latencyMs = Date.now() - start;
    const ok = res?.status === "ok";
    return {
      key: "cloudinary",
      label: "Cloudinary Asset Storage",
      status: ok ? "healthy" : "degraded",
      latencyMs,
      detail: ok ? "Admin API ping succeeded." : "Unexpected ping status from Cloudinary.",
    };
  } catch (err) {
    return {
      key: "cloudinary",
      label: "Cloudinary Asset Storage",
      status: "down",
      latencyMs: Date.now() - start,
      detail: err instanceof Error ? err.message : "Cloudinary ping failed.",
    };
  }
}

async function probeLokiService(): Promise<HealthServiceProbe> {
  const res = await probeGrafanaLoki();
  return {
    key: "grafana_loki",
    label: "Grafana Cloud Loki",
    status: res.status,
    latencyMs: res.latencyMs,
    detail: res.detail,
  };
}

export async function collectAdminHealthSnapshot(): Promise<AdminHealthSnapshot> {
  const [mongoResult, redisProbe, mlProbe, cloudinaryProbe, lokiProbe] = await Promise.all([
    probeMongoAndStats(),
    probeRedisService(),
    probeMlService(),
    probeCloudinaryService(),
    probeLokiService(),
  ]);

  const services: HealthServiceProbe[] = [
    mongoResult.probe,
    redisProbe,
    mlProbe,
    probeResendService(),
    cloudinaryProbe,
    probePusherService(),
    lokiProbe,
  ];

  const hasMongoDown = mongoResult.probe.status === "down";
  const hasDownOrDegraded = services.some(
    (s) => s.status === "down" || s.status === "degraded"
  );

  const mem = process.memoryUsage();
  return {
    checkedAt: new Date().toISOString(),
    overallStatus: hasMongoDown ? "critical" : hasDownOrDegraded ? "degraded" : "healthy",
    services,
    runtime: {
      nodeVersion: process.version,
      platform: `${process.platform} (${process.arch})`,
      uptimeSeconds: Math.round(process.uptime()),
      rssMb: roundMb(mem.rss),
      heapUsedMb: roundMb(mem.heapUsed),
      heapTotalMb: roundMb(mem.heapTotal),
      cpuCount: os.cpus().length,
      renderServiceName: process.env.RENDER_SERVICE_NAME || null,
      renderInstanceId: process.env.RENDER_INSTANCE_ID || null,
      renderGitCommit: process.env.RENDER_GIT_COMMIT || null,
      renderExternalUrl: process.env.RENDER_EXTERNAL_URL || null,
    },
    databaseStats: mongoResult.stats,
  };
}
