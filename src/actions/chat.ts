"use server";

import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { verifySessionUser } from "@/lib/dal";
import { Message, SharedNote, IMessage } from "@/lib/models/Communication";
import { Mentorship } from "@/lib/models/Mentorship";
import { StudentProfile, MentorProfile } from "@/lib/models/User";
import {
  getOfficerBroadcastsForRecipient,
  type OfficerBroadcastItem,
} from "@/actions/governance";
import { isMentorRole, isStudentRole } from "@/lib/token-verify";
import { broadcastMessage } from "@/lib/pusher-server";
import { uploadChatAttachmentToCloudinary } from "@/lib/cloudinary";
import { isChatAttachmentUrl } from "@/lib/chat-attachments";
import {
  CHAT_MESSAGE_EDIT_WINDOW_MINUTES,
  isMessageWithinEditWindow,
} from "@/lib/chat-governance";

export interface ChatMessageItem {
  id: string;
  mentorshipId: string;
  senderId: string;
  senderRole: "student" | "mentor";
  content?: string;
  fileUrl?: string;
  fileName?: string;
  fileType?: string;
  fileSize?: number;
  createdAt: string; // ISO
  isUploading?: boolean;
  isEdited?: boolean;
  editedAt?: string;
  isDeleted?: boolean;
  deletedAt?: string;
}

export interface SharedNoteItem {
  id: string;
  mentorId: string;
  menteeId?: string | null;
  isAllMentees?: boolean;
  sessionId?: string | null;
  title: string;
  content: string;
  fileUrl?: string | null;
  fileName?: string | null;
  fileType?: string | null;
  fileSize?: number | null;
  createdAt: string; // ISO
}

export interface SendMessageOptions {
  fileAttachment?: {
    fileUrl: string;
    fileName: string;
    fileType: string;
    fileSize?: number;
  };
}

async function getAuthenticatedUser(): Promise<string | null> {
  const session = await verifySessionUser();
  if (!session) return null;
  if (!isStudentRole(session.role) && !isMentorRole(session.role)) {
    return null;
  }
  return session.userId;
}

export async function uploadChatAttachmentAction(
  mentorshipId: string,
  formData: FormData
): Promise<{
  success: boolean;
  fileUrl?: string;
  fileName?: string;
  fileType?: string;
  fileSize?: number;
  error?: string;
}> {
  try {
    await connectDB();
    const userId = await getAuthenticatedUser();
    if (!userId) {
      return { success: false, error: "Authentication required to upload files." };
    }

    if (!mongoose.Types.ObjectId.isValid(mentorshipId)) {
      return { success: false, error: "Invalid mentorship ID." };
    }

    const mentorship = await Mentorship.findById(mentorshipId).lean();
    if (!mentorship || mentorship.status !== "active" || mentorship.isDeleted) {
      return { success: false, error: "Active mentorship relationship required." };
    }

    const isStudent = String(mentorship.studentId) === userId;
    const isMentor = String(mentorship.mentorId) === userId;
    if (!isStudent && !isMentor) {
      return { success: false, error: "Forbidden: You are not a member of this mentorship." };
    }

    const file = formData.get("file") as File | null;
    if (!file) {
      return { success: false, error: "No file provided." };
    }

    const MAX_SIZE = 10 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
      return { success: false, error: "File exceeds 10MB size limit." };
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const uploadRes = await uploadChatAttachmentToCloudinary(buffer, file.name);

    if (!uploadRes.success || !uploadRes.data) {
      return { success: false, error: uploadRes.error || "Failed to upload file to Cloudinary." };
    }

    return {
      success: true,
      fileUrl: uploadRes.data.secure_url,
      fileName: file.name,
      fileType: file.type || uploadRes.data.format || "application/octet-stream",
      fileSize: uploadRes.data.bytes || file.size,
    };
  } catch (error) {
    console.error("uploadChatAttachmentAction error:", error);
    return {
      success: false,
      error: "An error occurred while uploading your attachment.",
    };
  }
}

