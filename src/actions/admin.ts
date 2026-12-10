"use server";

import { revalidatePath } from "next/cache";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { generateSecret, generateURI, verifySync } from "otplib";
import { connectDB, toPlainDatabaseError } from "@/lib/db";
import { User, Institution, AuditLog, AuthRefreshToken } from "@/lib/models";
import { writeSystemLog, SystemLog } from "@/lib/models/SystemLog";
import {
  classifyAdminError,
  generateStrongTemporaryPassword,
  getAdminContext,
  validatePasswordStrength,
  type AdminActionErrorCode,
} from "@/lib/admin-context";
import { isOfficerRole } from "@/lib/token-verify";
import { redis, isRedisAvailable } from "@/lib/redis";
import { checkMlServiceHealth } from "@/lib/recommendation/embedding";
import { buildAlmaEmailHtml, escapeHtml, sendAlmaEmail } from "@/lib/email";
import { DEFAULT_INSTITUTION_NAME } from "@/lib/config";

export type ProvisionableOfficerRole =
  | "alumni_relations_officer"
  | "placement_officer";

export interface AdminOfficerItem {
  id: string;
  name: string;
  email: string;
  role: ProvisionableOfficerRole;
  institutionId: string;
  mustChangePassword: boolean;
  isSuspended: boolean;
  suspendedAt: string | null;
  suspendedReason: string | null;
  twoFactorEnabled: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface AdminInstitutionOption {
  code: string;
  name: string;
  domain?: string;
}

export interface ServiceProbeStatus {
  key: string;
  label: string;
  status: "healthy" | "degraded" | "unconfigured" | "down";
  latencyMs?: number;
  detail: string;
}

export interface AdminSystemLogItem {
  id: string;
  level: string;
  category: string;
  action: string;
  message: string;
  actorEmail?: string;
  actorRole?: string;
  createdAt: string;
}

function serializeOfficerUser(doc: {
  _id: unknown;
  name?: string;
  email: string;
  role: string;
  institutionId?: string;
  mustChangePassword?: boolean;
  isSuspended?: boolean;
  suspendedAt?: Date | null;
  suspendedReason?: string | null;
  twoFactorEnabled?: boolean;
  lastLoginAt?: Date | null;
  createdAt?: Date;
}): AdminOfficerItem {
  const normalizedRole: ProvisionableOfficerRole =
    doc.role === "placement_officer"
      ? "placement_officer"
      : "alumni_relations_officer";

  return {
    id: String(doc._id),
    name: doc.name || doc.email.split("@")[0],
    email: doc.email,
    role: normalizedRole,
    institutionId: doc.institutionId || "INST-001",
    mustChangePassword: Boolean(doc.mustChangePassword),
    isSuspended: Boolean(doc.isSuspended),
    suspendedAt: doc.suspendedAt ? new Date(doc.suspendedAt).toISOString() : null,
    suspendedReason: doc.suspendedReason ?? null,
    twoFactorEnabled: Boolean(doc.twoFactorEnabled),
    lastLoginAt: doc.lastLoginAt ? new Date(doc.lastLoginAt).toISOString() : null,
    createdAt: doc.createdAt
      ? new Date(doc.createdAt).toISOString()
      : new Date().toISOString(),
  };
}

async function sendOfficerCredentialEmail(params: {
  to: string;
  officerName: string;
  role: ProvisionableOfficerRole;
  institutionName: string;
  temporaryPassword: string;
  isReset: boolean;
}): Promise<{ emailSent: boolean; emailSkipped: boolean; emailWarning?: string }> {
  const roleLabel =
    params.role === "placement_officer"
      ? "Placement Officer"
      : "Alumni Relations Officer";
  const subject = params.isReset
    ? `Your Alma ${roleLabel} password has been reset`
    : `Welcome to Alma — Your ${roleLabel} account credentials`;
  const heading = params.isReset
    ? "Your Officer Password Was Reset"
    : "Your Alumni Officer Account Is Ready";
  const intro = params.isReset
    ? `System Administration reset your password for the ${params.institutionName} Officer Portal.`
    : `System Administration provisioned your ${roleLabel} account for ${params.institutionName}.`;

  const bodyHtml = buildAlmaEmailHtml({
    previewText: `${heading}. Temporary password: ${params.temporaryPassword}`,
    institutionName: params.institutionName,
    ctaLabel: "Sign In to Officer Portal",
    ctaPath: "/login",
    ctaVariant: "dark",
    footerSignOff: "Alma System Administration,",
    bodyHtml: `
      <h2 style="margin:0 0 12px 0;font-size:20px;font-weight:700;color:#1c1917;">${escapeHtml(heading)}</h2>
      <p style="font-size:15px;margin:0 0 16px 0;color:#334155;">Hello ${escapeHtml(params.officerName)},</p>
      <p style="font-size:15px;margin:0 0 18px 0;color:#334155;">${escapeHtml(intro)}</p>
      <div style="background-color:#fafaf9;border:1px solid #e7e5e4;border-radius:12px;padding:16px 18px;margin:18px 0;">
        <p style="margin:0 0 8px 0;font-size:13px;color:#475569;"><strong>Login Email ID:</strong> ${escapeHtml(params.to)}</p>
        <p style="margin:0 0 8px 0;font-size:13px;color:#475569;"><strong>Assigned Role:</strong> ${escapeHtml(roleLabel)}</p>
        <p style="margin:0;font-size:13px;color:#475569;"><strong>Temporary Password:</strong> <code style="background:#fff7ed;color:#c2410c;padding:3px 8px;border-radius:6px;font-size:14px;font-weight:700;">${escapeHtml(params.temporaryPassword)}</code></p>
      </div>
      <p style="font-size:13px;color:#b45309;margin:0;"><strong>Security Requirement:</strong> You will be required to choose a new personal password on your first sign-in before accessing the Officer Portal.</p>
    `,
  });

  const text = `${intro}\n\nLogin Email: ${params.to}\nRole: ${roleLabel}\nTemporary Password: ${params.temporaryPassword}\n\nYou will be required to set a new password on your first login.`;

  const res = await sendAlmaEmail({
    to: params.to,
    subject,
    text,
    html: bodyHtml,
  });

  if (res.skipped) {
    return {
      emailSent: false,
      emailSkipped: true,
      emailWarning:
        "RESEND_API_KEY is not configured. Share the generated temporary password securely using the one-time copy panel.",
    };
  }

  if (res.error) {
    return {
      emailSent: false,
      emailSkipped: false,
      emailWarning:
        "Resend rejected email delivery (for example unverified recipient under onboarding@resend.dev). Copy and share the temporary password manually.",
    };
  }

  return { emailSent: true, emailSkipped: false };
}

async function resolveInstitutionOptions(): Promise<AdminInstitutionOption[]> {
  const docs = await Institution.find({ status: "active" })
    .select("code name domain")
    .sort({ code: 1 })
    .lean();

  if (docs.length === 0) {
    return [
      {
        code: "INST-001",
        name: DEFAULT_INSTITUTION_NAME,
        domain: "lpu.in",
      },
    ];
  }

  return docs.map((inst) => ({
    code: inst.code,
    name: inst.name,
    domain: inst.domain,
  }));
}

async function probeServiceHealth(): Promise<ServiceProbeStatus[]> {
  const probes: ServiceProbeStatus[] = [];

  // 1. MongoDB Atlas ping
  const mongoStart = Date.now();
  try {
    await connectDB();
    const adminDb = mongoose.connection.db?.admin();
    if (adminDb) {
      await adminDb.ping();
    }
    probes.push({
      key: "mongodb",
      label: "MongoDB Atlas",
      status: "healthy",
      latencyMs: Date.now() - mongoStart,
      detail: `Primary connection ready (pool ${mongoose.connection.readyState === 1 ? "connected" : "state " + mongoose.connection.readyState})`,
    });
  } catch (err) {
    probes.push({
      key: "mongodb",
      label: "MongoDB Atlas",
      status: "down",
      latencyMs: Date.now() - mongoStart,
      detail: err instanceof Error ? err.message : "Database ping failed",
    });
  }

  // 2. Upstash Redis ping
  const redisStart = Date.now();
  if (!process.env.UPSTASH_REDIS_REST_URL || !process.env.UPSTASH_REDIS_REST_TOKEN) {
    probes.push({
      key: "redis",
      label: "Upstash Redis",
      status: "unconfigured",
      detail: "Using in-memory fallback (credentials unset)",
    });
  } else if (redis && isRedisAvailable()) {
    try {
      await Promise.race([
        redis.ping(),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error("Redis ping timeout")), 1500)
        ),
      ]);
      probes.push({
        key: "redis",
        label: "Upstash Redis",
        status: "healthy",
        latencyMs: Date.now() - redisStart,
        detail: "REST cache & rate-limit bucket active",
      });
    } catch {
      probes.push({
        key: "redis",
        label: "Upstash Redis",
        status: "degraded",
        latencyMs: Date.now() - redisStart,
        detail: "Ping timed out; circuit breaker fallback engaged",
      });
    }
  } else {
    probes.push({
      key: "redis",
      label: "Upstash Redis",
      status: "degraded",
      detail: "Circuit breaker open; running local fallback",
    });
  }

  // 3. FastAPI ML Service /api/health
  const mlStart = Date.now();
  const mlConfigured = Boolean(process.env.ML_SERVICE_URL?.trim());
  if (!mlConfigured) {
    probes.push({
      key: "ml_service",
      label: "Recommendation ML Service",
      status: "unconfigured",
      detail: "ML_SERVICE_URL not configured; heuristic matching active",
    });
  } else {
    const mlHealthy = await checkMlServiceHealth();
    probes.push({
      key: "ml_service",
      label: "Recommendation ML Service",
      status: mlHealthy ? "healthy" : "down",
      latencyMs: Date.now() - mlStart,
      detail: mlHealthy
        ? "BGE embedding service responding"
        : "ML /api/health unreachable or model warming up",
    });
  }

  // 4. Resend Email Dispatch
  probes.push({
    key: "resend",
    label: "Resend Transactional Email",
    status: process.env.RESEND_API_KEY?.trim() ? "healthy" : "unconfigured",
    detail: process.env.RESEND_API_KEY?.trim()
      ? `Sender: ${process.env.RESEND_FROM_EMAIL || "onboarding@resend.dev"}`
      : "RESEND_API_KEY unset",
  });

  // 5. Pusher Realtime Channels
  const pusherOk = Boolean(
    process.env.PUSHER_APP_ID &&
      process.env.PUSHER_KEY &&
      process.env.PUSHER_SECRET
  );
  probes.push({
    key: "pusher",
    label: "Pusher Realtime Messaging",
    status: pusherOk ? "healthy" : "unconfigured",
    detail: pusherOk
      ? `Cluster: ${process.env.PUSHER_CLUSTER || "mt1"}`
      : "Pusher credentials incomplete",
  });

  // 6. Cloudinary Object Storage
  const cloudinaryOk = Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
      process.env.CLOUDINARY_API_KEY &&
      process.env.CLOUDINARY_API_SECRET
  );
  probes.push({
    key: "cloudinary",
    label: "Cloudinary Media Storage",
    status: cloudinaryOk ? "healthy" : "unconfigured",
    detail: cloudinaryOk
      ? `Cloud: ${process.env.CLOUDINARY_CLOUD_NAME}`
      : "Cloudinary credentials unset",
  });

  return probes;
}

