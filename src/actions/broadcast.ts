"use server";

import { revalidatePath } from "next/cache";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { verifySessionUser } from "@/lib/dal";
import { Broadcast, IBroadcast } from "@/lib/models/Broadcast";
import { Mentorship } from "@/lib/models/Mentorship";
import { User, StudentProfile, MentorProfile } from "@/lib/models/User";
import { AuditLog } from "@/lib/models/Analytics";
import { broadcastToMentorChannel } from "@/lib/pusher-server";
import { isMentorRole, isStudentRole } from "@/lib/token-verify";
import { acquireMentorLock, releaseMentorLock } from "@/lib/redis";

// ============================================================================
// SERIALIZED DATA INTERFACES
// ============================================================================

export interface PollOptionItem {
  id: string;
  text: string;
  voteCount: number;
  votePercentage: number;
  hasVoted: boolean;
}

export interface PollVoterItem {
  studentId: string;
  name: string;
  avatarUrl?: string;
  major?: string;
  votedAt: string;
}

export interface PollItem {
  question: string;
  options: PollOptionItem[];
  allowMultipleAnswers: boolean;
  showVotersToMentees?: boolean;
  isClosed: boolean;
  totalVotes: number;
  voterCount: number;
  userVotedOptionIds: string[];
  votersByOption?: Record<string, PollVoterItem[]>;
}

export interface BroadcastItem {
  id: string;
  mentorId: string;
  mentorName: string;
  mentorAvatarUrl?: string;
  mentorHeadline?: string;
  content: string;
  poll?: PollItem | null;
  pinned?: boolean;
  createdAt: string;
}

export interface CreateBroadcastParams {
  content?: string;
  poll?: {
    question: string;
    options: string[];
    allowMultipleAnswers?: boolean;
    showVotersToMentees?: boolean;
  };
}

