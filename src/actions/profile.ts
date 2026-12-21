"use server";

import { revalidatePath } from "next/cache";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { User, StudentProfile, MentorProfile } from "@/lib/models/User";
import { MentorCapacity, Mentorship, MentorshipRequest } from "@/lib/models/Mentorship";
import { MAX_MENTEES_PER_MENTOR } from "@/lib/config";
import { isMentorRole, isOfficerRole, isStudentRole } from "@/lib/token-verify";
import { purgeCloudinaryAsset, extractCloudinaryPublicId, cloudinary } from "@/lib/cloudinary";
import { invalidateMentorDirectoryCache, verifySessionUser } from "@/lib/dal";
import { syncMentorProfileToMlService } from "@/lib/recommendation/sync";
import {
  mapMentorProfileViewData,
  mapStudentProfileViewData,
  type MentorPublicProfileViewData,
  type StudentCareerProfileViewData,
} from "@/lib/utils/profile-view";
import { getMentorImpactStats } from "@/lib/utils/mentor-stats";

export type { MentorPublicProfileViewData, StudentCareerProfileViewData };

async function getAuthenticatedCaller(): Promise<{
  userId: string;
  role: string;
  institutionId: string;
  isVerified: boolean;
  verificationStatus: string;
} | null> {
  const session = await verifySessionUser();
  if (!session) return null;
  return {
    userId: session.userId,
    role: session.role,
    institutionId: session.institutionId,
    isVerified: session.isVerified,
    verificationStatus: session.verificationStatus,
  };
}

async function getAuthenticatedUserId(): Promise<string | null> {
  const caller = await getAuthenticatedCaller();
  return caller?.userId ?? null;
}

async function getAuthenticatedStudentId(): Promise<string | null> {
  const caller = await getAuthenticatedCaller();
  if (!caller || !isStudentRole(caller.role)) return null;
  return caller.userId;
}

async function getAuthenticatedMentorId(): Promise<string | null> {
  const caller = await getAuthenticatedCaller();
  if (
    !caller ||
    !isMentorRole(caller.role) ||
    caller.isVerified !== true ||
    caller.verificationStatus !== "verified"
  ) {
    return null;
  }
  return caller.userId;
}

// ============================================================================
// AVATAR & BANNER MUTATIONS (With Cloudinary Purge Optimization)
// ============================================================================

export async function updateAvatarUrl(url: string, newPublicId?: string) {
  try {
    await connectDB();
    const caller = await getAuthenticatedCaller();
    if (!caller) return { success: false, error: "Authentication required" };
    const userId = caller.userId;

    const existingUser = await User.findById(userId)
      .select("role institutionId studentProfile mentorProfile")
      .lean();
    if (!existingUser) return { success: false, error: "User record not found" };
    const oldPublicId =
      existingUser?.studentProfile?.avatarPublicId ||
      existingUser?.mentorProfile?.avatarPublicId;

    const derivedPublicId = newPublicId || extractCloudinaryPublicId(url);

    if (oldPublicId && oldPublicId !== derivedPublicId) {
      try {
        await purgeCloudinaryAsset(oldPublicId);
      } catch (purgeErr) {
        console.warn("[Cloudinary] Could not purge old avatar:", purgeErr);
      }
    }

    const mentorRole = isMentorRole(existingUser.role || caller.role);
    const setPayload: Record<string, unknown> = mentorRole
      ? { "mentorProfile.avatarUrl": url }
      : { "studentProfile.avatarUrl": url };
    if (derivedPublicId) {
      if (mentorRole) setPayload["mentorProfile.avatarPublicId"] = derivedPublicId;
      else setPayload["studentProfile.avatarPublicId"] = derivedPublicId;
    }

    const standalonePayload: Record<string, unknown> = { avatarUrl: url };
    if (derivedPublicId) standalonePayload.avatarPublicId = derivedPublicId;

    await Promise.all([
      User.findByIdAndUpdate(userId, { $set: setPayload }),
      mentorRole
        ? MentorProfile.findOneAndUpdate({ userId }, { $set: standalonePayload }, { upsert: true })
        : StudentProfile.findOneAndUpdate({ userId }, { $set: standalonePayload }, { upsert: true }),
    ]);

    if (mentorRole) {
      await invalidateMentorDirectoryCache(existingUser.institutionId || caller.institutionId);
      revalidatePath("/student/mentors");
    }

    revalidatePath("/student/profile");
    revalidatePath("/mentor/profile");
    revalidatePath("/student/dashboard");
    revalidatePath("/mentor/dashboard");
    return { success: true, url, publicId: derivedPublicId };
  } catch (err) {
    console.error("updateAvatarUrl error:", err);
    return { success: false, error: "Failed to update avatar URL." };
  }
}

export async function updateBannerUrl(url: string, newPublicId?: string) {
  try {
    await connectDB();
    const caller = await getAuthenticatedCaller();
    if (!caller) return { success: false, error: "Authentication required" };
    const userId = caller.userId;

    const existingUser = await User.findById(userId).select("role studentProfile mentorProfile").lean();
    if (!existingUser) return { success: false, error: "User record not found" };
    const oldPublicId =
      existingUser?.studentProfile?.bannerPublicId ||
      existingUser?.mentorProfile?.bannerPublicId;

    const derivedPublicId = newPublicId || extractCloudinaryPublicId(url);

    if (oldPublicId && oldPublicId !== derivedPublicId) {
      try {
        await purgeCloudinaryAsset(oldPublicId);
      } catch (purgeErr) {
        console.warn("[Cloudinary] Could not purge old banner:", purgeErr);
      }
    }

    const mentorRole = isMentorRole(existingUser.role || caller.role);
    const setPayload: Record<string, unknown> = mentorRole
      ? { "mentorProfile.bannerUrl": url }
      : { "studentProfile.bannerUrl": url };
    if (derivedPublicId) {
      if (mentorRole) setPayload["mentorProfile.bannerPublicId"] = derivedPublicId;
      else setPayload["studentProfile.bannerPublicId"] = derivedPublicId;
    }

    const standalonePayload: Record<string, unknown> = { bannerUrl: url };
    if (derivedPublicId) standalonePayload.bannerPublicId = derivedPublicId;

    await Promise.all([
      User.findByIdAndUpdate(userId, { $set: setPayload }),
      mentorRole
        ? MentorProfile.findOneAndUpdate({ userId }, { $set: standalonePayload }, { upsert: true })
        : StudentProfile.findOneAndUpdate({ userId }, { $set: standalonePayload }, { upsert: true }),
    ]);

    revalidatePath("/student/profile");
    revalidatePath("/mentor/profile");
    return { success: true, url, publicId: derivedPublicId };
  } catch (err) {
    console.error("updateBannerUrl error:", err);
    return { success: false, error: "Failed to update banner URL." };
  }
}