export async function sendMessageAction(
  mentorshipId: string,
  content: string,
  options?: SendMessageOptions
): Promise<{
  success: boolean;
  message?: ChatMessageItem;
  error?: string;
}> {
  try {
    await connectDB();
    const userId = await getAuthenticatedUser();
    if (!userId) {
      return { success: false, error: "Authentication required to send messages." };
    }

    const trimmedContent = content?.trim() || "";
    const attachment = options?.fileAttachment;
    if (attachment) {
      const size = attachment.fileSize;
      if (
        !isChatAttachmentUrl(attachment.fileUrl || "") ||
        !attachment.fileName?.trim() ||
        attachment.fileName.length > 255 ||
        (attachment.fileType || "").length > 128 ||
        (size !== undefined && (!Number.isFinite(size) || size < 0 || size > 10 * 1024 * 1024))
      ) {
        return { success: false, error: "Invalid attachment. Upload the file through chat first." };
      }
    }
    const hasFile = Boolean(attachment?.fileUrl);

    if (!trimmedContent && !hasFile) {
      return { success: false, error: "Message must contain text or an attachment." };
    }

    if (!mongoose.Types.ObjectId.isValid(mentorshipId)) {
      return { success: false, error: "Invalid mentorship ID." };
    }

    const mentorship = await Mentorship.findById(mentorshipId).lean();
    if (!mentorship || mentorship.status !== "active" || mentorship.isDeleted) {
      return { success: false, error: "Active mentorship relationship required." };
    }

    const isStudent = String(mentorship.studentId) === userId;
    const isMentor = String(mentorship.mentorId) === userId;

    if (!isStudent && !isMentor) {
      return { success: false, error: "Forbidden: You are not a member of this mentorship." };
    }

    const senderRole: "student" | "mentor" = isMentor ? "mentor" : "student";

    const createPayload: Partial<IMessage> = {
      mentorshipId: new mongoose.Types.ObjectId(mentorshipId),
      senderId: new mongoose.Types.ObjectId(userId),
      senderRole,
      content: trimmedContent,
      fileUrl: options?.fileAttachment?.fileUrl || null,
      fileName: options?.fileAttachment?.fileName || null,
      fileType: options?.fileAttachment?.fileType || null,
      fileSize: options?.fileAttachment?.fileSize || null,
    };

    const newMessageDoc = await Message.create(createPayload);

    const serializedMessage: ChatMessageItem = {
      id: String(newMessageDoc._id),
      mentorshipId,
      senderId: userId,
      senderRole,
      content: newMessageDoc.content || "",
      fileUrl: newMessageDoc.fileUrl || undefined,
      fileName: newMessageDoc.fileName || undefined,
      fileType: newMessageDoc.fileType || undefined,
      fileSize: newMessageDoc.fileSize || undefined,
      createdAt: newMessageDoc.createdAt.toISOString(),
    };

    await broadcastMessage(mentorshipId, "new-message", serializedMessage);

    return {
      success: true,
      message: serializedMessage,
    };
  } catch (error) {
    console.error("sendMessageAction error:", error);
    return {
      success: false,
      error: "An error occurred while transmitting your message.",
    };
  }
}