export async function getAdminOverviewData(): Promise<
  | {
      success: true;
      admin: {
        name: string;
        email: string;
        twoFactorEnabled: boolean;
      };
      officerSummary: {
        total: number;
        active: number;
        suspended: number;
        pendingPasswordSetup: number;
      };
      adminSummary: {
        total: number;
        active: number;
        twoFactorEnabled: number;
        suspended: number;
      };
      services: ServiceProbeStatus[];
      runtime: {
        nodeVersion: string;
        uptimeSeconds: number;
        rssMb: number;
        heapUsedMb: number;
      };
      recentLogs: AdminSystemLogItem[];
    }
  | { success: false; errorCode: AdminActionErrorCode; error: string }
> {
  try {
    const adminCtx = await getAdminContext();

    const [officerDocs, adminDocs, recentLogDocs, services] = await Promise.all([
      User.find({
        role: { $in: ["alumni_relations_officer", "placement_officer"] },
        isDeleted: { $ne: true },
      })
        .select("isSuspended mustChangePassword")
        .lean(),
      User.find({
        role: "administrator",
        isDeleted: { $ne: true },
      })
        .select("isSuspended twoFactorEnabled")
        .lean(),
      SystemLog.find({}).sort({ createdAt: -1 }).limit(10).lean(),
      probeServiceHealth(),
    ]);

    const mem = process.memoryUsage();

    return {
      success: true,
      admin: {
        name: adminCtx.adminName,
        email: adminCtx.adminEmail,
        twoFactorEnabled: adminCtx.twoFactorEnabled,
      },
      officerSummary: {
        total: officerDocs.length,
        active: officerDocs.filter((o) => !o.isSuspended).length,
        suspended: officerDocs.filter((o) => Boolean(o.isSuspended)).length,
        pendingPasswordSetup: officerDocs.filter(
          (o) => !o.isSuspended && Boolean(o.mustChangePassword)
        ).length,
      },
      adminSummary: {
        total: adminDocs.length,
        active: adminDocs.filter((a) => !a.isSuspended).length,
        twoFactorEnabled: adminDocs.filter((a) => Boolean(a.twoFactorEnabled)).length,
        suspended: adminDocs.filter((a) => Boolean(a.isSuspended)).length,
      },
      services,
      runtime: {
        nodeVersion: process.version,
        uptimeSeconds: Math.round(process.uptime()),
        rssMb: Math.round(mem.rss / (1024 * 1024)),
        heapUsedMb: Math.round(mem.heapUsed / (1024 * 1024)),
      },
      recentLogs: recentLogDocs.map((log) => ({
        id: String(log._id),
        level: log.level,
        category: log.category,
        action: log.action,
        message: log.message,
        actorEmail: log.actorEmail,
        actorRole: log.actorRole,
        createdAt: log.createdAt
          ? new Date(log.createdAt).toISOString()
          : new Date().toISOString(),
      })),
    };
  } catch (error) {
    const plain = toPlainDatabaseError(error);
    return {
      success: false,
      errorCode: classifyAdminError(plain),
      error: plain.message || "Unable to load System Admin overview.",
    };
  }
}