// ============================================================================
// STUDENT PROFILE MUTATIONS
// ============================================================================

export async function updateStudentBio(bio: string) {
  try {
    await connectDB();
    const userId = await getAuthenticatedStudentId();
    if (!userId) return { success: false, error: "Student authentication required" };
    const cleanBio = typeof bio === "string" ? bio.trim() : "";

    await Promise.all([
      User.findByIdAndUpdate(userId, { $set: { "studentProfile.bio": cleanBio } }),
      StudentProfile.findOneAndUpdate({ userId }, { $set: { bio: cleanBio } }, { upsert: true }),
    ]);

    revalidatePath("/student/profile");
    return { success: true };
  } catch (err) {
    console.error("updateStudentBio error:", err);
    return { success: false, error: "Failed to update bio." };
  }
}

export async function updateStudentEducation(data: {
  major?: string;
  graduationYear?: number;
  cgpa?: number;
}) {
  try {
    await connectDB();
    const userId = await getAuthenticatedStudentId();
    if (!userId) return { success: false, error: "Student authentication required" };

    const updateFields: Record<string, unknown> = {};
    const standaloneFields: Record<string, unknown> = {};
    if (data.major !== undefined) {
      const cleanMajor = String(data.major).trim();
      updateFields["studentProfile.major"] = cleanMajor;
      standaloneFields.major = cleanMajor;
    }
    if (data.graduationYear !== undefined) {
      const yearNum = Number(data.graduationYear);
      if (!Number.isFinite(yearNum)) return { success: false, error: "Invalid graduation year." };
      updateFields["studentProfile.graduationYear"] = yearNum;
      standaloneFields.graduationYear = yearNum;
    }
    if (data.cgpa !== undefined) {
      const cgpaNum = Number(data.cgpa);
      if (!Number.isFinite(cgpaNum)) return { success: false, error: "Invalid CGPA value." };
      updateFields["studentProfile.cgpa"] = cgpaNum;
      standaloneFields.cgpa = cgpaNum;
    }

    await Promise.all([
      User.findByIdAndUpdate(userId, { $set: updateFields }),
      StudentProfile.findOneAndUpdate({ userId }, { $set: standaloneFields }, { upsert: true }),
    ]);

    revalidatePath("/student/profile");
    return { success: true };
  } catch (err) {
    console.error("updateStudentEducation error:", err);
    return { success: false, error: "Failed to update education details." };
  }
}

export async function addStudentSkill(skill: string) {
  try {
    await connectDB();
    const userId = await getAuthenticatedStudentId();
    if (!userId) return { success: false, error: "Student authentication required" };

    const cleanSkill = typeof skill === "string" ? skill.trim() : "";
    if (!cleanSkill) return { success: false, error: "Skill name is required" };

    await Promise.all([
      User.findByIdAndUpdate(userId, { $addToSet: { "studentProfile.skills": cleanSkill } }),
      StudentProfile.findOneAndUpdate(
        { userId },
        { $addToSet: { skills: cleanSkill } },
        { upsert: true }
      ),
    ]);

    revalidatePath("/student/profile");
    return { success: true };
  } catch (err) {
    console.error("addStudentSkill error:", err);
    return { success: false, error: "Failed to add skill." };
  }
}

export async function removeStudentSkill(skill: string) {
  try {
    await connectDB();
    const userId = await getAuthenticatedStudentId();
    if (!userId) return { success: false, error: "Student authentication required" };

    await Promise.all([
      User.findByIdAndUpdate(userId, { $pull: { "studentProfile.skills": skill } }),
      StudentProfile.findOneAndUpdate({ userId }, { $pull: { skills: skill } }),
    ]);

    revalidatePath("/student/profile");
    return { success: true };
  } catch (err) {
    console.error("removeStudentSkill error:", err);
    return { success: false, error: "Failed to remove skill." };
  }
}

export async function addStudentProject(project: {
  title: string;
  description?: string;
  liveLink?: string;
  githubLink?: string;
  techStack?: string[];
}) {
  try {
    await connectDB();
    const userId = await getAuthenticatedStudentId();
    if (!userId) return { success: false, error: "Student authentication required" };

    if (!project.title?.trim()) return { success: false, error: "Project title is required" };

    const newProject = {
      title: project.title.trim(),
      description: project.description?.trim(),
      liveLink: project.liveLink?.trim(),
      githubLink: project.githubLink?.trim(),
      techStack: project.techStack || [],
    };

    await Promise.all([
      User.findByIdAndUpdate(userId, { $push: { "studentProfile.projects": newProject } }),
      StudentProfile.findOneAndUpdate(
        { userId },
        { $push: { projects: newProject } },
        { upsert: true }
      ),
    ]);

    revalidatePath("/student/profile");
    return { success: true };
  } catch (err) {
    console.error("addStudentProject error:", err);
    return { success: false, error: "Failed to add project." };
  }
}

export async function deleteStudentProject(title: string) {
  try {
    await connectDB();
    const userId = await getAuthenticatedStudentId();
    if (!userId) return { success: false, error: "Student authentication required" };

    await Promise.all([
      User.findByIdAndUpdate(userId, {
        $pull: { "studentProfile.projects": { title } },
      }),
      StudentProfile.findOneAndUpdate(
        { userId },
        { $pull: { projects: { title } } }
      ),
    ]);

    revalidatePath("/student/profile");
    return { success: true };
  } catch (err) {
    console.error("deleteStudentProject error:", err);
    return { success: false, error: "Failed to delete project." };
  }
}

export async function addStudentExperience(exp: {
  role: string;
  company: string;
  startDate?: string;
  endDate?: string;
  current?: boolean;
  description?: string;
}) {
  try {
    await connectDB();
    const userId = await getAuthenticatedStudentId();
    if (!userId) return { success: false, error: "Student authentication required" };

    if (!exp.role?.trim() || !exp.company?.trim()) {
      return { success: false, error: "Role and company are required" };
    }

    const parsedStart = exp.startDate ? new Date(exp.startDate) : undefined;
    const parsedEnd = exp.endDate ? new Date(exp.endDate) : undefined;

    const newExp = {
      role: exp.role.trim(),
      company: exp.company.trim(),
      startDate: parsedStart && !Number.isNaN(parsedStart.getTime()) ? parsedStart : undefined,
      endDate: parsedEnd && !Number.isNaN(parsedEnd.getTime()) ? parsedEnd : undefined,
      current: Boolean(exp.current),
      description: exp.description?.trim(),
    };

    await Promise.all([
      User.findByIdAndUpdate(userId, { $push: { "studentProfile.experience": newExp } }),
      StudentProfile.findOneAndUpdate(
        { userId },
        { $push: { experience: newExp } },
        { upsert: true }
      ),
    ]);

    revalidatePath("/student/profile");
    return { success: true };
  } catch (err) {
    console.error("addStudentExperience error:", err);
    return { success: false, error: "Failed to add experience." };
  }
}

