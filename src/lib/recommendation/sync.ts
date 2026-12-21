import { connectDB } from "@/lib/db";
import { User, MentorProfile, MentorCapacity } from "@/lib/models";
import { syncMentorsWithMlService } from "./embedding";
import type { MentorCandidate } from "./types";

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
}

function toSkillNames(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((s) => (typeof s === "string" ? s : (s as { name?: unknown })?.name))
    .filter((s): s is string => typeof s === "string" && s.trim().length > 0);
}

/**
 * Best-effort synchronization of a single mentor's sanitized profile & capacity
 * from MongoDB to the FastAPI + SQLite BGE embedding store.
 *
 * Triggered on registration, profile edits, verification decisions, and capacity changes
 * so search queries never recompute mentor embeddings.
 */
export async function syncMentorProfileToMlService(mentorUserId: string): Promise<void> {
  if (typeof mentorUserId !== "string" || !mentorUserId.trim()) return;

  try {
    await connectDB();
    const [userDoc, standalone, capacity] = await Promise.all([
      User.findById(mentorUserId)
        .select("_id name role institutionId isVerified verificationStatus isDeleted mentorProfile")
        .lean(),
      MentorProfile.findOne({ userId: mentorUserId }).lean(),
      MentorCapacity.findOne({ mentorId: mentorUserId }).lean(),
    ]);

    if (!userDoc || (userDoc.role !== "alumni" && userDoc.role !== "alumni_mentor")) {
      return;
    }

    const standaloneObj = (standalone || {}) as Record<string, unknown>;
    const embedded = (userDoc.mentorProfile || {}) as Record<string, unknown>;

    const standaloneSkills = toSkillNames(standaloneObj.skills);
    const extractedSkills = standaloneSkills.length > 0 ? standaloneSkills : toSkillNames(embedded.skills);
    const standaloneTags = toStringArray(standaloneObj.expertiseTags);
    const expertiseTags = standaloneTags.length > 0 ? standaloneTags : toStringArray(embedded.expertiseTags);
    const mergedSkills = Array.from(new Set([...extractedSkills, ...expertiseTags]));
    const standaloneTeach = toStringArray(standaloneObj.skillsCanTeach);
    const embeddedTeach = toStringArray(embedded.skillsCanTeach);
    const standaloneTopics = toStringArray(standaloneObj.topicsCanMentor);
    const embeddedTopics = toStringArray(embedded.topicsCanMentor);
    const topicsCanMentor =
      standaloneTopics.length > 0
        ? standaloneTopics
        : embeddedTopics.length > 0
        ? embeddedTopics
        : expertiseTags;

    const candidate: MentorCandidate = {
      mentorId: String(userDoc._id),
      name: (userDoc.name as string) || "Alumni Mentor",
      institutionId:
        !userDoc.institutionId || userDoc.institutionId === "Lovely Professional University"
          ? "INST-001"
          : (userDoc.institutionId as string),
      isVerified: Boolean(userDoc.isVerified) && userDoc.verificationStatus === "verified",
      verificationStatus: userDoc.verificationStatus || "pending",
      isDeleted: Boolean(userDoc.isDeleted),
      department: (standaloneObj.department as string) || (embedded.department as string) || "",
      graduationYear:
        (standaloneObj.graduationYear as number) || (embedded.graduationYear as number),
      company: (standaloneObj.company as string) || (embedded.company as string) || "",
      jobTitle: (standaloneObj.jobTitle as string) || (embedded.jobTitle as string) || "",
      industry: (standaloneObj.industry as string) || (embedded.industry as string) || "",
      yearsOfExperience:
        (standaloneObj.yearsOfExperience as number) ||
        (embedded.yearsOfExperience as number) ||
        0,
      skills: mergedSkills,
      skillsCanTeach:
        standaloneTeach.length > 0
          ? standaloneTeach
          : embeddedTeach.length > 0
          ? embeddedTeach
          : mergedSkills,
      topicsCanMentor,
      interests: topicsCanMentor,
      bio: (standaloneObj.bio as string) || (embedded.bio as string) || "",
      headline: (standaloneObj.headline as string) || (embedded.headline as string) || "",
      preferredMentoringStyle:
        (standaloneObj.preferredMentoringStyle as string) ||
        (embedded.preferredMentoringStyle as string) ||
        "any",
      meetingPreference:
        (standaloneObj.meetingPreference as MentorCandidate["meetingPreference"]) ||
        (embedded.meetingPreference as MentorCandidate["meetingPreference"]) ||
        "remote",
      maxMentees: (capacity?.maxMentees as number) ?? 5,
      activeMentees: (capacity?.activeMentees as number) ?? 0,
      pendingReservations: (capacity?.pendingReservations as number) ?? 0,
      acceptingRequests: capacity?.acceptingRequests ?? true,
      status: capacity?.status ?? "available",
      availability:
        (standaloneObj.availability as MentorCandidate["availability"]) ||
        (embedded.availability as MentorCandidate["availability"]) ||
        "open",
      availabilitySchedule:
        (standaloneObj.availabilitySchedule as MentorCandidate["availabilitySchedule"]) ||
        (embedded.availabilitySchedule as MentorCandidate["availabilitySchedule"]) ||
        [],
      reliabilityStats:
        (standaloneObj.reliabilityStats as MentorCandidate["reliabilityStats"]) ||
        (embedded.reliabilityStats as MentorCandidate["reliabilityStats"]) ||
        undefined,
      averageRating:
        (standaloneObj.averageRating as number | undefined) ??
        (embedded.averageRating as number | undefined),
      reviewCount:
        (standaloneObj.reviewCount as number | undefined) ??
        (embedded.reviewCount as number | undefined),
      expertiseTags,
    };

    await syncMentorsWithMlService([candidate]);
  } catch (err) {
    console.warn(
      `[Recommendation Sync] Best-effort sync skipped for mentor ${mentorUserId}:`,
      err instanceof Error ? err.message : String(err)
    );
  }
}
