import { cookies } from "next/headers";
import mongoose from "mongoose";
import { connectDB, isDatabaseUnavailableError } from "@/lib/db";
import { User } from "@/lib/models/User";
import { verifyAccess } from "@/lib/app-tokens";
import { isOfficerRole } from "@/lib/token-verify";

export type OfficerActionErrorCode = "UNAUTHORIZED" | "FORBIDDEN" | "DB_UNAVAILABLE" | "INTERNAL";

export function classifyOfficerError(error: unknown): OfficerActionErrorCode {
  if (isDatabaseUnavailableError(error)) {
    return "DB_UNAVAILABLE";
  }
  const msg = error instanceof Error ? error.message : String(error);
  if (msg.startsWith("Unauthorized:") || msg.includes("User record not found")) {
    return "UNAUTHORIZED";
  }
  if (msg.startsWith("Forbidden:")) {
    return "FORBIDDEN";
  }
  return "INTERNAL";
}

export function getTenantInstitutionIds(institutionId: string): string[] {
  return institutionId === "INST-001"
    ? ["INST-001", "Lovely Professional University"]
    : [institutionId];
}

export function getTenantUserFilter(institutionId: string) {
  const tenantIds = getTenantInstitutionIds(institutionId);
  if (institutionId === "INST-001") {
    return {
      $or: [
        { institutionId: { $in: tenantIds } },
        { institutionId: { $exists: false } },
        { institutionId: null },
        { institutionId: "" },
      ],
    };
  }
  return { institutionId: { $in: tenantIds } };
}

// Same scoping for non-User collections (verification requests, broadcasts, grievances).
export function getTenantInstitutionFilter(institutionId: string) {
  return getTenantUserFilter(institutionId);
}

export async function getOfficerContext(options?: {
  allowPendingPasswordChange?: boolean;
}) {
  const cookieStore = await cookies();
  const token = cookieStore.get("access_token")?.value;
  if (!token) {
    throw new Error("Unauthorized: No session token found.");
  }

  const payload = await verifyAccess(token);
  if (!payload || !payload.sub || !mongoose.Types.ObjectId.isValid(payload.sub)) {
    throw new Error("Unauthorized: Invalid session.");
  }

  await connectDB();
  const user = await User.findById(payload.sub)
    .select("name role institutionId isDeleted isSuspended mustChangePassword")
    .lean();
  if (!user || user.isDeleted === true) {
    throw new Error("User record not found.");
  }

  if (user.isSuspended === true) {
    throw new Error("Forbidden: This officer account has been suspended by System Administration.");
  }

  if (!isOfficerRole(user.role)) {
    throw new Error("Forbidden: Access restricted to Alumni Relations Officers.");
  }

  if (user.mustChangePassword === true && !options?.allowPendingPasswordChange) {
    throw new Error("Forbidden: Password rotation is required on first sign-in.");
  }

  return {
    officerId: String(user._id),
    officerName: user.name || "Alumni Relations Officer",
    role: user.role,
    institutionId: user.institutionId || "INST-001",
    mustChangePassword: Boolean(user.mustChangePassword),
  };
}