export async function getAdminOfficersData(): Promise<
  | {
      success: true;
      officers: AdminOfficerItem[];
      institutions: AdminInstitutionOption[];
    }
  | { success: false; errorCode: AdminActionErrorCode; error: string }
> {
  try {
    await getAdminContext();

    const [officerDocs, institutions] = await Promise.all([
      User.find({
        role: { $in: ["alumni_relations_officer", "placement_officer"] },
        isDeleted: { $ne: true },
      })
        .sort({ createdAt: -1 })
        .lean(),
      resolveInstitutionOptions(),
    ]);

    return {
      success: true,
      officers: officerDocs.map(serializeOfficerUser),
      institutions,
    };
  } catch (error) {
    const plain = toPlainDatabaseError(error);
    return {
      success: false,
      errorCode: classifyAdminError(plain),
      error: plain.message || "Unable to load officer directory.",
    };
  }
}

export async function provisionOfficerAccount(input: {
  name: string;
  email: string;
  role: ProvisionableOfficerRole;
  institutionId?: string;
}): Promise<{
  success: boolean;
  officer?: AdminOfficerItem;
  temporaryPassword?: string;
  emailSent?: boolean;
  emailSkipped?: boolean;
  emailWarning?: string;
  error?: string;
}> {
  try {
    const admin = await getAdminContext();

    const cleanName = typeof input.name === "string" ? input.name.trim() : "";
    const cleanEmail =
      typeof input.email === "string" ? input.email.trim().toLowerCase() : "";

    if (cleanName.length < 2 || cleanName.length > 100) {
      return { success: false, error: "Officer full name must be 2 to 100 characters." };
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { success: false, error: "Please enter a valid university email address." };
    }

    if (
      input.role !== "alumni_relations_officer" &&
      input.role !== "placement_officer"
    ) {
      return { success: false, error: "Invalid officer role selected." };
    }

    const existing = await User.collection.findOne({ email: cleanEmail });
    if (existing) {
      return {
        success: false,
        error: "An account with this email address already exists.",
      };
    }

    const targetInstCode =
      typeof input.institutionId === "string" && input.institutionId.trim()
        ? input.institutionId.trim().toUpperCase()
        : "INST-001";

    const instDoc = await Institution.findOne({ code: targetInstCode }).lean();
    const institutionName = instDoc?.name || DEFAULT_INSTITUTION_NAME;

    const temporaryPassword = generateStrongTemporaryPassword(14);
    const hashedPassword = await bcrypt.hash(temporaryPassword, 12);

    const newOfficer = await User.create({
      email: cleanEmail,
      name: cleanName,
      password: hashedPassword,
      role: input.role,
      institutionId: targetInstCode,
      mustChangePassword: true,
      isSuspended: false,
      twoFactorEnabled: false,
      createdByAdminId: new mongoose.Types.ObjectId(admin.adminId),
    });

    const delivery = await sendOfficerCredentialEmail({
      to: cleanEmail,
      officerName: cleanName,
      role: input.role,
      institutionName,
      temporaryPassword,
      isReset: false,
    });

    await Promise.all([
      AuditLog.create({
        institutionId: targetInstCode,
        actorId: new mongoose.Types.ObjectId(admin.adminId),
        actorRole: admin.role,
        action: "OFFICER_PROVISIONED",
        resource: "User",
        resourceId: String(newOfficer._id),
        details: {
          officerEmail: cleanEmail,
          officerName: cleanName,
          assignedRole: input.role,
          emailSent: delivery.emailSent,
        },
        timestamp: new Date(),
      }),
      writeSystemLog({
        level: delivery.emailSent ? "info" : "warn",
        category: "admin",
        action: "OFFICER_PROVISIONED",
        message: `Admin provisioned ${input.role} account for ${cleanEmail} (${targetInstCode}).`,
        actorId: admin.adminId,
        actorRole: admin.role,
        actorEmail: admin.adminEmail,
        institutionId: targetInstCode,
        metadata: { officerId: String(newOfficer._id), emailSent: delivery.emailSent },
      }),
    ]);

    revalidatePath("/admin");
    revalidatePath("/admin/officers");

    return {
      success: true,
      officer: serializeOfficerUser(newOfficer),
      temporaryPassword,
      emailSent: delivery.emailSent,
      emailSkipped: delivery.emailSkipped,
      emailWarning: delivery.emailWarning,
    };
  } catch (error) {
    console.error("Failed to provision officer account:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Error creating officer account.",
    };
  }
}