export async function deleteStudentExperience(company: string, role: string) {
  try {
    await connectDB();
    const userId = await getAuthenticatedStudentId();
    if (!userId) return { success: false, error: "Student authentication required" };

    await Promise.all([
      User.findByIdAndUpdate(userId, {
        $pull: { "studentProfile.experience": { company, role } },
      }),
      StudentProfile.findOneAndUpdate(
        { userId },
        { $pull: { experience: { company, role } } }
      ),
    ]);

    revalidatePath("/student/profile");
    return { success: true };
  } catch (err) {
    console.error("deleteStudentExperience error:", err);
    return { success: false, error: "Failed to delete experience." };
  }
}

// ============================================================================
// MENTOR PROFILE MUTATIONS
// ============================================================================

export async function updateMentorProfile(data: {
  headline?: string;
  bio?: string;
  availability?: "open" | "waitlist" | "stopped";
  maxMentees?: number;
}) {
  try {
    await connectDB();
    const caller = await getAuthenticatedCaller();
    if (!caller) return { success: false, error: "Authentication required" };
    const userId = caller.userId;

    const [userRecord, existingCapacity] = await Promise.all([
      User.findById(userId).select("role institutionId isVerified verificationStatus").lean(),
      MentorCapacity.findOne({ mentorId: userId }),
    ]);
    if (!userRecord || !isMentorRole(userRecord.role)) {
      return { success: false, error: "Forbidden: Only mentor accounts can update mentor profiles." };
    }
    if (userRecord.isVerified !== true || userRecord.verificationStatus !== "verified") {
      return {
        success: false,
        error: "Forbidden: Only verified alumni mentors can update mentor profiles or availability.",
      };
    }

    const isOfficerLocked = Boolean(
      existingCapacity?.pauseSource === "officer" &&
        (existingCapacity.acceptingRequests === false || existingCapacity.status === "paused")
    );

    if (isOfficerLocked && data.availability !== undefined && data.availability !== "stopped") {
      return {
        success: false,
        error:
          "Your mentorship intake was stopped by an Alumni Relations Officer. Only an officer can revoke this stop.",
      };
    }

    if (data.maxMentees !== undefined) {
      const rawMax = Number(data.maxMentees);
      if (!Number.isFinite(rawMax)) {
        return { success: false, error: "Invalid mentor capacity number." };
      }
    }

    const effectiveAvailability = isOfficerLocked ? "stopped" : data.availability;

    const updateFields: Record<string, unknown> = {};
    if (data.headline !== undefined) {
      updateFields["mentorProfile.headline"] = data.headline.trim();
    }
    if (data.bio !== undefined) {
      updateFields["mentorProfile.bio"] = data.bio.trim();
    }
    if (effectiveAvailability !== undefined) {
      updateFields["mentorProfile.availability"] = effectiveAvailability;
    }

    if (Object.keys(updateFields).length > 0) {
      await Promise.all([
        User.findByIdAndUpdate(userId, { $set: updateFields }),
        MentorProfile.findOneAndUpdate(
          { userId },
          {
            $set: {
              ...(data.headline !== undefined && { headline: data.headline.trim() }),
              ...(data.bio !== undefined && { bio: data.bio.trim() }),
              ...(effectiveAvailability !== undefined && { availability: effectiveAvailability }),
            },
          },
          { upsert: true }
        ),
      ]);
    }

    // Handle Capacity & Stopped Status updates safely with MAX_MENTEES_PER_MENTOR ceiling
    if (data.maxMentees !== undefined || effectiveAvailability !== undefined) {
      const currentMax = Math.min(existingCapacity?.maxMentees ?? MAX_MENTEES_PER_MENTOR, MAX_MENTEES_PER_MENTOR);
      const currentActive = existingCapacity?.activeMentees ?? 0;
      const newMax =
        data.maxMentees !== undefined
          ? Math.min(MAX_MENTEES_PER_MENTOR, Math.max(1, Math.floor(Number(data.maxMentees))))
          : currentMax;

      let isStopped = false;
      if (isOfficerLocked) {
        isStopped = true;
      } else if (effectiveAvailability === "stopped" || effectiveAvailability === "waitlist") {
        isStopped = true;
      } else if (effectiveAvailability === "open") {
        isStopped = false;
      } else {
        isStopped = existingCapacity?.acceptingRequests === false || existingCapacity?.status === "paused";
      }

      const calculatedStatus = isStopped ? "paused" : currentActive >= newMax ? "at_capacity" : "available";

      const capacitySetPayload: Record<string, unknown> = {
        maxMentees: newMax,
        acceptingRequests: !isStopped,
        status: calculatedStatus,
      };
      const capacityUnsetPayload: Record<string, 1> = {};

      if (!isOfficerLocked) {
        if (effectiveAvailability === "stopped" || effectiveAvailability === "waitlist") {
          capacitySetPayload.pauseSource = "mentor";
          capacitySetPayload.pausedAt = new Date();
          capacityUnsetPayload.pauseReason = 1;
          capacityUnsetPayload.pausedBy = 1;
          capacityUnsetPayload.pausedByName = 1;
        } else if (effectiveAvailability === "open") {
          capacityUnsetPayload.pauseSource = 1;
          capacityUnsetPayload.pauseReason = 1;
          capacityUnsetPayload.pausedAt = 1;
          capacityUnsetPayload.pausedBy = 1;
          capacityUnsetPayload.pausedByName = 1;
        }
      }

      await MentorCapacity.findOneAndUpdate(
        { mentorId: userId },
        {
          $set: capacitySetPayload,
          ...(Object.keys(capacityUnsetPayload).length > 0 ? { $unset: capacityUnsetPayload } : {}),
        },
        { upsert: true, new: true }
      );

      // Invalidate discovery directory cache (non-fatal post-write)
      await invalidateMentorDirectoryCache(userRecord.institutionId).catch(() => {});
    }

    void syncMentorProfileToMlService(userId).catch(() => {});
    revalidatePath("/mentor/profile");
    revalidatePath("/mentor/dashboard");
    revalidatePath("/student/mentors");
    return { success: true };
  } catch (err) {
    console.error("updateMentorProfile error:", err);
    return { success: false, error: "Failed to update mentor profile." };
  }
}

export async function updateMentorCapacity(maxMentees: number) {
  return updateMentorProfile({ maxMentees });
}

