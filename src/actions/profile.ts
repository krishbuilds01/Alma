"use server";

import { revalidatePath } from "next/cache";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { User, StudentProfile, MentorProfile } from "@/lib/models/User";
import { MentorCapacity, Mentorship, MentorshipRequest } from "@/lib/models/Mentorship";
import { MAX_MENTEES_PER_MENTOR } from "@/lib/config";
import { isMentorRole, isOfficerRole, isStudentRole } from "@/lib/token-verify";
import { purgeCloudinaryAsset, cloudinary } from "@/lib/cloudinary";
import { parseCloudinaryUrl } from "@/lib/chat-attachments";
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

async function updateProfileImage(url: string, folder: "alma_avatars" | "alma_banners") {
  await connectDB();
  const caller = await getAuthenticatedCaller();
  if (!caller) return { success: false, error: "Authentication required" };
  const userId = caller.userId;
  const publicId = parseCloudinaryUrl(url || "", folder);
  if (!publicId || !publicId.startsWith(`${folder}/${userId}_`)) {
    return { success: false, error: "Invalid image. Upload it through your profile first." };
  }
  const existingUser = await User.findById(userId)
    .select("role institutionId studentProfile mentorProfile")
    .lean();
  if (!existingUser) return { success: false, error: "User record not found" };
  const mentorRole = isMentorRole(existingUser.role || caller.role);
  const field = folder === "alma_avatars" ? "avatar" : "banner";
  const profile = mentorRole ? existingUser.mentorProfile : existingUser.studentProfile;
  const oldPublicId =
    field === "avatar" ? profile?.avatarPublicId : profile?.bannerPublicId;
  if (oldPublicId && oldPublicId !== publicId && oldPublicId.startsWith(`${folder}/${userId}_`)) {
    await purgeCloudinaryAsset(oldPublicId).catch(() => {});
  }
  const prefix = mentorRole ? "mentorProfile" : "studentProfile";
  await Promise.all([
    User.findByIdAndUpdate(userId, {
      $set: { [`${prefix}.${field}Url`]: url, [`${prefix}.${field}PublicId`]: publicId },
    }),
    mentorRole
      ? MentorProfile.findOneAndUpdate(
          { userId },
          { $set: { [`${field}Url`]: url, [`${field}PublicId`]: publicId } },
          { upsert: true }
        )
      : StudentProfile.findOneAndUpdate(
          { userId },
          { $set: { [`${field}Url`]: url, [`${field}PublicId`]: publicId } },
          { upsert: true }
        ),
  ]);
  if (mentorRole && field === "avatar") {
    await invalidateMentorDirectoryCache(existingUser.institutionId || caller.institutionId);
    revalidatePath("/student/mentors");
  }
  revalidatePath("/student/profile");
  revalidatePath("/mentor/profile");
  revalidatePath("/student/dashboard");
  revalidatePath("/mentor/dashboard");
  return { success: true, url, publicId };
}

export async function updateAvatarUrl(url: string, _newPublicId?: string) {
  void _newPublicId;
  try {
    return await updateProfileImage(url, "alma_avatars");
  } catch (err) {
    console.error("updateAvatarUrl error:", err);
    return { success: false, error: "Failed to update avatar URL." };
  }
}

export async function updateBannerUrl(url: string, _newPublicId?: string) {
  void _newPublicId;
  try {
    return await updateProfileImage(url, "alma_banners");
  } catch (err) {
    console.error("updateBannerUrl error:", err);
    return { success: false, error: "Failed to update banner URL." };
  }
}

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

    if (
      data.availability !== undefined &&
      !["open", "waitlist", "stopped"].includes(data.availability)
    ) {
      return { success: false, error: "Invalid availability." };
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

      const capacityUpdate = {
        $set: capacitySetPayload,
        ...(Object.keys(capacityUnsetPayload).length > 0 ? { $unset: capacityUnsetPayload } : {}),
      };
      if (!existingCapacity) {
        await MentorCapacity.findOneAndUpdate({ mentorId: userId }, capacityUpdate, {
          upsert: true,
          new: true,
        });
      } else {
        const updated = await MentorCapacity.findOneAndUpdate(
          isOfficerLocked
            ? { mentorId: userId }
            : {
                mentorId: userId,
                $nor: [
                  { pauseSource: "officer", status: "paused" },
                  { pauseSource: "officer", acceptingRequests: false },
                ],
              },
          capacityUpdate,
          { new: true }
        );
        if (!updated) {
          await MentorCapacity.updateOne({ mentorId: userId }, { $set: { maxMentees: newMax } });
        }
      }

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

    if (!mongoose.Types.ObjectId.isValid(mentorId)) {
      return { success: false, error: "Invalid mentor identifier." };
    }

    const mentorUser = await User.findById(mentorId)
      .select("name role institutionId mentorProfile isVerified verificationStatus isSuspended isDeleted terminationStatus")
      .lean();

    if (!mentorUser) {
      return { success: false, error: "Mentor profile not found." };
    }

    if (!isMentorRole(mentorUser.role)) {
      return { success: false, error: "Mentor profile not found." };
    }

    if ((mentorUser.institutionId || "INST-001") !== caller.institutionId) {
      return { success: false, error: "Forbidden: Cross-institution mentor access is not allowed." };
    }

    if (
      mentorUser.isSuspended ||
      mentorUser.isDeleted ||
      mentorUser.terminationStatus === "pending_termination"
    ) {
      return { success: false, error: "Mentor profile not found." };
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
    if (variant !== "avatar" && variant !== "banner") {
      return { success: false, error: "Invalid image type." };
    }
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
          public_id: `${userId}_${Date.now()}`,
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