async function getAuthenticatedUser(): Promise<{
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

/**
 * Helper to serialize a MongoDB Broadcast document for a specific viewer (mentor or student).
 */
async function serializeBroadcast(
  doc: IBroadcast,
  currentUserId: string,
  mentorUser: Record<string, unknown> | null,
  mentorProfile: Record<string, unknown> | null
): Promise<BroadcastItem> {
  const isMentorViewer = String(doc.mentorId) === currentUserId;
  let serializedPoll: PollItem | null = null;

  if (doc.poll) {
    const votes = doc.poll.votes || [];
    const totalVotes = votes.length;
    const userVote = votes.find((v) => String(v.studentId) === currentUserId);
    const userVotedOptionIds = userVote?.optionIds || [];

    // Count votes per option
    const optionCounts: Record<string, number> = {};
    for (const opt of doc.poll.options) {
      optionCounts[opt.id] = 0;
    }

    for (const v of votes) {
      for (const optId of v.optionIds) {
        if (typeof optionCounts[optId] === "number") {
          optionCounts[optId]++;
        }
      }
    }

    // Build option items with percentage
    const serializedOptions: PollOptionItem[] = doc.poll.options.map((opt) => {
      const count = optionCounts[opt.id] || 0;
      const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
      return {
        id: opt.id,
        text: opt.text,
        voteCount: count,
        votePercentage: pct,
        hasVoted: userVotedOptionIds.includes(opt.id),
      };
    });

    // Populate voter breakdown for mentor (or students if showVotersToMentees is true)
    let votersByOption: Record<string, PollVoterItem[]> | undefined = undefined;
    const canSeeVoters = isMentorViewer || doc.poll.showVotersToMentees;

    if (canSeeVoters && totalVotes > 0) {
      const voterStudentIds = votes.map((v) => v.studentId);
      const [voterUsers, voterProfiles] = await Promise.all([
        User.find({ _id: { $in: voterStudentIds } })
          .select("name studentProfile.avatarUrl studentProfile.major")
          .lean(),
        StudentProfile.find({ userId: { $in: voterStudentIds } })
          .select("userId avatarUrl major")
          .lean(),
      ]);

      const userMap = new Map(voterUsers.map((u) => [String(u._id), u]));
      const spMap = new Map(voterProfiles.map((sp) => [String(sp.userId), sp]));

      votersByOption = {};
      for (const opt of doc.poll.options) {
        votersByOption[opt.id] = [];
      }

      for (const v of votes) {
        const sid = String(v.studentId);
        const u = userMap.get(sid) as Record<string, unknown> | undefined;
        const sp = spMap.get(sid) as Record<string, unknown> | undefined;
        const embeddedSp = (u?.studentProfile || {}) as Record<string, unknown>;

        const voterItem: PollVoterItem = {
          studentId: sid,
          name: (u?.name as string) || "Student Mentee",
          avatarUrl: (sp?.avatarUrl as string) || (embeddedSp.avatarUrl as string) || undefined,
          major: (sp?.major as string) || (embeddedSp.major as string) || "Undergraduate",
          votedAt: v.votedAt ? new Date(v.votedAt).toISOString() : new Date().toISOString(),
        };

        for (const optId of v.optionIds) {
          if (votersByOption[optId]) {
            votersByOption[optId].push(voterItem);
          }
        }
      }
    }

    serializedPoll = {
      question: doc.poll.question,
      options: serializedOptions,
      allowMultipleAnswers: Boolean(doc.poll.allowMultipleAnswers),
      showVotersToMentees: Boolean(doc.poll.showVotersToMentees),
      isClosed: Boolean(doc.poll.isClosed),
      totalVotes,
      voterCount: totalVotes,
      userVotedOptionIds,
      votersByOption,
    };
  }

  const embeddedMp = ((mentorUser?.mentorProfile as Record<string, unknown>) || {});

  return {
    id: String(doc._id),
    mentorId: String(doc.mentorId),
    mentorName: (mentorUser?.name as string) || "Alumni Mentor",
    mentorAvatarUrl:
      (mentorProfile?.avatarUrl as string) || (embeddedMp.avatarUrl as string) || undefined,
    mentorHeadline:
      (mentorProfile?.headline as string) || (embeddedMp.headline as string) || "Verified Alumni Mentor",
    content: doc.content || "",
    poll: serializedPoll,
    pinned: Boolean(doc.pinned),
    createdAt: doc.createdAt.toISOString(),
  };
}

// ============================================================================
// SERVER ACTIONS
// ============================================================================

/**
 * Publishes a new broadcast message or poll to all active mentees of the mentor.
 */
export async function createBroadcastAction(
  params: CreateBroadcastParams
): Promise<{ success: boolean; broadcast?: BroadcastItem; error?: string }> {
  try {
    await connectDB();
    const auth = await getAuthenticatedUser();
    if (!auth) {
      return { success: false, error: "Authentication required to publish broadcasts." };
    }
    if (!isMentorRole(auth.role)) {
      return { success: false, error: "Forbidden: Only alumni mentors can publish broadcasts." };
    }
    if (!auth.isVerified || auth.verificationStatus !== "verified") {
      return { success: false, error: "Forbidden: Verified mentor status is required to publish broadcasts." };
    }

    const mentorId = auth.userId;
    const trimmedContent = params.content?.trim() || "";
    const hasPoll = Boolean(params.poll && params.poll.question?.trim());

    if (!trimmedContent && !hasPoll) {
      return { success: false, error: "Please enter an announcement message or create a poll." };
    }

    // Validate poll if provided
    let pollPayload: IBroadcast["poll"] = null;
    if (params.poll) {
      const q = params.poll.question.trim();
      if (!q) {
        return { success: false, error: "Poll question is required." };
      }

      const validOptions = (params.poll.options || [])
        .map((o) => o.trim())
        .filter((o) => o.length > 0);

      if (validOptions.length < 2) {
        return { success: false, error: "Polls must have at least 2 options." };
      }

      if (validOptions.length > 8) {
        return { success: false, error: "Polls can have a maximum of 8 options." };
      }

      pollPayload = {
        question: q,
        options: validOptions.map((text, idx) => ({
          id: `opt-${idx + 1}-${Date.now().toString(36)}`,
          text,
        })),
        allowMultipleAnswers: Boolean(params.poll.allowMultipleAnswers),
        showVotersToMentees: Boolean(params.poll.showVotersToMentees),
        isClosed: false,
        votes: [],
      };
    }

    // Count active mentees for metadata
    const activeMenteesCount = await Mentorship.countDocuments({
      mentorId,
      status: "active",
      isDeleted: { $ne: true },
    });

    // 1. Create Broadcast Document
    const newBroadcast = await Broadcast.create({
      mentorId: new mongoose.Types.ObjectId(mentorId),
      institutionId: auth.institutionId,
      content: trimmedContent,
      poll: pollPayload,
      pinned: false,
    });

    // 2. Log M10 Audit Event
    try {
      await AuditLog.create({
        institutionId: auth.institutionId,
        action: "MENTOR_BROADCAST_CREATED",
        actorId: new mongoose.Types.ObjectId(mentorId),
        actorRole: "alumni",
        resource: "Broadcast",
        resourceId: String(newBroadcast._id),
        details: {
          hasPoll,
          pollQuestion: params.poll?.question || null,
          optionsCount: pollPayload?.options.length || 0,
          activeMenteesCount,
          timestamp: new Date().toISOString(),
        },
        timestamp: new Date(),
      });
    } catch (auditErr) {
      console.warn("AuditLog creation error (non-fatal):", auditErr);
    }

    // 3. Fetch mentor info for broadcast serialization
    const [mentorUser, mentorProfile] = await Promise.all([
      User.findById(mentorId).lean(),
      MentorProfile.findOne({ userId: mentorId }).lean(),
    ]);

    const serialized = await serializeBroadcast(
      newBroadcast,
      mentorId,
      mentorUser as Record<string, unknown> | null,
      mentorProfile as Record<string, unknown> | null
    );

    // 4. Dispatch WebSocket event to mentor broadcast channel
    await broadcastToMentorChannel(mentorId, "new-broadcast", serialized);

    // 5. Revalidate Next.js cache
    revalidatePath("/mentor/chat");
    revalidatePath("/student/mentorship");

    return {
      success: true,
      broadcast: serialized,
    };
  } catch (error) {
    console.error("createBroadcastAction error:", error);
    return { success: false, error: "An unexpected error occurred while publishing the broadcast." };
  }
}

/**
 * Fetches all broadcasts for a given mentor.
 * Caller must be the mentor or an active student mentee.
 */
export async function fetchBroadcastsAction(
  mentorId: string
): Promise<{ success: boolean; broadcasts?: BroadcastItem[]; activeMenteesCount?: number; error?: string }> {
  try {
    await connectDB();
    const auth = await getAuthenticatedUser();
    if (!auth) {
      return { success: false, error: "Authentication required." };
    }

    if (!mentorId || !mongoose.Types.ObjectId.isValid(mentorId)) {
      return { success: false, error: "Invalid mentor ID." };
    }

    const currentUserId = auth.userId;
    const isMentor = currentUserId === mentorId && isMentorRole(auth.role);

    // Security check: If caller is not the mentor, verify they are an active student mentee
    if (!isMentor) {
      if (!isStudentRole(auth.role)) {
        return { success: false, error: "Forbidden: Only the mentor or active student mentees can view broadcasts." };
      }
      const activeMentorship = await Mentorship.findOne({
        mentorId,
        studentId: currentUserId,
        status: "active",
        isDeleted: { $ne: true },
      }).lean();

      if (!activeMentorship) {
        return { success: false, error: "Forbidden: You are not an active mentee of this mentor." };
      }
    }

    const [broadcastDocs, activeMenteesCount, mentorUser, mentorProfile] = await Promise.all([
      Broadcast.find({ mentorId }).sort({ createdAt: -1 }).lean(),
      Mentorship.countDocuments({ mentorId, status: "active", isDeleted: { $ne: true } }),
      User.findById(mentorId).lean(),
      MentorProfile.findOne({ userId: mentorId }).lean(),
    ]);

    const serializedList = await Promise.all(
      broadcastDocs.map((doc) =>
        serializeBroadcast(
          doc as unknown as IBroadcast,
          currentUserId,
          mentorUser as Record<string, unknown> | null,
          mentorProfile as Record<string, unknown> | null
        )
      )
    );

    return {
      success: true,
      broadcasts: serializedList,
      activeMenteesCount,
    };
  } catch (error) {
    console.error("fetchBroadcastsAction error:", error);
    return { success: false, error: "Failed to load broadcasts." };
  }
}

/**
 * Submits or toggles a student's vote on an active poll.
 * Uses atomic MongoDB operations to eliminate race conditions.
 */
export async function votePollAction(
  broadcastId: string,
  optionId: string
): Promise<{ success: boolean; poll?: PollItem; error?: string }> {
  try {
    await connectDB();
    const auth = await getAuthenticatedUser();
    if (!auth) {
      return { success: false, error: "Authentication required to vote." };
    }
    if (!isStudentRole(auth.role)) {
      return { success: false, error: "Forbidden: Only active student mentees can vote in polls." };
    }

    const studentId = auth.userId;

    if (!broadcastId || !mongoose.Types.ObjectId.isValid(broadcastId)) {
      return { success: false, error: "Invalid broadcast ID." };
    }

    const broadcastDoc = await Broadcast.findById(broadcastId);
    if (!broadcastDoc || !broadcastDoc.poll) {
      return { success: false, error: "Poll not found." };
    }

    const mentorId = String(broadcastDoc.mentorId);

    // Verify student holds an active mentorship pairing with this mentor
    const activeMentorship = await Mentorship.findOne({
      mentorId,
      studentId,
      status: "active",
      isDeleted: { $ne: true },
    }).lean();

    if (!activeMentorship) {
      return { success: false, error: "Forbidden: Only active mentees can vote in this poll." };
    }

    // Verify poll is not closed
    if (broadcastDoc.poll.isClosed) {
      return { success: false, error: "This poll has ended and is closed for responses." };
    }

    // Verify option exists
    const targetOption = broadcastDoc.poll.options.find((o) => o.id === optionId);
    if (!targetOption) {
      return { success: false, error: "Invalid option selected." };
    }

    const allowMultiple = Boolean(broadcastDoc.poll.allowMultipleAnswers);
    const existingVote = broadcastDoc.poll.votes.find((v) => String(v.studentId) === studentId);
    let updatedOptionIds: string[] = [];

    if (!existingVote) {
      updatedOptionIds = [optionId];
    } else if (allowMultiple) {
      if (existingVote.optionIds.includes(optionId)) {
        // Toggle off
        updatedOptionIds = existingVote.optionIds.filter((id) => id !== optionId);
      } else {
        // Add option
        updatedOptionIds = [...existingVote.optionIds, optionId];
      }
    } else {
      if (existingVote.optionIds.includes(optionId)) {
        // Deselect single choice
        updatedOptionIds = [];
      } else {
        // Switch choice
        updatedOptionIds = [optionId];
      }
    }

    // Concurrency-safe updates serialized per (broadcast, student) vote
    const voteLockKey = `poll:${broadcastId}:${studentId}`;
    const lockToken = await acquireMentorLock(voteLockKey, studentId);
    if (!lockToken) {
      return { success: false, error: "Your vote is being processed. Please try again in a moment." };
    }

    try {
      // 1. Pull previous vote record
      await Broadcast.updateOne(
        { _id: broadcastId, "poll.isClosed": { $ne: true } },
        { $pull: { "poll.votes": { studentId: new mongoose.Types.ObjectId(studentId) } } }
      );

      // 2. If options remain selected, push updated vote record
      if (updatedOptionIds.length > 0) {
        await Broadcast.updateOne(
          { _id: broadcastId, "poll.isClosed": { $ne: true } },
          {
            $push: {
              "poll.votes": {
                studentId: new mongoose.Types.ObjectId(studentId),
                optionIds: updatedOptionIds,
                votedAt: new Date(),
              },
            },
          }
        );
      }
    } finally {
      await releaseMentorLock(voteLockKey, lockToken).catch(() => {});
    }

    // 3. Fetch fresh document to serialize
    const freshDoc = await Broadcast.findById(broadcastId);
    if (!freshDoc) {
      return { success: false, error: "Failed to reload updated poll." };
    }

    const [mentorUser, mentorProfile] = await Promise.all([
      User.findById(mentorId).lean(),
      MentorProfile.findOne({ userId: mentorId }).lean(),
    ]);

    const serialized = await serializeBroadcast(
      freshDoc,
      studentId,
      mentorUser as Record<string, unknown> | null,
      mentorProfile as Record<string, unknown> | null
    );

    // 4. Dispatch WebSocket event to all participants
    await broadcastToMentorChannel(mentorId, "poll-updated", {
      broadcastId,
      poll: serialized.poll,
    });

    return {
      success: true,
      poll: serialized.poll || undefined,
    };
  } catch (error) {
    console.error("votePollAction error:", error);
    return { success: false, error: "An error occurred while registering your vote." };
  }
}

/**
 * Closes an active poll so no further votes can be cast.
 * Only the mentor who authored the broadcast can close it.
 */
export async function closePollAction(
  broadcastId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    await connectDB();
    const auth = await getAuthenticatedUser();
    if (!auth) {
      return { success: false, error: "Authentication required." };
    }
    if (!isMentorRole(auth.role) || !auth.isVerified || auth.verificationStatus !== "verified") {
      return { success: false, error: "Forbidden: Only verified mentors can close polls." };
    }

    if (!broadcastId || !mongoose.Types.ObjectId.isValid(broadcastId)) {
      return { success: false, error: "Invalid broadcast ID." };
    }

    const broadcastDoc = await Broadcast.findById(broadcastId);
    if (!broadcastDoc || !broadcastDoc.poll) {
      return { success: false, error: "Poll not found." };
    }

    if (String(broadcastDoc.mentorId) !== auth.userId) {
      return { success: false, error: "Forbidden: You are not authorized to close this poll." };
    }

    broadcastDoc.poll.isClosed = true;
    await broadcastDoc.save();

    await broadcastToMentorChannel(String(broadcastDoc.mentorId), "poll-closed", {
      broadcastId,
    });

    revalidatePath("/mentor/chat");
    revalidatePath("/student/mentorship");

    return { success: true };
  } catch (error) {
    console.error("closePollAction error:", error);
    return { success: false, error: "Failed to close the poll." };
  }
}