export async function addMentorSkill(name: string) {
  try {
    await connectDB();
    const userId = await getAuthenticatedMentorId();
    if (!userId) return { success: false, error: "Mentor authentication required" };

    const cleanName = typeof name === "string" ? name.trim() : "";
    if (!cleanName) return { success: false, error: "Skill name is required" };

    const newSkill = { name: cleanName, endorsements: 0 };

    await Promise.all([
      User.findByIdAndUpdate(userId, { $push: { "mentorProfile.skills": newSkill } }),
      MentorProfile.findOneAndUpdate(
        { userId },
        { $push: { skills: newSkill } },
        { upsert: true }
      ),
    ]);

    void syncMentorProfileToMlService(userId).catch(() => {});
    revalidatePath("/mentor/profile");
    return { success: true };
  } catch (err) {
    console.error("addMentorSkill error:", err);
    return { success: false, error: "Failed to add mentor skill." };
  }
}

export async function removeMentorSkill(name: string) {
  try {
    await connectDB();
    const userId = await getAuthenticatedMentorId();
    if (!userId) return { success: false, error: "Mentor authentication required" };

    await Promise.all([
      User.findByIdAndUpdate(userId, {
        $pull: { "mentorProfile.skills": { name } },
      }),
      MentorProfile.findOneAndUpdate(
        { userId },
        { $pull: { skills: { name } } }
      ),
    ]);

    void syncMentorProfileToMlService(userId).catch(() => {});
    revalidatePath("/mentor/profile");
    return { success: true };
  } catch (err) {
    console.error("removeMentorSkill error:", err);
    return { success: false, error: "Failed to remove mentor skill." };
  }
}

export async function addMentorshipArea(area: {
  title: string;
  description?: string;
  icon?: string;
}) {
  try {
    await connectDB();
    const userId = await getAuthenticatedMentorId();
    if (!userId) return { success: false, error: "Mentor authentication required" };

    if (!area.title?.trim()) return { success: false, error: "Title is required" };

    const newArea = {
      title: area.title.trim(),
      description: area.description?.trim(),
      icon: area.icon?.trim() || "compass",
    };

    await Promise.all([
      User.findByIdAndUpdate(userId, { $push: { "mentorProfile.mentorshipAreas": newArea } }),
      MentorProfile.findOneAndUpdate(
        { userId },
        { $push: { mentorshipAreas: newArea } },
        { upsert: true }
      ),
    ]);

    void syncMentorProfileToMlService(userId).catch(() => {});
    revalidatePath("/mentor/profile");
    return { success: true };
  } catch (err) {
    console.error("addMentorshipArea error:", err);
    return { success: false, error: "Failed to add mentorship area." };
  }
}

export async function deleteMentorshipArea(title: string) {
  try {
    await connectDB();
    const userId = await getAuthenticatedMentorId();
    if (!userId) return { success: false, error: "Mentor authentication required" };

    await Promise.all([
      User.findByIdAndUpdate(userId, {
        $pull: { "mentorProfile.mentorshipAreas": { title } },
      }),
      MentorProfile.findOneAndUpdate(
        { userId },
        { $pull: { mentorshipAreas: { title } } }
      ),
    ]);

    void syncMentorProfileToMlService(userId).catch(() => {});
    revalidatePath("/mentor/profile");
    return { success: true };
  } catch (err) {
    console.error("deleteMentorshipArea error:", err);
    return { success: false, error: "Failed to delete mentorship area." };
  }
}

export async function addMentorExperience(exp: {
  role: string;
  company: string;
  type?: string;
  location?: string;
  startDate?: string;
  endDate?: string;
  bullets?: string[];
  skills?: string[];
}) {
  try {
    await connectDB();
    const userId = await getAuthenticatedMentorId();
    if (!userId) return { success: false, error: "Mentor authentication required" };

    if (!exp.role?.trim() || !exp.company?.trim()) {
      return { success: false, error: "Role and company are required" };
    }

    const parsedStart = exp.startDate ? new Date(exp.startDate) : new Date();
    const parsedEnd = exp.endDate ? new Date(exp.endDate) : undefined;

    const newExp = {
      role: exp.role.trim(),
      company: exp.company.trim(),
      type: exp.type?.trim() || "Full-time",
      location: exp.location?.trim(),
      startDate: !Number.isNaN(parsedStart.getTime()) ? parsedStart : new Date(),
      endDate: parsedEnd && !Number.isNaN(parsedEnd.getTime()) ? parsedEnd : undefined,
      bullets: exp.bullets || [],
      skills: exp.skills || [],
    };

    await Promise.all([
      User.findByIdAndUpdate(userId, { $push: { "mentorProfile.experience": newExp } }),
      MentorProfile.findOneAndUpdate(
        { userId },
        { $push: { experience: newExp } },
        { upsert: true }
      ),
    ]);

    void syncMentorProfileToMlService(userId).catch(() => {});
    revalidatePath("/mentor/profile");
    return { success: true };
  } catch (err) {
    console.error("addMentorExperience error:", err);
    return { success: false, error: "Failed to add mentor experience." };
  }
}

export async function deleteMentorExperience(company: string, role: string) {
  try {
    await connectDB();
    const userId = await getAuthenticatedMentorId();
    if (!userId) return { success: false, error: "Mentor authentication required" };

    await Promise.all([
      User.findByIdAndUpdate(userId, {
        $pull: { "mentorProfile.experience": { company, role } },
      }),
      MentorProfile.findOneAndUpdate(
        { userId },
        { $pull: { experience: { company, role } } }
      ),
    ]);

    void syncMentorProfileToMlService(userId).catch(() => {});
    revalidatePath("/mentor/profile");
    return { success: true };
  } catch (err) {
    console.error("deleteMentorExperience error:", err);
    return { success: false, error: "Failed to delete mentor experience." };
  }
}

export async function addMentorFeaturedWork(work: {
  title: string;
  description?: string;
  thumbnailUrl?: string;
  tags?: string[];
  link?: string;
}) {
  try {
    await connectDB();
    const userId = await getAuthenticatedMentorId();
    if (!userId) return { success: false, error: "Mentor authentication required" };

    if (!work.title?.trim()) return { success: false, error: "Title is required" };

    const newWork = {
      title: work.title.trim(),
      description: work.description?.trim(),
      thumbnailUrl: work.thumbnailUrl?.trim(),
      tags: work.tags || [],
      link: work.link?.trim(),
    };

    await Promise.all([
      User.findByIdAndUpdate(userId, { $push: { "mentorProfile.featuredWork": newWork } }),
      MentorProfile.findOneAndUpdate(
        { userId },
        { $push: { featuredWork: newWork } },
        { upsert: true }
      ),
    ]);

    revalidatePath("/mentor/profile");
    return { success: true };
  } catch (err) {
    console.error("addMentorFeaturedWork error:", err);
    return { success: false, error: "Failed to add featured work." };
  }
}