export async function resetOfficerPassword(officerId: string): Promise<{
  success: boolean;
  officerEmail?: string;
  temporaryPassword?: string;
  emailSent?: boolean;
  emailSkipped?: boolean;
  emailWarning?: string;
  error?: string;
}> {
  try {
    const admin = await getAdminContext();
    if (!mongoose.Types.ObjectId.isValid(officerId)) {
      return { success: false, error: "Invalid officer identifier." };
    }

    const officer = await User.findById(officerId);
    if (!officer || officer.isDeleted || !isOfficerRole(officer.role)) {
      return { success: false, error: "Officer account not found." };
    }

    const targetInstCode = officer.institutionId || "INST-001";
    const instDoc = await Institution.findOne({ code: targetInstCode }).lean();
    const institutionName = instDoc?.name || DEFAULT_INSTITUTION_NAME;

    const temporaryPassword = generateStrongTemporaryPassword(14);
    const hashedPassword = await bcrypt.hash(temporaryPassword, 12);

    officer.password = hashedPassword;
    officer.mustChangePassword = true;
    await officer.save();

    await AuthRefreshToken.updateMany(
      { userId: officer._id, revokedAt: null },
      { $set: { revokedAt: new Date() } }
    );

    const role: ProvisionableOfficerRole =
      officer.role === "placement_officer"
        ? "placement_officer"
        : "alumni_relations_officer";

    const delivery = await sendOfficerCredentialEmail({
      to: officer.email,
      officerName: officer.name || officer.email,
      role,
      institutionName,
      temporaryPassword,
      isReset: true,
    });

    await Promise.all([
      AuditLog.create({
        institutionId: targetInstCode,
        actorId: new mongoose.Types.ObjectId(admin.adminId),
        actorRole: admin.role,
        action: "OFFICER_PASSWORD_RESET_BY_ADMIN",
        resource: "User",
        resourceId: String(officer._id),
        details: {
          officerEmail: officer.email,
          emailSent: delivery.emailSent,
        },
        timestamp: new Date(),
      }),
      writeSystemLog({
        level: "warn",
        category: "admin",
        action: "OFFICER_PASSWORD_RESET",
        message: `Admin reset password and revoked refresh tokens for ${officer.email}.`,
        actorId: admin.adminId,
        actorRole: admin.role,
        actorEmail: admin.adminEmail,
        institutionId: targetInstCode,
      }),
    ]);

    revalidatePath("/admin");
    revalidatePath("/admin/officers");

    return {
      success: true,
      officerEmail: officer.email,
      temporaryPassword,
      emailSent: delivery.emailSent,
      emailSkipped: delivery.emailSkipped,
      emailWarning: delivery.emailWarning,
    };
  } catch (error) {
    console.error("Failed to reset officer password:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to reset officer password.",
    };
  }
}