/**
 * Deletes a broadcast announcement or poll.
 * Only the mentor who authored it can delete it.
 */
export async function deleteBroadcastAction(
  broadcastId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    await connectDB();
    const auth = await getAuthenticatedUser();
    if (!auth) {
      return { success: false, error: "Authentication required." };
    }
    if (!isMentorRole(auth.role) || !auth.isVerified || auth.verificationStatus !== "verified") {
      return { success: false, error: "Forbidden: Only verified mentors can delete broadcasts." };
    }

    if (!broadcastId || !mongoose.Types.ObjectId.isValid(broadcastId)) {
      return { success: false, error: "Invalid broadcast ID." };
    }

    const broadcastDoc = await Broadcast.findById(broadcastId);
    if (!broadcastDoc) {
      return { success: false, error: "Broadcast not found." };
    }

    if (String(broadcastDoc.mentorId) !== auth.userId) {
      return { success: false, error: "Forbidden: You are not authorized to delete this broadcast." };
    }

    const mentorId = String(broadcastDoc.mentorId);
    await Broadcast.findByIdAndDelete(broadcastId);

    await broadcastToMentorChannel(mentorId, "broadcast-deleted", {
      broadcastId,
    });

    revalidatePath("/mentor/chat");
    revalidatePath("/student/mentorship");

    return { success: true };
  } catch (error) {
    console.error("deleteBroadcastAction error:", error);
    return { success: false, error: "Failed to delete broadcast." };
  }
}