export async function deleteMentorFeaturedWork(title: string) {
  try {
    await connectDB();
    const userId = await getAuthenticatedMentorId();
    if (!userId) return { success: false, error: "Mentor authentication required" };

    await Promise.all([
      User.findByIdAndUpdate(userId, {
        $pull: { "mentorProfile.featuredWork": { title } },
      }),
      MentorProfile.findOneAndUpdate(
        { userId },
        { $pull: { featuredWork: { title } } }
      ),
    ]);

    revalidatePath("/mentor/profile");
    return { success: true };
  } catch (err) {
    console.error("deleteMentorFeaturedWork error:", err);
    return { success: false, error: "Failed to delete featured work." };
  }
}


/**
 * Retrieves the career profile of a student for mentor evaluation.
 * Invariant 2 Enforcement: Strips out private personal email, phone numbers, and addresses.
 */
export async function getStudentCareerProfile(
  studentId: string
): Promise<{
  success: boolean;
  profile?: StudentCareerProfileViewData;
  error?: string;
}> {
  try {
    await connectDB();
    const caller = await getAuthenticatedCaller();
    if (!caller) {
      return { success: false, error: "Authentication required." };
    }

    if (!studentId || !mongoose.Types.ObjectId.isValid(studentId)) {
      return { success: false, error: "Invalid student identifier." };
    }

    const callerId = caller.userId;
    if (callerId === studentId) {
      if (!isStudentRole(caller.role)) {
        return { success: false, error: "Forbidden: Invalid role for student career profile." };
      }
    } else if (isOfficerRole(caller.role)) {
      // Tenant isolation checked below after loading studentUser
    } else if (isMentorRole(caller.role) && caller.isVerified && caller.verificationStatus === "verified") {
      const [hasPairing, hasPendingReq] = await Promise.all([
        Mentorship.findOne({ mentorId: callerId, studentId, status: { $in: ["active", "completed"] } }).lean(),
        MentorshipRequest.findOne({ mentorId: callerId, studentId, status: { $in: ["pending", "accepted"] } }).lean(),
      ]);
      if (!hasPairing && !hasPendingReq) {
        return { success: false, error: "Forbidden: You are not authorized to view this student profile." };
      }
    } else {
      return { success: false, error: "Forbidden: You are not authorized to view this student profile." };
    }

    const [studentUser, standalone] = await Promise.all([
      User.findById(studentId).select("name role institutionId studentProfile").lean(),
      StudentProfile.findOne({ userId: studentId }).lean() as Promise<Record<string, unknown> | null>,
    ]);
    if (!studentUser || !isStudentRole(studentUser.role)) {
      return { success: false, error: "Student profile not found." };
    }
    if (
      callerId !== studentId &&
      (studentUser.institutionId || "INST-001") !== caller.institutionId
    ) {
      return { success: false, error: "Forbidden: Cross-institution access is not allowed." };
    }

    const careerProfile = mapStudentProfileViewData({
      studentId,
      name: studentUser.name,
      standalone,
      embedded: (studentUser.studentProfile || {}) as Record<string, unknown>,
    });

    return {
      success: true,
      profile: careerProfile,
    };
  } catch (error) {
    console.error("getStudentCareerProfile error:", error);
    return {
      success: false,
      error: "An error occurred while fetching the career profile.",
    };
  }
}