export async function toggleOfficerSuspension(input: {
  officerId: string;
  suspend: boolean;
  reason?: string;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const admin = await getAdminContext();
    if (!mongoose.Types.ObjectId.isValid(input.officerId)) {
      return { success: false, error: "Invalid officer identifier." };
    }

    const officer = await User.findById(input.officerId);
    if (!officer || officer.isDeleted || !isOfficerRole(officer.role)) {
      return { success: false, error: "Officer account not found." };
    }

    const cleanReason =
      typeof input.reason === "string" ? input.reason.trim().slice(0, 500) : "";

    officer.isSuspended = input.suspend;
    officer.suspendedAt = input.suspend ? new Date() : null;
    officer.suspendedReason = input.suspend
      ? cleanReason || "Suspended by System Administration"
      : null;
    await officer.save();

    if (input.suspend) {
      await AuthRefreshToken.updateMany(
        { userId: officer._id, revokedAt: null },
        { $set: { revokedAt: new Date() } }
      );
    }

    const instCode = officer.institutionId || "INST-001";
    const actionName = input.suspend ? "OFFICER_SUSPENDED" : "OFFICER_REACTIVATED";

    await Promise.all([
      AuditLog.create({
        institutionId: instCode,
        actorId: new mongoose.Types.ObjectId(admin.adminId),
        actorRole: admin.role,
        action: actionName,
        resource: "User",
        resourceId: String(officer._id),
        details: {
          officerEmail: officer.email,
          reason: officer.suspendedReason,
        },
        timestamp: new Date(),
      }),
      writeSystemLog({
        level: input.suspend ? "warn" : "info",
        category: "admin",
        action: actionName,
        message: `${actionName} for ${officer.email}${officer.suspendedReason ? `: ${officer.suspendedReason}` : ""}`,
        actorId: admin.adminId,
        actorRole: admin.role,
        actorEmail: admin.adminEmail,
        institutionId: instCode,
      }),
    ]);

    revalidatePath("/admin");
    revalidatePath("/admin/officers");

    return { success: true };
  } catch (error) {
    console.error("Failed to toggle officer suspension:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to update officer status.",
    };
  }
}

export async function revokeOfficerSessions(
  officerId: string
): Promise<{ success: boolean; revokedCount?: number; error?: string }> {
  try {
    const admin = await getAdminContext();
    if (!mongoose.Types.ObjectId.isValid(officerId)) {
      return { success: false, error: "Invalid officer identifier." };
    }

    const officer = await User.findById(officerId).select("email role institutionId isDeleted").lean();
    if (!officer || officer.isDeleted || !isOfficerRole(officer.role)) {
      return { success: false, error: "Officer account not found." };
    }

    const res = await AuthRefreshToken.updateMany(
      { userId: officer._id, revokedAt: null },
      { $set: { revokedAt: new Date() } }
    );

    await writeSystemLog({
      level: "info",
      category: "admin",
      action: "OFFICER_SESSIONS_REVOKED",
      message: `Admin revoked ${res.modifiedCount} active refresh token(s) for ${officer.email}.`,
      actorId: admin.adminId,
      actorRole: admin.role,
      actorEmail: admin.adminEmail,
      institutionId: officer.institutionId || "INST-001",
    });

    revalidatePath("/admin/officers");
    return { success: true, revokedCount: res.modifiedCount };
  } catch (error) {
    console.error("Failed to revoke officer sessions:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Unable to revoke sessions.",
    };
  }
}

export async function getAdminSecurityData(): Promise<
  | {
      success: true;
      admin: {
        name: string;
        email: string;
        twoFactorEnabled: boolean;
        lastLoginAt: string | null;
      };
    }
  | { success: false; errorCode: AdminActionErrorCode; error: string }
> {
  try {
    const ctx = await getAdminContext();
    const user = await User.findById(ctx.adminId)
      .select("name email twoFactorEnabled lastLoginAt")
      .lean();

    if (!user) {
      return {
        success: false,
        errorCode: "UNAUTHORIZED",
        error: "Administrator record not found.",
      };
    }

    return {
      success: true,
      admin: {
        name: user.name || ctx.adminName,
        email: user.email,
        twoFactorEnabled: Boolean(user.twoFactorEnabled),
        lastLoginAt: user.lastLoginAt
          ? new Date(user.lastLoginAt).toISOString()
          : null,
      },
    };
  } catch (error) {
    const plain = toPlainDatabaseError(error);
    return {
      success: false,
      errorCode: classifyAdminError(plain),
      error: plain.message || "Unable to load admin security settings.",
    };
  }
}

export async function beginAdminTotpEnrollment(): Promise<{
  success: boolean;
  secret?: string;
  otpauthUrl?: string;
  error?: string;
}> {
  try {
    const ctx = await getAdminContext();
    const secret = generateSecret();
    const otpauthUrl = generateURI({
      issuer: "Alma System Admin",
      label: ctx.adminEmail,
      secret,
    });

    await User.updateOne(
      { _id: new mongoose.Types.ObjectId(ctx.adminId) },
      { $set: { twoFactorSecret: secret } }
    );

    return { success: true, secret, otpauthUrl };
  } catch (error) {
    console.error("TOTP setup init failed:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to initialize authenticator setup.",
    };
  }
}

