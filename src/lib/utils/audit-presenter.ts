export type AuditTone = "emerald" | "rose" | "amber" | "blue" | "stone";

export interface RawOfficerAuditLog {
  action: string;
  resource: string;
  resourceId?: string;
  details?: Record<string, unknown> | null;
}

export interface PresentedOfficerAuditLog {
  badgeLabel: string;
  tone: AuditTone;
  headline: string;
  resourceLabel: string;
  quoteLabel?: string;
  quoteText?: string;
  metaTags: string[];
}

function toTitleCase(raw: string): string {
  return raw
    .replace(/[_-]+/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .trim()
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function formatResourceName(resource: string): string {
  const map: Record<string, string> = {
    MentorCapacity: "Mentor Capacity",
    VerificationRequest: "Verification Request",
    Mentorship: "Mentorship Pairing",
    Institution: "Institution Settings",
    User: "Account Profile",
    Broadcast: "Mentor Broadcast",
  };
  return map[resource] || toTitleCase(resource);
}

const IGNORED_META_KEYS = new Set([
  "timestamp",
  "actorId",
  "alumnusId",
  "mentorId",
  "studentId",
  "pauseSource",
]);

function readNonEmptyString(val: unknown): string | undefined {
  if (typeof val !== "string") return undefined;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Converts a raw AuditLog record into readable governance copy without
 * exposing raw JSON payloads or internal database IDs.
 */
export function presentOfficerAuditLog(
  log: RawOfficerAuditLog
): PresentedOfficerAuditLog {
  const details = (log.details || {}) as Record<string, unknown>;
  const resourceLabel = formatResourceName(log.resource || "Record");

  const mentorName = readNonEmptyString(details.mentorName) || "Alumni Mentor";
  const studentName = readNonEmptyString(details.studentName) || "Student Mentee";
  const alumnusName =
    readNonEmptyString(details.alumnusName) ||
    readNonEmptyString(details.name) ||
    "Alumnus";

  switch (log.action) {
    case "MENTOR_INTAKE_PAUSED": {
      const reason = readNonEmptyString(details.reason);
      const metaTags: string[] = [];
      if (details.emailSent === true) metaTags.push("Email notice sent");
      return {
        badgeLabel: "Intake Stopped",
        tone: "rose",
        headline: `Stopped mentorship intake for ${mentorName}`,
        resourceLabel,
        ...(reason ? { quoteLabel: "Reason Given", quoteText: reason } : {}),
        metaTags,
      };
    }

    case "MENTOR_INTAKE_RESUMED": {
      const metaTags: string[] = [];
      if (details.emailSent === true) metaTags.push("Email notice sent");
      return {
        badgeLabel: "Intake Reopened",
        tone: "emerald",
        headline: `Reopened mentorship intake for ${mentorName}`,
        resourceLabel,
        metaTags,
      };
    }

    case "ALUMNI_VERIFIED":
      return {
        badgeLabel: "Alumni Verified",
        tone: "emerald",
        headline: `Approved alumni verification for ${alumnusName}`,
        resourceLabel,
        metaTags: ["Mentor access unlocked"],
      };

    case "ALUMNI_REJECTED": {
      const rejectionReason = readNonEmptyString(details.rejectionReason);
      return {
        badgeLabel: "Verification Rejected",
        tone: "rose",
        headline: `Declined alumni verification for ${alumnusName}`,
        resourceLabel,
        ...(rejectionReason
          ? { quoteLabel: "Rejection Reason", quoteText: rejectionReason }
          : {}),
        metaTags: [],
      };
    }

    case "ENGAGEMENT_NUDGE_TRIGGERED": {
      const metaTags: string[] = [];
      if (details.emailNotified === true) {
        metaTags.push("Email & in-app alerts sent");
      } else {
        metaTags.push("In-app alert sent");
      }
      return {
        badgeLabel: "Engagement Nudge",
        tone: "amber",
        headline: `Sent check-in nudge to ${studentName} (Mentee) & ${mentorName} (Mentor)`,
        resourceLabel,
        metaTags,
      };
    }

    case "OFFICER_PROFILE_UPDATED": {
      const name = readNonEmptyString(details.name);
      const designation = readNonEmptyString(details.designation);
      const metaTags: string[] = [];
      if (designation) metaTags.push(`Role: ${designation}`);
      return {
        badgeLabel: "Profile Updated",
        tone: "blue",
        headline: name
          ? `Updated profile details for ${name}`
          : "Updated officer profile details",
        resourceLabel,
        metaTags,
      };
    }

    case "OFFICER_NAME_UPDATED": {
      const name = readNonEmptyString(details.name);
      return {
        badgeLabel: "Name Updated",
        tone: "blue",
        headline: name ? `Updated officer name to ${name}` : "Updated officer name",
        resourceLabel,
        metaTags: [],
      };
    }

    case "OFFICER_PASSWORD_UPDATED":
      return {
        badgeLabel: "Password Changed",
        tone: "stone",
        headline: "Changed account security password",
        resourceLabel,
        metaTags: [],
      };

    case "OFFICER_AVATAR_UPDATED":
      return {
        badgeLabel: "Photo Updated",
        tone: "stone",
        headline: "Updated profile picture",
        resourceLabel,
        metaTags: [],
      };

    case "OFFICER_BANNER_UPDATED":
      return {
        badgeLabel: "Banner Updated",
        tone: "stone",
        headline: "Updated profile cover banner",
        resourceLabel,
        metaTags: [],
      };

    case "INSTITUTION_DETAILS_UPDATED": {
      const instName = readNonEmptyString(details.name);
      const location = readNonEmptyString(details.officeLocation);
      const hours = readNonEmptyString(details.officeHours);
      const metaTags: string[] = [];
      if (location) metaTags.push(`Location: ${location}`);
      if (hours) metaTags.push(`Hours: ${hours}`);
      return {
        badgeLabel: "Institution Updated",
        tone: "blue",
        headline: instName
          ? `Updated institution configuration for ${instName}`
          : "Updated institution configuration",
        resourceLabel,
        metaTags,
      };
    }

    case "MENTORSHIP_TERMINATED": {
      const reason = readNonEmptyString(details.reason);
      return {
        badgeLabel: "Mentorship Ended",
        tone: "rose",
        headline: `Ended mentorship pairing between ${studentName} & ${mentorName}`,
        resourceLabel,
        ...(reason ? { quoteLabel: "Stated Reason", quoteText: reason } : {}),
        metaTags: [],
      };
    }

    case "ACCOUNT_TERMINATION_INITIATED": {
      const targetName =
        readNonEmptyString(details.targetName) || "Account Holder";
      const roleLabel =
        details.targetRole === "mentor" ? "Mentor" : "Mentee";
      const reason = readNonEmptyString(details.reason);
      const metaTags: string[] = ["7-day notice period"];
      if (details.emailSent === true) metaTags.push("Email notice sent");
      return {
        badgeLabel: "Termination Notice",
        tone: "rose",
        headline: `Scheduled ${roleLabel} account termination for ${targetName}`,
        resourceLabel,
        ...(reason ? { quoteLabel: "Notice Reason", quoteText: reason } : {}),
        metaTags,
      };
    }

    case "ACCOUNT_TERMINATION_REVOKED": {
      const targetName =
        readNonEmptyString(details.targetName) || "Account Holder";
      const roleLabel =
        details.targetRole === "mentor" ? "Mentor" : "Mentee";
      const metaTags: string[] = [];
      if (details.emailSent === true) metaTags.push("Restoration email sent");
      return {
        badgeLabel: "Termination Revoked",
        tone: "emerald",
        headline: `Revoked account termination for ${targetName} (${roleLabel})`,
        resourceLabel,
        metaTags,
      };
    }

    case "TERMINATION_APPEAL_SUBMITTED": {
      const targetName =
        readNonEmptyString(details.targetName) || "Account Holder";
      const appeal = readNonEmptyString(details.appeal);
      return {
        badgeLabel: "Termination Appeal",
        tone: "amber",
        headline: `${targetName} submitted a one-time appeal against account termination`,
        resourceLabel,
        ...(appeal ? { quoteLabel: "Appeal Statement", quoteText: appeal } : {}),
        metaTags: [],
      };
    }

    case "ACCOUNT_PURGED_AFTER_NOTICE": {
      const roleLabel =
        details.roleType === "mentor" ? "Mentor" : "Mentee";
      return {
        badgeLabel: "Account Deleted",
        tone: "stone",
        headline: `Permanently removed ${roleLabel} account data & credentials after 7-day notice`,
        resourceLabel,
        metaTags: ["Audit record anonymized"],
      };
    }

    case "OFFICER_BROADCAST_CREATED": {
      const title = readNonEmptyString(details.title) || "Announcement";
      const audienceRaw = readNonEmptyString(details.targetAudience);
      const audienceLabel =
        audienceRaw === "alumni"
          ? "Alumni Only"
          : audienceRaw === "mentees"
          ? "Mentees Only"
          : "Alumni & Mentees";
      return {
        badgeLabel: "Officer Broadcast",
        tone: "blue",
        headline: `Published in-app announcement "${title}"`,
        resourceLabel: "Institutional Broadcast",
        metaTags: [`Audience: ${audienceLabel}`],
      };
    }

    case "OFFICER_BROADCAST_DELETED": {
      const title = readNonEmptyString(details.title) || "Announcement";
      return {
        badgeLabel: "Broadcast Removed",
        tone: "stone",
        headline: `Removed institutional announcement "${title}"`,
        resourceLabel: "Institutional Broadcast",
        metaTags: [],
      };
    }

    case "FORMAL_GRIEVANCE_SUBMITTED": {
      const reporterName = readNonEmptyString(details.reporterName) || "Member";
      const subject = readNonEmptyString(details.subject) || "Formal Grievance";
      return {
        badgeLabel: "Grievance Filed",
        tone: "amber",
        headline: `${reporterName} opened formal grievance "${subject}"`,
        resourceLabel: "Formal Grievance",
        metaTags: [],
      };
    }

    case "OFFICER_GRIEVANCE_REPLIED": {
      const reporterName = readNonEmptyString(details.reporterName) || "Member";
      const subject = readNonEmptyString(details.subject) || "Grievance";
      return {
        badgeLabel: "Grievance Reply",
        tone: "blue",
        headline: `Replied to ${reporterName} on "${subject}"`,
        resourceLabel: "Formal Grievance",
        metaTags: ["Status: Under Review"],
      };
    }

    case "OFFICER_GRIEVANCE_RESOLVED": {
      const reporterName = readNonEmptyString(details.reporterName) || "Member";
      const subject = readNonEmptyString(details.subject) || "Grievance";
      const resolutionNote = readNonEmptyString(details.resolutionNote);
      return {
        badgeLabel: "Grievance Resolved",
        tone: "emerald",
        headline: `Marked ${reporterName}'s grievance "${subject}" as resolved`,
        resourceLabel: "Formal Grievance",
        ...(resolutionNote
          ? { quoteLabel: "Resolution Note", quoteText: resolutionNote }
          : {}),
        metaTags: [],
      };
    }

    default: {
      const label = toTitleCase(log.action);
      const metaTags = Object.entries(details)
        .filter(([key, value]) => !IGNORED_META_KEYS.has(key) && value !== null && value !== undefined && typeof value !== "object")
        .slice(0, 4)
        .map(([key, value]) => `${toTitleCase(key)}: ${String(value)}`);
      return {
        badgeLabel: label,
        tone: "stone",
        headline: `${label} recorded under ${resourceLabel}`,
        resourceLabel,
        metaTags,
      };
    }
  }
}