// ============================================================================
const DEMO_MENTOR_PROFILES: Record<string, MentorPublicProfileViewData> = {
  "m-priya-nair": {
    mentorId: "m-priya-nair",
    name: "Priya Nair",
    avatarUrl: "",
    bannerUrl: "",
    headline: "Senior Software Engineer @ Stripe · Building global real-time payout rails",
    company: "Stripe",
    jobTitle: "Senior Software Engineer",
    industry: "FinTech",
    department: "Computer Science & Engineering",
    graduationYear: 2020,
    bio: "Passionate about high-throughput distributed systems, fault-tolerant payment infrastructures, and engineering velocity. I love mentoring aspiring engineers on system design interviews, practical TypeScript/Next.js patterns, and transitioning from academic projects to production microservices.",
    availability: "open",
    expertiseTags: ["TypeScript", "Next.js", "System Design", "Distributed Systems"],
    skills: [
      { name: "TypeScript", endorsements: 24 },
      { name: "Next.js", endorsements: 19 },
      { name: "Distributed Systems", endorsements: 28 },
      { name: "System Design", endorsements: 31 },
      { name: "PostgreSQL", endorsements: 15 },
    ],
    mentorshipAreas: [
      {
        title: "Distributed Architecture & Systems",
        description: "Designing resilient APIs, idempotency keys, queue workers, and event-driven pipelines.",
      },
      {
        title: "Interview Prep & System Design",
        description: "Mock architectural interviews, trade-off analysis, and behavioral question frameworks.",
      },
      {
        title: "Resume & Portfolio Review",
        description: "Polishing project narratives, GitHub repos, and highlighting production-readiness.",
      },
    ],
    experience: [
      {
        role: "Senior Software Engineer",
        company: "Stripe",
        type: "Full-time",
        location: "Bengaluru / Hybrid",
        startDate: "2022-04-01",
        endDate: undefined,
        bullets: [
          "Architected real-time settlement settlement pipelines handling over $12M daily volume with 99.999% SLA.",
          "Spearheaded adoption of TypeScript across backend ingestion services, cutting runtime error rates by 34%.",
        ],
        skills: ["TypeScript", "Distributed Systems", "Kafka", "PostgreSQL"],
      },
      {
        role: "Software Development Engineer II",
        company: "Amazon Web Services",
        type: "Full-time",
        location: "Hyderabad",
        startDate: "2020-07-01",
        endDate: "2022-03-31",
        bullets: [
          "Built multi-region VPC control plane tooling reducing failover latency by 45%.",
          "Collaborated with principal engineers on automated chaos engineering drills.",
        ],
        skills: ["Java", "Distributed Systems", "AWS", "Go"],
      },
    ],
    featuredWork: [
      {
        title: "High-Throughput Idempotency Engine",
        description: "Open-source distributed deduplication library leveraging Redis cluster and optimistic leasing.",
        tags: ["TypeScript", "Redis", "Distributed Systems"],
        link: "https://github.com",
      },
      {
        title: "Guide: Modern Web Application Scaling",
        description: "Comprehensive guide for university seniors on transitioning from monoliths to event pipelines.",
        tags: ["Next.js", "Architecture", "System Design"],
        link: "https://stripe.com",
      },
    ],
    capacity: {
      maxMentees: 3,
      activeMentees: 0,
      remainingSpots: 3,
      status: "available",
      acceptingRequests: true,
    },
    totalMentees: 8,
    sessionsCompleted: 24,
  },
  "m-rohan-mehta": {
    mentorId: "m-rohan-mehta",
    name: "Rohan Mehta",
    avatarUrl: "",
    bannerUrl: "",
    headline: "VP, Quantitative Engineering @ Goldman Sachs · Low-latency trading engines",
    company: "Goldman Sachs",
    jobTitle: "VP, Quantitative Engineering",
    industry: "FinTech",
    department: "Information Technology",
    graduationYear: 2018,
    bio: "Leading quantitative platform engineering at Goldman Sachs. Specializing in algorithmic trading infrastructure, statistical modeling, high-frequency execution engines, and risk management pipelines.",
    availability: "open",
    expertiseTags: ["TypeScript", "Python", "Algorithmic Trading", "PostgreSQL"],
    skills: [
      { name: "Python", endorsements: 36 },
      { name: "Algorithmic Trading", endorsements: 29 },
      { name: "PostgreSQL", endorsements: 22 },
      { name: "TypeScript", endorsements: 18 },
      { name: "Risk Analytics", endorsements: 14 },
    ],
    mentorshipAreas: [
      {
        title: "FinTech & Quant Career Pathways",
        description: "Understanding requirements for hedge funds, investment banks, and algorithmic prop desks.",
      },
      {
        title: "Performance Optimization & DBs",
        description: "Low latency query execution, memory caching, and database indexing strategies.",
      },
    ],
    experience: [
      {
        role: "VP, Quantitative Engineering",
        company: "Goldman Sachs",
        type: "Full-time",
        location: "Mumbai",
        startDate: "2021-08-01",
        endDate: undefined,
        bullets: [
          "Leads team of 8 quants and platform engineers managing execution infrastructure for equities and derivatives.",
        ],
        skills: ["Python", "C++", "PostgreSQL", "Quant Architecture"],
      },
    ],
    featuredWork: [
      {
        title: "Algorithmic Execution Backtester",
        description: "Open-source Python framework for simulating high-frequency order book dynamics.",
        tags: ["Python", "FinTech", "Quantitative"],
        link: "https://github.com",
      },
    ],
    capacity: {
      maxMentees: 2,
      activeMentees: 0,
      remainingSpots: 2,
      status: "available",
      acceptingRequests: true,
    },
    totalMentees: 6,
    sessionsCompleted: 19,
  },
  "m-ananya-verma": {
    mentorId: "m-ananya-verma",
    name: "Ananya Verma",
    avatarUrl: "",
    bannerUrl: "",
    headline: "Staff Software Engineer @ Uber · Rider & Driver mobile-web architecture",
    company: "Uber",
    jobTitle: "Staff Software Engineer",
    industry: "Technology",
    department: "Computer Science & Engineering",
    graduationYear: 2017,
    bio: "Staff engineer driving web architecture across Uber's global mobility and delivery surfaces. Focused on web performance at billion-request scale, micro-frontends, and GraphQL federation.",
    availability: "open",
    expertiseTags: ["Next.js", "React", "GraphQL", "Architecture"],
    skills: [
      { name: "React", endorsements: 42 },
      { name: "Next.js", endorsements: 38 },
      { name: "GraphQL", endorsements: 27 },
      { name: "Web Architecture", endorsements: 33 },
    ],
    mentorshipAreas: [
      {
        title: "Frontend Architecture at Scale",
        description: "Building resilient micro-frontends, design systems, and client-side telemetry.",
      },
      {
        title: "Engineering Staff Leadership",
        description: "Navigating technical staff leadership, RFC processes, and cross-team consensus.",
      },
    ],
    experience: [
      {
        role: "Staff Software Engineer",
        company: "Uber",
        type: "Full-time",
        location: "Bengaluru",
        startDate: "2021-01-01",
        endDate: undefined,
        bullets: [
          "Spearheaded next-gen web platform serving 130M+ monthly active riders globally.",
        ],
        skills: ["React", "Next.js", "GraphQL", "Web Perf"],
      },
    ],
    featuredWork: [
      {
        title: "Next-Gen Web Performance Playbook",
        description: "Core Web Vitals optimization guide for massive enterprise SPAs and SSR apps.",
        tags: ["React", "Performance", "Web Architecture"],
        link: "https://uber.com",
      },
    ],
    capacity: {
      maxMentees: 2,
      activeMentees: 1,
      remainingSpots: 1,
      status: "available",
      acceptingRequests: true,
    },
    totalMentees: 11,
    sessionsCompleted: 35,
  },
  "m-kabir-sen": {
    mentorId: "m-kabir-sen",
    name: "Kabir Sen",
    avatarUrl: "",
    bannerUrl: "",
    headline: "Staff Infrastructure Engineer @ Datadog · Observability & Cloud Native Kubernetes",
    company: "Datadog",
    jobTitle: "Staff Infrastructure Engineer",
    industry: "Cloud Infrastructure",
    department: "Electronics & Communication",
    graduationYear: 2016,
    bio: "Infrastructure engineer obsessed with distributed tracing, Kubernetes operator design, and cloud cost governance. Happy to mentor students interested in DevOps, SRE, and systems programming.",
    availability: "open",
    expertiseTags: ["System Design", "Kubernetes", "Golang", "Observability"],
    skills: [
      { name: "Kubernetes", endorsements: 39 },
      { name: "Golang", endorsements: 34 },
      { name: "System Design", endorsements: 29 },
      { name: "Observability", endorsements: 26 },
    ],
    mentorshipAreas: [
      {
        title: "DevOps & Cloud-Native Platforms",
        description: "Kubernetes clustering, service meshes, eBPF tracing, and Terraform automation.",
      },
      {
        title: "SRE & Incident Management",
        description: "Building production error budgets, SLOs, and blameless post-mortem cultures.",
      },
    ],
    experience: [
      {
        role: "Staff Infrastructure Engineer",
        company: "Datadog",
        type: "Full-time",
        location: "Remote / APAC",
        startDate: "2021-03-01",
        endDate: undefined,
        bullets: [
          "Architected multi-cloud telemetry ingestion tier processing 50B+ daily events.",
        ],
        skills: ["Golang", "Kubernetes", "Distributed Systems"],
      },
    ],
    featuredWork: [
      {
        title: "Kubernetes Custom Controller for Dynamic Autoscaling",
        description: "Production controller scaling stateful compute nodes based on custom Prometheus metrics.",
        tags: ["Kubernetes", "Golang", "Cloud"],
        link: "https://github.com",
      },
    ],
    capacity: {
      maxMentees: 3,
      activeMentees: 1,
      remainingSpots: 2,
      status: "available",
      acceptingRequests: true,
    },
    totalMentees: 9,
    sessionsCompleted: 26,
  },
  "m-meera-chawla": {
    mentorId: "m-meera-chawla",
    name: "Meera Chawla",
    avatarUrl: "",
    bannerUrl: "",
    headline: "Principal Product Designer @ Figma · Design Systems & Collaborative Canvas",
    company: "Figma",
    jobTitle: "Principal Product Designer",
    industry: "Design",
    department: "Design & Media",
    graduationYear: 2019,
    bio: "Leading design systems and craft initiatives. Mentoring aspiring UI/UX designers, design engineers, and students who want to build thoughtful, accessible software interfaces.",
    availability: "open",
    expertiseTags: ["Design Systems", "Product Strategy", "Figma", "User Research"],
    skills: [
      { name: "Design Systems", endorsements: 35 },
      { name: "Figma", endorsements: 44 },
      { name: "Product Strategy", endorsements: 28 },
      { name: "User Research", endorsements: 21 },
    ],
    mentorshipAreas: [
      {
        title: "Portfolio & Case Study Critique",
        description: "Refining UX case studies to stand out in top product design recruiting pipelines.",
      },
      {
        title: "Design Systems Architecture",
        description: "Token architectures, component lifecycle management, and Figma-to-code workflows.",
      },
    ],
    experience: [
      {
        role: "Principal Product Designer",
        company: "Figma",
        type: "Full-time",
        location: "San Francisco / Remote",
        startDate: "2022-01-01",
        endDate: undefined,
        bullets: [
          "Designed multi-brand token system used by thousands of enterprise design teams.",
        ],
        skills: ["Figma", "Design Systems", "Prototyping"],
      },
    ],
    featuredWork: [
      {
        title: "Universal Design Tokens Specification",
        description: "Framework bridging design tokens from Figma styles straight into CSS/Tailwind variables.",
        tags: ["Design Systems", "Tokens", "Figma"],
        link: "https://figma.com",
      },
    ],
    capacity: {
      maxMentees: 2,
      activeMentees: 0,
      remainingSpots: 2,
      status: "available",
      acceptingRequests: true,
    },
    totalMentees: 5,
    sessionsCompleted: 16,
  },
  "m-aditya-rao": {
    mentorId: "m-aditya-rao",
    name: "Aditya Rao",
    avatarUrl: "",
    bannerUrl: "",
    headline: "Frontend Architect @ Vercel · Next.js runtime, React Server Components & edge computing",
    company: "Vercel",
    jobTitle: "Frontend Architect",
    industry: "Technology",
    department: "Computer Science & Engineering",
    graduationYear: 2019,
    bio: "Passionate about making the web faster. Working on Next.js compiler optimizations, React Server Components streaming architecture, and edge caching strategies. Eager to mentor students building cutting-edge full-stack apps.",
    availability: "open",
    expertiseTags: ["TypeScript", "Next.js", "Web Performance", "React"],
    skills: [
      { name: "Next.js", endorsements: 46 },
      { name: "TypeScript", endorsements: 39 },
      { name: "React", endorsements: 41 },
      { name: "Web Performance", endorsements: 32 },
    ],
    mentorshipAreas: [
      {
        title: "Modern Full-Stack with Next.js & React 19",
        description: "Server Actions, streaming SSR, optimistic UI updates, and caching topologies.",
      },
      {
        title: "Web Vitals & Performance Engineering",
        description: "LCP/INP optimization, bundle size pruning, dynamic imports, and asset delivery.",
      },
    ],
    experience: [
      {
        role: "Frontend Architect",
        company: "Vercel",
        type: "Full-time",
        location: "Bengaluru / Remote",
        startDate: "2021-06-01",
        endDate: undefined,
        bullets: [
          "Contributed to Next.js App Router streaming pipeline and edge middleware benchmarks.",
          "Advised Fortune 500 engineering teams on headless migration strategies.",
        ],
        skills: ["Next.js", "React", "TypeScript", "Performance"],
      },
    ],
    featuredWork: [
      {
        title: "RSC Streaming Benchmark Suite",
        description: "Open performance harness measuring streaming time-to-first-byte across cloud runtimes.",
        tags: ["Next.js", "React", "Streaming"],
        link: "https://vercel.com",
      },
    ],
    capacity: {
      maxMentees: 3,
      activeMentees: 2,
      remainingSpots: 1,
      status: "available",
      acceptingRequests: true,
    },
    totalMentees: 14,
    sessionsCompleted: 42,
  },
};