export async function confirmAdminTotpEnrollment(code: string): Promise<{
  success: boolean;
  error?: string;
}> {
  try {
    const ctx = await getAdminContext();
    const cleanCode = typeof code === "string" ? code.trim() : "";
    if (!/^\d{6}$/.test(cleanCode)) {
      return { success: false, error: "Please enter the 6-digit code from your authenticator app." };
    }

    const user = await User.findById(ctx.adminId).select("+twoFactorSecret");
    if (!user || !user.twoFactorSecret) {
      return { success: false, error: "Please generate a new setup secret first." };
    }

    const check = verifySync({
      secret: user.twoFactorSecret,
      token: cleanCode,
      epochTolerance: 30,
    });

    if (!check.valid) {
      return { success: false, error: "Authenticator code did not match. Please verify device time and try again." };
    }

    user.twoFactorEnabled = true;
    await user.save();

    await writeSystemLog({
      level: "info",
      category: "auth",
      action: "ADMIN_TOTP_ENABLED",
      message: `System Administrator ${ctx.adminEmail} enabled TOTP authenticator 2FA.`,
      actorId: ctx.adminId,
      actorRole: ctx.role,
      actorEmail: ctx.adminEmail,
      institutionId: ctx.institutionId,
    });

    revalidatePath("/admin");
    revalidatePath("/admin/security");
    return { success: true };
  } catch (error) {
    console.error("Failed to confirm TOTP setup:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to enable TOTP.",
    };
  }
}

export async function disableAdminTotp(currentPassword: string): Promise<{
  success: boolean;
  error?: string;
}> {
  try {
    const ctx = await getAdminContext();
    if (!currentPassword) {
      return { success: false, error: "Current password is required." };
    }

    const user = await User.findById(ctx.adminId).select("+password +twoFactorSecret");
    if (!user || !user.password) {
      return { success: false, error: "Administrator record unavailable." };
    }

    const validPassword = await bcrypt.compare(currentPassword, user.password);
    if (!validPassword) {
      return { success: false, error: "Incorrect password." };
    }

    user.twoFactorEnabled = false;
    user.twoFactorSecret = undefined;
    await user.save();

    await writeSystemLog({
      level: "warn",
      category: "auth",
      action: "ADMIN_TOTP_DISABLED",
      message: `System Administrator ${ctx.adminEmail} switched back to email OTP 2FA.`,
      actorId: ctx.adminId,
      actorRole: ctx.role,
      actorEmail: ctx.adminEmail,
      institutionId: ctx.institutionId,
    });

    revalidatePath("/admin");
    revalidatePath("/admin/security");
    return { success: true };
  } catch (error) {
    console.error("Failed to disable TOTP:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to disable TOTP.",
    };
  }
}

export async function updateAdminPassword(input: {
  currentPassword: string;
  newPassword: string;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const ctx = await getAdminContext();
    const strengthError = validatePasswordStrength(input.newPassword);
    if (strengthError) {
      return { success: false, error: strengthError };
    }

    const user = await User.findById(ctx.adminId).select("+password");
    if (!user || !user.password) {
      return { success: false, error: "Administrator account unavailable." };
    }

    const validCurrent = await bcrypt.compare(input.currentPassword, user.password);
    if (!validCurrent) {
      return { success: false, error: "Current password is incorrect." };
    }

    if (input.currentPassword === input.newPassword) {
      return { success: false, error: "New password must be different from your current password." };
    }

    user.password = await bcrypt.hash(input.newPassword, 12);
    await user.save();

    await writeSystemLog({
      level: "info",
      category: "auth",
      action: "ADMIN_PASSWORD_UPDATED",
      message: `System Administrator ${ctx.adminEmail} updated account password.`,
      actorId: ctx.adminId,
      actorRole: ctx.role,
      actorEmail: ctx.adminEmail,
      institutionId: ctx.institutionId,
    });

    revalidatePath("/admin/security");
    return { success: true };
  } catch (error) {
    console.error("Failed to update admin password:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Unable to update password.",
    };
  }
}

// ============================================================================
// PEER ADMINISTRATOR PROVISIONING & MANAGEMENT
// ============================================================================