export async function fetchMessagesAction(
  mentorshipId: string,
  limit = 50,
  before?: string
): Promise<{
  success: boolean;
  messages?: ChatMessageItem[];
  hasMore?: boolean;
  nextCursor?: string;
  error?: string;
}> {
  try {
    await connectDB();
    const userId = await getAuthenticatedUser();
    if (!userId) {
      return { success: false, error: "Authentication required." };
    }

    if (!mongoose.Types.ObjectId.isValid(mentorshipId)) {
      return { success: false, error: "Invalid mentorship ID." };
    }

    const mentorship = await Mentorship.findById(mentorshipId).lean();
    if (!mentorship || mentorship.status !== "active" || mentorship.isDeleted) {
      return { success: false, error: "Active mentorship not found." };
    }

    const isParticipant =
      String(mentorship.studentId) === userId || String(mentorship.mentorId) === userId;
    if (!isParticipant) {
      return { success: false, error: "Forbidden." };
    }

    const safeLimit = Math.max(1, Math.min(200, Math.floor(Number(limit) || 100)));
    const mentorshipObjectId = new mongoose.Types.ObjectId(mentorshipId);
    const filter: {
      mentorshipId: mongoose.Types.ObjectId;
      $or?: Array<Record<string, unknown>>;
    } = { mentorshipId: mentorshipObjectId };
    if (before) {
      if (!mongoose.Types.ObjectId.isValid(before)) {
        return { success: false, error: "Invalid message cursor." };
      }
      const cursor = await Message.findOne({
        _id: before,
        mentorshipId: mentorshipObjectId,
      })
        .select("createdAt")
        .lean();
      if (!cursor) return { success: false, error: "Invalid message cursor." };
      filter.$or = [
        { createdAt: { $lt: cursor.createdAt } },
        { createdAt: cursor.createdAt, _id: { $lt: cursor._id } },
      ];
    }
    const fetched = await Message.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .limit(safeLimit + 1)
      .lean();
    const hasMore = fetched.length > safeLimit;
    const rawMessages = fetched.slice(0, safeLimit);

    const chronological: ChatMessageItem[] = rawMessages.reverse().map((m) => ({
      id: String(m._id),
      mentorshipId: String(m.mentorshipId),
      senderId: String(m.senderId),
      senderRole: m.senderRole,
      content: m.content || "",
      fileUrl: m.fileUrl || undefined,
      fileName: m.fileName || undefined,
      fileType: m.fileType || undefined,
      fileSize: m.fileSize || undefined,
      createdAt: m.createdAt ? new Date(m.createdAt).toISOString() : new Date().toISOString(),
      isEdited: Boolean(m.isEdited),
      editedAt: m.editedAt ? new Date(m.editedAt).toISOString() : undefined,
      isDeleted: Boolean(m.isDeleted),
      deletedAt: m.deletedAt ? new Date(m.deletedAt).toISOString() : undefined,
    }));

    return {
      success: true,
      messages: chronological,
      hasMore,
      nextCursor: hasMore && chronological.length ? chronological[0].id : undefined,
    };
  } catch (error) {
    console.error("fetchMessagesAction error:", error);
    return { success: false, error: "Failed to load message history." };
  }
}

export async function editMessageAction(
  messageId: string,
  newContent: string
): Promise<{ success: boolean; message?: ChatMessageItem; error?: string }> {
  try {
    await connectDB();
    const userId = await getAuthenticatedUser();
    if (!userId) {
      return { success: false, error: "Authentication required to edit messages." };
    }

    if (!messageId || !mongoose.Types.ObjectId.isValid(messageId)) {
      return { success: false, error: "Invalid message ID." };
    }

    const message = await Message.findById(messageId);
    if (!message) {
      return { success: false, error: "Message not found." };
    }

    if (String(message.senderId) !== userId) {
      return { success: false, error: "Forbidden: You can only edit your own messages." };
    }

    if (message.isDeleted) {
      return { success: false, error: "Cannot edit a deleted message." };
    }

    if (message.fileUrl) {
      return {
        success: false,
        error: "Media attachments cannot be edited. You can delete the message instead.",
      };
    }

    if (!isMessageWithinEditWindow(message.createdAt)) {
      return {
        success: false,
        error: `Messages can only be edited within ${CHAT_MESSAGE_EDIT_WINDOW_MINUTES} minutes of sending.`,
      };
    }

    const trimmed = newContent.trim();
    if (!trimmed) {
      return {
        success: false,
        error: "Message content cannot be empty. Use delete instead.",
      };
    }

    message.content = trimmed;
    message.isEdited = true;
    message.editedAt = new Date();
    await message.save();

    const serialized: ChatMessageItem = {
      id: String(message._id),
      mentorshipId: String(message.mentorshipId),
      senderId: String(message.senderId),
      senderRole: message.senderRole,
      content: message.content,
      createdAt: message.createdAt.toISOString(),
      isEdited: true,
      editedAt: message.editedAt.toISOString(),
      isDeleted: false,
    };

    await broadcastMessage(String(message.mentorshipId), "message-edited", {
      messageId: String(message._id),
      mentorshipId: String(message.mentorshipId),
      content: serialized.content,
      isEdited: true,
      editedAt: serialized.editedAt,
    });

    return { success: true, message: serialized };
  } catch (error) {
    console.error("editMessageAction error:", error);
    return { success: false, error: "Failed to edit message." };
  }
}