/**
 * Retrieves the public professional profile of an alumni mentor for student discovery.
 * Invariant 2 Enforcement: Strips out private personal email, phone numbers, and addresses.
 */
export async function getMentorPublicProfile(
  mentorId: string
): Promise<{
  success: boolean;
  profile?: MentorPublicProfileViewData;
  error?: string;
}> {
  try {
    await connectDB();
    const caller = await getAuthenticatedCaller();
    if (!caller) {
      return { success: false, error: "Authentication required." };
    }
    if (!isStudentRole(caller.role)) {
      return { success: false, error: "Forbidden: Only students can access mentor discovery profiles." };
    }

    // 1. Check demo mentor catalog when viewing demo seed cards
    if (DEMO_MENTOR_PROFILES[mentorId]) {
      return {
        success: true,
        profile: DEMO_MENTOR_PROFILES[mentorId],
      };
    }

    if (!mongoose.Types.ObjectId.isValid(mentorId)) {
      const foundDemo = Object.values(DEMO_MENTOR_PROFILES).find(
        (m) => m.mentorId === mentorId
      );
      if (foundDemo) {
        return { success: true, profile: foundDemo };
      }
      return { success: false, error: "Invalid mentor identifier." };
    }

    // 2. Query MongoDB user record (Strict projection + role/verified/tenant isolation)
    const mentorUser = await User.findById(mentorId)
      .select("name role institutionId mentorProfile isVerified verificationStatus")
      .lean();

    if (!mentorUser) {
      // Check if mentorId matches any demo ID by key prefix or fallback
      const foundDemo = Object.values(DEMO_MENTOR_PROFILES).find(
        (m) => m.mentorId === mentorId
      );
      if (foundDemo) {
        return { success: true, profile: foundDemo };
      }
      return { success: false, error: "Mentor profile not found." };
    }

    if (!isMentorRole(mentorUser.role)) {
      return { success: false, error: "Mentor profile not found." };
    }

    if ((mentorUser.institutionId || "INST-001") !== caller.institutionId) {
      return { success: false, error: "Forbidden: Cross-institution mentor access is not allowed." };
    }

    const isVerified =
      mentorUser.isVerified === true && mentorUser.verificationStatus === "verified";
    if (!isVerified) {
      return {
        success: false,
        error: "This alumni mentor is pending verification and is not publicly visible yet.",
      };
    }

    const [standalone, capacityDoc] = await Promise.all([
      MentorProfile.findOne({ userId: mentorId }).lean() as Promise<Record<string, unknown> | null>,
      MentorCapacity.findOne({ mentorId }).lean() as Promise<{
        maxMentees?: number;
        activeMentees?: number;
        status?: string;
        acceptingRequests?: boolean;
      } | null>,
    ]);
    const impactStats = await getMentorImpactStats(mentorId, capacityDoc?.activeMentees ?? 0);
    const profile = mapMentorProfileViewData({
      mentorId,
      name: mentorUser.name,
      standalone,
      embedded: (mentorUser.mentorProfile || {}) as Record<string, unknown>,
      capacityDoc,
      impactStats,
    });

    return {
      success: true,
      profile,
    };
  } catch (error) {
    console.error("getMentorPublicProfile error:", error);
    return {
      success: false,
      error: "An error occurred while fetching the mentor profile.",
    };
  }
}