export interface AdminAccountItem {
  id: string;
  name: string;
  email: string;
  institutionId: string;
  mustChangePassword: boolean;
  isSuspended: boolean;
  suspendedReason: string | null;
  twoFactorEnabled: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

function serializeAdminUser(doc: {
  _id: unknown;
  name?: string;
  email: string;
  institutionId?: string;
  mustChangePassword?: boolean;
  isSuspended?: boolean;
  suspendedReason?: string | null;
  twoFactorEnabled?: boolean;
  lastLoginAt?: Date | null;
  createdAt?: Date;
}): AdminAccountItem {
  return {
    id: String(doc._id),
    name: doc.name || doc.email.split("@")[0],
    email: doc.email,
    institutionId: doc.institutionId || "INST-001",
    mustChangePassword: Boolean(doc.mustChangePassword),
    isSuspended: Boolean(doc.isSuspended),
    suspendedReason: doc.suspendedReason ?? null,
    twoFactorEnabled: Boolean(doc.twoFactorEnabled),
    lastLoginAt: doc.lastLoginAt ? new Date(doc.lastLoginAt).toISOString() : null,
    createdAt: doc.createdAt
      ? new Date(doc.createdAt).toISOString()
      : new Date().toISOString(),
  };
}

export async function getAdminAccountsData(): Promise<
  | {
      success: true;
      currentAdminId: string;
      admins: AdminAccountItem[];
      institutions: AdminInstitutionOption[];
    }
  | { success: false; errorCode: AdminActionErrorCode; error: string }
> {
  try {
    const ctx = await getAdminContext();

    const [adminDocs, institutions] = await Promise.all([
      User.find({
        role: "administrator",
        isDeleted: { $ne: true },
      })
        .sort({ createdAt: -1 })
        .lean(),
      resolveInstitutionOptions(),
    ]);

    return {
      success: true,
      currentAdminId: ctx.adminId,
      admins: adminDocs.map(serializeAdminUser),
      institutions,
    };
  } catch (error) {
    const plain = toPlainDatabaseError(error);
    return {
      success: false,
      errorCode: classifyAdminError(plain),
      error: plain.message || "Unable to load administrator directory.",
    };
  }
}

export async function provisionAdminAccount(input: {
  name: string;
  email: string;
  password: string;
  institutionId?: string;
  mustChangePassword?: boolean;
  sendEmail?: boolean;
}): Promise<{
  success: boolean;
  adminAccount?: AdminAccountItem;
  issuedPassword?: string;
  emailSent?: boolean;
  emailSkipped?: boolean;
  emailWarning?: string;
  error?: string;
}> {
  try {
    const actor = await getAdminContext();

    const cleanName = typeof input.name === "string" ? input.name.trim() : "";
    const cleanEmail =
      typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
    const rawPassword = typeof input.password === "string" ? input.password : "";

    if (cleanName.length < 2 || cleanName.length > 100) {
      return { success: false, error: "Administrator name must be 2 to 100 characters." };
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { success: false, error: "Please enter a valid email address." };
    }

    const strengthError = validatePasswordStrength(rawPassword);
    if (strengthError) {
      return { success: false, error: strengthError };
    }

    const existing = await User.collection.findOne({ email: cleanEmail });
    if (existing) {
      return {
        success: false,
        error: "An account with this email address already exists.",
      };
    }

    const targetInstCode =
      typeof input.institutionId === "string" && input.institutionId.trim()
        ? input.institutionId.trim().toUpperCase()
        : "INST-001";

    const instDoc = await Institution.findOne({ code: targetInstCode }).lean();
    const institutionName = instDoc?.name || DEFAULT_INSTITUTION_NAME;

    const hashedPassword = await bcrypt.hash(rawPassword, 12);
    const requirePasswordChange = Boolean(input.mustChangePassword);

    const createdAdmin = await User.create({
      email: cleanEmail,
      name: cleanName,
      password: hashedPassword,
      role: "administrator",
      institutionId: targetInstCode,
      isVerified: true,
      verificationStatus: "verified",
      mustChangePassword: requirePasswordChange,
      isSuspended: false,
      twoFactorEnabled: false,
      createdByAdminId: new mongoose.Types.ObjectId(actor.adminId),
    });

    let emailSent = false;
    let emailSkipped = true;
    let emailWarning: string | undefined;

    if (input.sendEmail !== false) {
      const delivery = await sendAlmaEmail({
        to: cleanEmail,
        subject: "Welcome to Alma — Your System Administrator credentials",
        text: `Hello ${cleanName},\n\nAn Alma System Administrator account has been created for you at ${institutionName}.\n\nEmail: ${cleanEmail}\nPassword: ${rawPassword}\n\nNote: Sign-in requires 2FA verification via email code or enrolled TOTP.`,
        html: buildAlmaEmailHtml({
          previewText: `Your Alma System Administrator account is ready.`,
          institutionName,
          ctaLabel: "Sign In to Admin Portal",
          ctaPath: "/login",
          ctaVariant: "dark",
          bodyHtml: `
            <h2 style="margin:0 0 12px 0;font-size:20px;font-weight:700;color:#1c1917;">System Administrator Account Provisioned</h2>
            <p style="font-size:15px;margin:0 0 16px 0;color:#334155;">Hello ${escapeHtml(cleanName)}, an administrator account has been created for you at ${escapeHtml(institutionName)}.</p>
            <div style="background-color:#fafaf9;border:1px solid #e7e5e4;border-radius:12px;padding:16px 18px;margin:18px 0;">
              <p style="margin:0 0 6px 0;font-size:13px;color:#57534e;"><strong>Email:</strong> ${escapeHtml(cleanEmail)}</p>
              <p style="margin:0;font-size:13px;color:#57534e;"><strong>Password:</strong> <code style="font-family:ui-monospace,monospace;">${escapeHtml(rawPassword)}</code></p>
            </div>
            <p style="font-size:13px;color:#64748b;margin:0;">All administrator sign-ins require 2FA verification. Please enroll an Authenticator app in Admin Security after signing in.</p>
          `,
        }),
      });
      emailSent = !delivery.error && !delivery.skipped;
      emailSkipped = Boolean(delivery.skipped);
      emailWarning = delivery.error ? String(delivery.error) : undefined;
    }

    await Promise.all([
      AuditLog.create({
        institutionId: targetInstCode,
        actorId: new mongoose.Types.ObjectId(actor.adminId),
        actorRole: actor.role,
        action: "ADMIN_PROVISIONED",
        resource: "User",
        resourceId: String(createdAdmin._id),
        details: {
          newAdminEmail: cleanEmail,
          newAdminName: cleanName,
          emailSent,
        },
        timestamp: new Date(),
      }),
      writeSystemLog({
        level: "info",
        category: "admin",
        action: "ADMIN_PROVISIONED",
        message: `Admin ${actor.adminEmail} created administrator account ${cleanEmail} (${targetInstCode}).`,
        actorId: actor.adminId,
        actorRole: actor.role,
        actorEmail: actor.adminEmail,
        institutionId: targetInstCode,
        metadata: { newAdminId: String(createdAdmin._id), emailSent },
      }),
    ]);

    revalidatePath("/admin");
    revalidatePath("/admin/admins");

    return {
      success: true,
      adminAccount: serializeAdminUser(createdAdmin),
      issuedPassword: rawPassword,
      emailSent,
      emailSkipped,
      emailWarning,
    };
  } catch (error) {
    console.error("Failed to provision admin account:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Error creating administrator account.",
    };
  }
}

export async function resetAdminAccountPassword(input: {
  targetAdminId: string;
  customPassword?: string;
  mustChangePassword?: boolean;
}): Promise<{
  success: boolean;
  adminEmail?: string;
  issuedPassword?: string;
  error?: string;
}> {
  try {
    const actor = await getAdminContext();

    if (!mongoose.isValidObjectId(input.targetAdminId)) {
      return { success: false, error: "Invalid administrator ID." };
    }

    const target = await User.findOne({
      _id: input.targetAdminId,
      role: "administrator",
      isDeleted: { $ne: true },
    });

    if (!target) {
      return { success: false, error: "Administrator account not found." };
    }

    const newPassword =
      input.customPassword && input.customPassword.length > 0
        ? input.customPassword
        : generateStrongTemporaryPassword(14);

    const strengthError = validatePasswordStrength(newPassword);
    if (strengthError) {
      return { success: false, error: strengthError };
    }

    target.password = await bcrypt.hash(newPassword, 12);
    if (typeof input.mustChangePassword === "boolean") {
      target.mustChangePassword = input.mustChangePassword;
    }
    await target.save();

    await AuthRefreshToken.updateMany(
      { userId: target._id, isRevoked: false },
      { $set: { isRevoked: true, revokedAt: new Date() } }
    );

    await Promise.all([
      AuditLog.create({
        institutionId: target.institutionId || "INST-001",
        actorId: new mongoose.Types.ObjectId(actor.adminId),
        actorRole: actor.role,
        action: "ADMIN_PASSWORD_RESET",
        resource: "User",
        resourceId: String(target._id),
        details: { targetEmail: target.email },
        timestamp: new Date(),
      }),
      writeSystemLog({
        level: "warn",
        category: "auth",
        action: "ADMIN_PASSWORD_RESET",
        message: `Admin ${actor.adminEmail} reset password for administrator ${target.email}.`,
        actorId: actor.adminId,
        actorRole: actor.role,
        actorEmail: actor.adminEmail,
        institutionId: target.institutionId || "INST-001",
      }),
    ]);

    revalidatePath("/admin/admins");
    return {
      success: true,
      adminEmail: target.email,
      issuedPassword: newPassword,
    };
  } catch (error) {
    console.error("Failed to reset admin password:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Unable to reset administrator password.",
    };
  }
}

export async function toggleAdminSuspension(input: {
  targetAdminId: string;
  suspend: boolean;
  reason?: string;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const actor = await getAdminContext();

    if (input.targetAdminId === actor.adminId) {
      return { success: false, error: "You cannot suspend your own administrator account." };
    }

    if (!mongoose.isValidObjectId(input.targetAdminId)) {
      return { success: false, error: "Invalid administrator ID." };
    }

    const target = await User.findOne({
      _id: input.targetAdminId,
      role: "administrator",
      isDeleted: { $ne: true },
    });

    if (!target) {
      return { success: false, error: "Administrator account not found." };
    }

    const cleanReason =
      typeof input.reason === "string" ? input.reason.trim().slice(0, 500) : "";

    target.isSuspended = input.suspend;
    target.suspendedAt = input.suspend ? new Date() : null;
    target.suspendedReason = input.suspend
      ? cleanReason || "Suspended by System Administration"
      : null;
    await target.save();

    if (input.suspend) {
      await AuthRefreshToken.updateMany(
        { userId: target._id, isRevoked: false },
        { $set: { isRevoked: true, revokedAt: new Date() } }
      );
    }

    await Promise.all([
      AuditLog.create({
        institutionId: target.institutionId || "INST-001",
        actorId: new mongoose.Types.ObjectId(actor.adminId),
        actorRole: actor.role,
        action: input.suspend ? "ADMIN_SUSPENDED" : "ADMIN_RESTORED",
        resource: "User",
        resourceId: String(target._id),
        details: { targetEmail: target.email, reason: target.suspendedReason },
        timestamp: new Date(),
      }),
      writeSystemLog({
        level: input.suspend ? "warn" : "info",
        category: "admin",
        action: input.suspend ? "ADMIN_SUSPENDED" : "ADMIN_RESTORED",
        message: `Admin ${actor.adminEmail} ${input.suspend ? "suspended" : "restored"} administrator ${target.email}.`,
        actorId: actor.adminId,
        actorRole: actor.role,
        actorEmail: actor.adminEmail,
        institutionId: target.institutionId || "INST-001",
      }),
    ]);

    revalidatePath("/admin");
    revalidatePath("/admin/admins");
    return { success: true };
  } catch (error) {
    console.error("Failed to toggle admin suspension:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Unable to update administrator status.",
    };
  }
}