export async function deleteMessageAction(
  messageId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    await connectDB();
    const userId = await getAuthenticatedUser();
    if (!userId) {
      return { success: false, error: "Authentication required to delete messages." };
    }

    if (!messageId || !mongoose.Types.ObjectId.isValid(messageId)) {
      return { success: false, error: "Invalid message ID." };
    }

    const message = await Message.findById(messageId);
    if (!message) {
      return { success: false, error: "Message not found." };
    }

    if (String(message.senderId) !== userId) {
      return { success: false, error: "Forbidden: You can only delete your own messages." };
    }

    if (message.isDeleted) {
      return { success: false, error: "Message is already deleted." };
    }

    message.isDeleted = true;
    message.deletedAt = new Date();
    message.content = "";
    message.fileUrl = null;
    message.fileName = null;
    message.fileType = null;
    message.fileSize = null;
    await message.save();

    await broadcastMessage(String(message.mentorshipId), "message-deleted", {
      messageId: String(message._id),
      mentorshipId: String(message.mentorshipId),
      isDeleted: true,
      deletedAt: message.deletedAt.toISOString(),
    });

    return { success: true };
  } catch (error) {
    console.error("deleteMessageAction error:", error);
    return { success: false, error: "Failed to delete message." };
  }
}

export async function uploadSessionAttachmentAction(
  formData: FormData
): Promise<{
  success: boolean;
  fileUrl?: string;
  fileName?: string;
  fileType?: string;
  fileSize?: number;
  error?: string;
}> {
  try {
    await connectDB();
    const session = await verifySessionUser();
    if (!session) {
      return { success: false, error: "Authentication required to upload files." };
    }
    if (!isMentorRole(session.role) || !session.isVerified || session.verificationStatus !== "verified") {
      return { success: false, error: "Forbidden: Only verified mentors can upload session attachments." };
    }

    const file = formData.get("file") as File | null;
    if (!file) {
      return { success: false, error: "No file provided." };
    }

    const MAX_SIZE = 10 * 1024 * 1024; // 10MB
    if (file.size > MAX_SIZE) {
      return { success: false, error: "File exceeds 10MB size limit." };
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const uploadRes = await uploadChatAttachmentToCloudinary(buffer, file.name);

    if (!uploadRes.success || !uploadRes.data) {
      return {
        success: false,
        error: uploadRes.error || "Failed to upload file to Cloudinary.",
      };
    }

    return {
      success: true,
      fileUrl: uploadRes.data.secure_url,
      fileName: file.name,
      fileType: file.type || "application/octet-stream",
      fileSize: uploadRes.data.bytes || file.size,
    };
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : "Upload error";
    console.error("uploadSessionAttachmentAction error:", errMsg);
    return { success: false, error: errMsg };
  }
}

export async function fetchSharedNotesAction(
  mentorId: string,
  mentorshipStartDate: string
): Promise<{
  success: boolean;
  notes?: SharedNoteItem[];
  error?: string;
}> {
  try {
    await connectDB();
    const userId = await getAuthenticatedUser();
    if (!userId) {
      return { success: false, error: "Authentication required." };
    }

    if (!mongoose.Types.ObjectId.isValid(mentorId)) {
      return { success: false, error: "Invalid mentor identifier." };
    }

    const startDate = new Date(mentorshipStartDate);
    if (isNaN(startDate.getTime())) {
      return { success: false, error: "Invalid mentorship start date." };
    }

    let effectiveStartDate = startDate;
    if (userId !== mentorId) {
      const mentorship = await Mentorship.findOne({
        mentorId: new mongoose.Types.ObjectId(mentorId),
        studentId: new mongoose.Types.ObjectId(userId),
        status: { $in: ["active", "completed"] },
      })
        .select("startDate")
        .lean();

      if (!mentorship) {
        return { success: false, error: "Forbidden: You do not have access to this mentor's shared notes." };
      }
      if (mentorship.startDate && mentorship.startDate > effectiveStartDate) {
        effectiveStartDate = mentorship.startDate;
      }
    }

    const rawNotes = await SharedNote.find({
      mentorId: new mongoose.Types.ObjectId(mentorId),
      createdAt: { $gte: effectiveStartDate },
      ...(userId === mentorId
        ? {}
        : {
            $or: [
              { menteeId: new mongoose.Types.ObjectId(userId) },
              { isAllMentees: true },
            ],
          }),
    })
      .sort({ createdAt: -1 })
      .lean();

    const notes: SharedNoteItem[] = rawNotes.map((n) => ({
      id: String(n._id),
      mentorId: String(n.mentorId),
      menteeId: n.menteeId ? String(n.menteeId) : null,
      isAllMentees: Boolean(n.isAllMentees),
      sessionId: n.sessionId ? String(n.sessionId) : null,
      title: n.title,
      content: n.content,
      fileUrl: n.fileUrl || null,
      fileName: n.fileName || null,
      fileType: n.fileType || null,
      fileSize: n.fileSize || null,
      createdAt: n.createdAt.toISOString(),
    }));

    return {
      success: true,
      notes,
    };
  } catch (error) {
    console.error("fetchSharedNotesAction error:", error);
    return { success: false, error: "Failed to retrieve shared notes." };
  }
}

export async function createSharedNoteAction(
  title: string,
  content: string,
  options?: {
    menteeId?: string | null;
    isAllMentees?: boolean;
    sessionId?: string | null;
    fileUrl?: string | null;
    fileName?: string | null;
    fileType?: string | null;
    fileSize?: number | null;
  }
): Promise<{
  success: boolean;
  note?: SharedNoteItem;
  error?: string;
}> {
  try {
    await connectDB();
    const session = await verifySessionUser();
    if (!session) {
      return { success: false, error: "Authentication required." };
    }
    if (!isMentorRole(session.role) || !session.isVerified || session.verificationStatus !== "verified") {
      return { success: false, error: "Forbidden: Only verified mentors can author shared guidance notes." };
    }
    const userId = session.userId;

    if (options?.fileUrl && !isChatAttachmentUrl(options.fileUrl)) {
      return { success: false, error: "Invalid attachment. Upload the file first." };
    }
    if (options?.menteeId && options?.isAllMentees) {
      return { success: false, error: "Pick one mentee or all mentees, not both." };
    }
    if (!options?.menteeId && !options?.isAllMentees) {
      return { success: false, error: "Pick who this note is for." };
    }
    if (options?.menteeId && !mongoose.Types.ObjectId.isValid(options.menteeId)) {
      return { success: false, error: "Invalid mentee identifier." };
    }
    if (options?.sessionId && !mongoose.Types.ObjectId.isValid(options.sessionId)) {
      return { success: false, error: "Invalid session identifier." };
    }
    if (options?.menteeId) {
      const activeMentorship = await Mentorship.findOne({
        mentorId: new mongoose.Types.ObjectId(userId),
        studentId: new mongoose.Types.ObjectId(options.menteeId),
        status: "active",
      }).lean();
      if (!activeMentorship) {
        return { success: false, error: "Forbidden: Selected mentee is not in your active cohort." };
      }
    }

    if (!title?.trim() && !options?.fileName) {
      return { success: false, error: "Title or attached file is required." };
    }

    const noteTitle = title?.trim() || options?.fileName || "Shared Resource";
    const noteContent = content?.trim() || "";

    const newNote = await SharedNote.create({
      mentorId: new mongoose.Types.ObjectId(userId),
      menteeId: options?.menteeId ? new mongoose.Types.ObjectId(options.menteeId) : null,
      isAllMentees: Boolean(options?.isAllMentees),
      sessionId: options?.sessionId ? new mongoose.Types.ObjectId(options.sessionId) : null,
      title: noteTitle,
      content: noteContent,
      fileUrl: options?.fileUrl || null,
      fileName: options?.fileName || null,
      fileType: options?.fileType || null,
      fileSize: options?.fileSize || null,
    });

    return {
      success: true,
      note: {
        id: String(newNote._id),
        mentorId: userId,
        menteeId: newNote.menteeId ? String(newNote.menteeId) : null,
        isAllMentees: Boolean(newNote.isAllMentees),
        sessionId: newNote.sessionId ? String(newNote.sessionId) : null,
        title: newNote.title,
        content: newNote.content,
        fileUrl: newNote.fileUrl || null,
        fileName: newNote.fileName || null,
        fileType: newNote.fileType || null,
        fileSize: newNote.fileSize || null,
        createdAt: newNote.createdAt.toISOString(),
      },
    };
  } catch (error) {
    console.error("createSharedNoteAction error:", error);
    return { success: false, error: "Failed to create note." };
  }
}

export interface DrawerMentorMenteeItem {
  mentorshipId: string;
  studentId: string;
  name: string;
  major: string;
  avatarUrl?: string;
  lastMessage?: string;
  lastMessageTime?: string;
}

export interface DrawerStudentMentorshipItem {
  mentorshipId: string;
  mentor: {
    id: string;
    name: string;
    company: string;
    role: string;
    avatarUrl?: string;
  };
  initialMessages: ChatMessageItem[];
}

export type ChatDrawerDataResponse =
  | {
      success: true;
      role: "mentor";
      currentUserId: string;
      mentees: DrawerMentorMenteeItem[];
      officerBroadcasts: OfficerBroadcastItem[];
    }
  | {
      success: true;
      role: "student";
      currentUserId: string;
      mentorships: DrawerStudentMentorshipItem[];
      officerBroadcasts: OfficerBroadcastItem[];
    }
  | {
      success: false;
      error: string;
    };

export async function loadChatDrawerDataAction(options?: {
  mentorId?: string;
  mentorshipId?: string;
}): Promise<ChatDrawerDataResponse> {
  try {
    await connectDB();
    const session = await verifySessionUser();
    if (!session) {
      return { success: false, error: "Authentication required." };
    }

    const userId = session.userId;
    const broadcastsRes = await getOfficerBroadcastsForRecipient();
    const officerBroadcasts = broadcastsRes.broadcasts || [];

    if (isMentorRole(session.role)) {
      const activeMentorships = await Mentorship.find({
        mentorId: userId,
        status: "active",
        isDeleted: { $ne: true },
      })
        .populate("studentId", "name studentProfile")
        .lean();

      const studentUserIds = activeMentorships
        .map((m) => {
          const studentUser = (m.studentId as unknown as Record<string, unknown>) || {};
          return studentUser._id ? String(studentUser._id) : null;
        })
        .filter(Boolean) as string[];

      const studentProfiles =
        studentUserIds.length > 0
          ? await StudentProfile.find({ userId: { $in: studentUserIds } })
              .select("userId avatarUrl major")
              .lean()
          : [];
      const profileMap = new Map(studentProfiles.map((p) => [String(p.userId), p]));

      const mentees: DrawerMentorMenteeItem[] = await Promise.all(
        activeMentorships.map(async (m) => {
          const studentUser = (m.studentId as unknown as Record<string, unknown>) || {};
          const studentUserId = studentUser._id ? String(studentUser._id) : "";

          let avatarUrl: string | undefined;
          let major = "";

          if (studentUserId) {
            const sp = profileMap.get(studentUserId);
            if (sp) {
              avatarUrl = sp.avatarUrl;
              major = sp.major || major;
            } else {
              const embeddedSp = (studentUser.studentProfile || {}) as Record<string, unknown>;
              avatarUrl = embeddedSp.avatarUrl as string | undefined;
              major = (embeddedSp.major as string) || major;
            }
          }

          const lastMsg = await Message.findOne({ mentorshipId: m._id })
            .sort({ createdAt: -1 })
            .lean();

          return {
            mentorshipId: String(m._id),
            studentId: studentUserId,
            name: (studentUser.name as string) || "Student Mentee",
            major,
            avatarUrl,
            lastMessage: lastMsg?.isDeleted
              ? "This message was deleted"
              : lastMsg?.content
              ? lastMsg.content
              : lastMsg?.fileUrl
              ? "Sent an attachment"
              : "Conversation active",
            lastMessageTime: lastMsg
              ? new Date(lastMsg.createdAt).toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                })
              : undefined,
          };
        })
      );

      return {
        success: true,
        role: "mentor",
        currentUserId: userId,
        mentees,
        officerBroadcasts,
      };
    }

    if (isStudentRole(session.role)) {
      const activeMentorships = await Mentorship.find({
        studentId: userId,
        status: "active",
        isDeleted: { $ne: true },
      })
        .populate("mentorId", "name mentorProfile")
        .sort({ startDate: -1 })
        .lean();

      const mentorIds = activeMentorships
        .map((m) => {
          const mentorUser = (m.mentorId as unknown as Record<string, unknown>) || {};
          return mentorUser._id ? String(mentorUser._id) : null;
        })
        .filter(Boolean) as string[];

      const standaloneProfiles =
        mentorIds.length > 0
          ? await MentorProfile.find({ userId: { $in: mentorIds } })
              .select("userId company jobTitle avatarUrl")
              .lean()
          : [];
      const profileMap = new Map(standaloneProfiles.map((p) => [String(p.userId), p]));

      const mentorships: DrawerStudentMentorshipItem[] = await Promise.all(
        activeMentorships.map(async (m, idx) => {
          const mentorUser = (m.mentorId as unknown as Record<string, unknown>) || {};
          const mentorIdStr = mentorUser._id ? String(mentorUser._id) : "";
          const standalone = mentorIdStr ? profileMap.get(mentorIdStr) : undefined;
          const embedded = (mentorUser.mentorProfile || {}) as Record<string, unknown>;

          const isInitialTarget =
            (options?.mentorshipId && String(m._id) === options.mentorshipId) ||
            (options?.mentorId && mentorIdStr === options.mentorId) ||
            (!options?.mentorshipId && !options?.mentorId && idx === 0);

          let initialMessages: ChatMessageItem[] = [];
          if (isInitialTarget) {
            const rawMsgs = (
              await Message.find({ mentorshipId: m._id })
                .sort({ createdAt: -1, _id: -1 })
                .limit(100)
                .lean()
            ).reverse();

            initialMessages = rawMsgs.map((msg) => ({
              id: String(msg._id),
              mentorshipId: String(msg.mentorshipId),
              senderId: String(msg.senderId),
              senderRole: msg.senderRole as "student" | "mentor",
              content: msg.isDeleted ? "" : msg.content,
              fileUrl: msg.isDeleted ? undefined : msg.fileUrl || undefined,
              fileName: msg.isDeleted ? undefined : msg.fileName || undefined,
              fileType: msg.isDeleted ? undefined : msg.fileType || undefined,
              fileSize: msg.isDeleted ? undefined : msg.fileSize || undefined,
              createdAt: msg.createdAt
                ? new Date(msg.createdAt).toISOString()
                : new Date().toISOString(),
              isEdited: Boolean(msg.isEdited),
              editedAt: msg.editedAt ? new Date(msg.editedAt).toISOString() : undefined,
              isDeleted: Boolean(msg.isDeleted),
              deletedAt: msg.deletedAt ? new Date(msg.deletedAt).toISOString() : undefined,
            }));
          }

          return {
            mentorshipId: String(m._id),
            mentor: {
              id: mentorIdStr,
              name: (mentorUser.name as string) || "Alumni Mentor",
              company: standalone?.company || (embedded.company as string) || "",
              role: standalone?.jobTitle || (embedded.jobTitle as string) || "",
              avatarUrl:
                standalone?.avatarUrl ||
                (embedded.avatarUrl as string | undefined),
            },
            initialMessages,
          };
        })
      );

      return {
        success: true,
        role: "student",
        currentUserId: userId,
        mentorships,
        officerBroadcasts,
      };
    }

    return { success: false, error: "Chat is restricted to active mentors and students." };
  } catch (err) {
    console.error("loadChatDrawerDataAction error:", err);
    return { success: false, error: "Unable to load messages right now." };
  }
}