// STUDENT LINKS & CODING PROFILES MUTATIONS
// ============================================================================

export async function updateStudentCodingProfiles(
  codingProfiles: Array<{ platform: string; username?: string; url?: string; synced?: boolean }>
) {
  try {
    await connectDB();
    const userId = await getAuthenticatedStudentId();
    if (!userId) return { success: false, error: "Student authentication required" };

    await Promise.all([
      User.findByIdAndUpdate(userId, {
        $set: { "studentProfile.codingProfiles": codingProfiles },
      }),
      StudentProfile.findOneAndUpdate(
        { userId },
        { $set: { codingProfiles } },
        { upsert: true }
      ),
    ]);

    revalidatePath("/student/profile");
    return { success: true, codingProfiles };
  } catch (err) {
    console.error("updateStudentCodingProfiles error:", err);
    return { success: false, error: "Failed to update coding profiles." };
  }
}

export async function addStudentSocialLink(platform: string, url: string) {
  try {
    await connectDB();
    const userId = await getAuthenticatedStudentId();
    if (!userId) return { success: false, error: "Student authentication required" };

    const link = { platform: String(platform || "").trim(), url: String(url || "").trim() };
    await Promise.all([
      User.findByIdAndUpdate(userId, {
        $push: { "studentProfile.socialLinks": link },
      }),
      StudentProfile.findOneAndUpdate(
        { userId },
        { $push: { socialLinks: link } },
        { upsert: true }
      ),
    ]);

    revalidatePath("/student/profile");
    return { success: true, link };
  } catch (err) {
    console.error("addStudentSocialLink error:", err);
    return { success: false, error: "Failed to add social link." };
  }
}

export async function removeStudentSocialLink(url: string) {
  try {
    await connectDB();
    const userId = await getAuthenticatedStudentId();
    if (!userId) return { success: false, error: "Student authentication required" };

    await Promise.all([
      User.findByIdAndUpdate(userId, {
        $pull: { "studentProfile.socialLinks": { url } },
      }),
      StudentProfile.findOneAndUpdate(
        { userId },
        { $pull: { socialLinks: { url } } }
      ),
    ]);

    revalidatePath("/student/profile");
    return { success: true };
  } catch (err) {
    console.error("removeStudentSocialLink error:", err);
    return { success: false, error: "Failed to remove social link." };
  }
}

export async function addStudentOtherLink(title: string, url: string) {
  try {
    await connectDB();
    const userId = await getAuthenticatedStudentId();
    if (!userId) return { success: false, error: "Student authentication required" };

    const link = { title: String(title || "").trim(), url: String(url || "").trim() };
    await Promise.all([
      User.findByIdAndUpdate(userId, {
        $push: { "studentProfile.otherLinks": link },
      }),
      StudentProfile.findOneAndUpdate(
        { userId },
        { $push: { otherLinks: link } },
        { upsert: true }
      ),
    ]);

    revalidatePath("/student/profile");
    return { success: true, link };
  } catch (err) {
    console.error("addStudentOtherLink error:", err);
    return { success: false, error: "Failed to add custom link." };
  }
}

export async function removeStudentOtherLink(url: string) {
  try {
    await connectDB();
    const userId = await getAuthenticatedStudentId();
    if (!userId) return { success: false, error: "Student authentication required" };

    await Promise.all([
      User.findByIdAndUpdate(userId, {
        $pull: { "studentProfile.otherLinks": { url } },
      }),
      StudentProfile.findOneAndUpdate(
        { userId },
        { $pull: { otherLinks: { url } } }
      ),
    ]);

    revalidatePath("/student/profile");
    return { success: true };
  } catch (err) {
    console.error("removeStudentOtherLink error:", err);
    return { success: false, error: "Failed to remove custom link." };
  }
}

// ============================================================================
// CLIENT-SIDE CROPPED IMAGE UPLOAD ACTION (USER-SIDE CROP -> CLOUDINARY)
// ============================================================================

export async function uploadCroppedProfileImageAction(formData: FormData): Promise<{
  success: boolean;
  url?: string;
  publicId?: string;
  error?: string;
}> {
  try {
    const userId = await getAuthenticatedUserId();
    if (!userId) {
      return { success: false, error: "Authentication required to upload profile images." };
    }

    const file = formData.get("file") as File | null;
    if (!file) {
      return { success: false, error: "No file provided for upload." };
    }

    if (file.size > 10 * 1024 * 1024) {
      return { success: false, error: "Image exceeds 10MB size limit." };
    }

    if (file.type && !file.type.startsWith("image/")) {
      return { success: false, error: "Only image uploads are allowed." };
    }

    const variant = (formData.get("variant") as string) || "avatar";
    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);

    const folder = variant === "banner" ? "alma_banners" : "alma_avatars";
    const uploadRes = await new Promise<{ secure_url: string; public_id: string }>((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error("Image upload timed out."));
        }
      }, 25_000);

      const uploadStream = cloudinary.uploader.upload_stream(
        {
          folder,
          resource_type: "image",
          transformation: [{ quality: "auto" }, { fetch_format: "auto" }],
        },
        (err, result) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (err || !result) {
            return reject(err || new Error("Failed to upload image to Cloudinary."));
          }
          resolve({ secure_url: result.secure_url, public_id: result.public_id });
        }
      );

      uploadStream.on("error", (streamErr) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(streamErr);
      });

      uploadStream.end(buffer);
    });

    return { success: true, url: uploadRes.secure_url, publicId: uploadRes.public_id };
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : "Failed to upload image.";
    console.error("uploadCroppedProfileImageAction error:", msg);
    return { success: false, error: msg };
  }
}
