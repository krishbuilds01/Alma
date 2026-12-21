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

type VoterLookup = {
  users: Map<string, Record<string, unknown>>;
  profiles: Map<string, Record<string, unknown>>;
};

async function loadVoters(ids: string[]): Promise<VoterLookup> {
  const unique = [...new Set(ids)];
  if (!unique.length) return { users: new Map(), profiles: new Map() };
  const [users, profiles] = await Promise.all([
    User.find({ _id: { $in: unique } })
      .select("name studentProfile.avatarUrl studentProfile.major")
      .lean(),
    StudentProfile.find({ userId: { $in: unique } }).select("userId avatarUrl major").lean(),
  ]);
  return {
    users: new Map(users.map((u) => [String(u._id), u as unknown as Record<string, unknown>])),
    profiles: new Map(profiles.map((sp) => [String(sp.userId), sp as unknown as Record<string, unknown>])),
  };
}

function sharedBroadcast(item: BroadcastItem): BroadcastItem {
  if (!item.poll) return item;
  return {
    ...item,
    poll: {
      ...item.poll,
      userVotedOptionIds: [],
      options: item.poll.options.map((o) => ({ ...o, hasVoted: false })),
    },
  };
}

async function serializeBroadcast(
  doc: IBroadcast,
  currentUserId: string,
  mentorUser: Record<string, unknown> | null,
  mentorProfile: Record<string, unknown> | null,
  prefetchedVoters?: VoterLookup
): Promise<BroadcastItem> {
  const isMentorViewer = String(doc.mentorId) === currentUserId;
  let serializedPoll: PollItem | null = null;

  if (doc.poll) {
    const votes = doc.poll.votes || [];
    const totalVotes = votes.length;
    const userVote = votes.find((v) => String(v.studentId) === currentUserId);
    const userVotedOptionIds = userVote?.optionIds || [];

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

    let votersByOption: Record<string, PollVoterItem[]> | undefined = undefined;
    const canSeeVoters = isMentorViewer || doc.poll.showVotersToMentees;

    if (canSeeVoters && totalVotes > 0) {
      const lookup =
        prefetchedVoters || (await loadVoters(votes.map((v) => String(v.studentId))));
      const userMap = lookup.users;
      const spMap = lookup.profiles;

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
          major: (sp?.major as string) || (embeddedSp.major as string) || "",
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
    mentorName: (mentorUser?.name as string) || "",
    mentorAvatarUrl:
      (mentorProfile?.avatarUrl as string) || (embeddedMp.avatarUrl as string) || undefined,
    mentorHeadline:
      (mentorProfile?.headline as string) || (embeddedMp.headline as string) || "",
    content: doc.content || "",
    poll: serializedPoll,
    pinned: Boolean(doc.pinned),
    createdAt: doc.createdAt.toISOString(),
  };
}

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

    const activeMenteesCount = await Mentorship.countDocuments({
      mentorId,
      status: "active",
      isDeleted: { $ne: true },
    });

    const newBroadcast = await Broadcast.create({
      mentorId: new mongoose.Types.ObjectId(mentorId),
      institutionId: auth.institutionId,
      content: trimmedContent,
      poll: pollPayload,
      pinned: false,
    });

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

    await broadcastToMentorChannel(mentorId, "new-broadcast", sharedBroadcast(serialized));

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

export async function fetchBroadcastsAction(
  mentorId: string,
  limit = 50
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
      Broadcast.find({ mentorId })
        .sort({ createdAt: -1 })
        .limit(Math.max(1, Math.min(100, Math.floor(Number(limit) || 50))))
        .lean(),
      Mentorship.countDocuments({ mentorId, status: "active", isDeleted: { $ne: true } }),
      User.findById(mentorId).lean(),
      MentorProfile.findOne({ userId: mentorId }).lean(),
    ]);

    const voterIds = broadcastDocs.flatMap((doc) => {
      const poll = (doc as unknown as IBroadcast).poll;
      const canSee = isMentor || poll?.showVotersToMentees;
      return poll && canSee ? poll.votes.map((v) => String(v.studentId)) : [];
    });
    const voters = await loadVoters(voterIds);
    const serializedList = await Promise.all(
      broadcastDocs.map((doc) =>
        serializeBroadcast(
          doc as unknown as IBroadcast,
          currentUserId,
          mentorUser as Record<string, unknown> | null,
          mentorProfile as Record<string, unknown> | null,
          voters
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

    const activeMentorship = await Mentorship.findOne({
      mentorId,
      studentId,
      status: "active",
      isDeleted: { $ne: true },
    }).lean();

    if (!activeMentorship) {
      return { success: false, error: "Forbidden: Only active mentees can vote in this poll." };
    }

    if (broadcastDoc.poll.isClosed) {
      return { success: false, error: "This poll has ended and is closed for responses." };
    }

    const targetOption = broadcastDoc.poll.options.find((o) => o.id === optionId);
    if (!targetOption) {
      return { success: false, error: "Invalid option selected." };
    }

    const voteLockKey = `poll:${broadcastId}:${studentId}`;
    const lockToken = await acquireMentorLock(voteLockKey, studentId);
    if (!lockToken) {
      return { success: false, error: "Your vote is being processed. Please try again in a moment." };
    }

    try {
      const current = await Broadcast.findById(broadcastId).lean();
      if (!current?.poll) return { success: false, error: "Poll not found." };
      if (current.poll.isClosed) {
        return { success: false, error: "This poll has ended and is closed for responses." };
      }
      if (!current.poll.options.some((o) => o.id === optionId)) {
        return { success: false, error: "Invalid option selected." };
      }
      const existingVote = current.poll.votes.find((v) => String(v.studentId) === studentId);
      let updatedOptionIds: string[];
      if (!existingVote) {
        updatedOptionIds = [optionId];
      } else if (current.poll.allowMultipleAnswers) {
        updatedOptionIds = existingVote.optionIds.includes(optionId)
          ? existingVote.optionIds.filter((id) => id !== optionId)
          : [...existingVote.optionIds, optionId];
      } else {
        updatedOptionIds = existingVote.optionIds.includes(optionId) ? [] : [optionId];
      }
      const studentObjectId = new mongoose.Types.ObjectId(studentId);
      const result = await Broadcast.updateOne(
        { _id: broadcastId, "poll.isClosed": { $ne: true } },
        [
          {
            $set: {
              "poll.votes": {
                $concatArrays: [
                  {
                    $filter: {
                      input: "$poll.votes",
                      as: "v",
                      cond: { $ne: ["$$v.studentId", studentObjectId] },
                    },
                  },
                  updatedOptionIds.length
                    ? [{ studentId: studentObjectId, optionIds: updatedOptionIds, votedAt: new Date() }]
                    : [],
                ],
              },
            },
          },
        ]
      );
      if (!result.modifiedCount) {
        return { success: false, error: "This poll has ended and is closed for responses." };
      }
    } finally {
      await releaseMentorLock(voteLockKey, lockToken).catch(() => {});
    }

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

    await broadcastToMentorChannel(mentorId, "poll-updated", {
      broadcastId,
      poll: sharedBroadcast(serialized).poll,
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

    const closed = await Broadcast.updateOne(
      { _id: broadcastId, mentorId: auth.userId, "poll.isClosed": { $ne: true } },
      { $set: { "poll.isClosed": true } }
    );
    if (!closed.modifiedCount) {
      return { success: false, error: "This poll is already closed." };
    }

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
