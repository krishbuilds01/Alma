"use server";

import mongoose from "mongoose";
import { after } from "next/server";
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
import {
  CHAT_MESSAGE_EDIT_WINDOW_MINUTES,
  isMessageWithinEditWindow,
} from "@/lib/chat-governance";

function scheduleChatBroadcast(task: () => Promise<unknown>): void {
  try {
    after(async () => {
      try {
        await task();
      } catch (err) {
        console.error("[Pusher] Deferred broadcast failed:", err);
      }
    });
  } catch {
    void task().catch(() => {});
  }
}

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

// Client-supplied attachment URLs must point at our own Cloudinary cloud's chat folder
// (uploads return secure_url under alma_chat_attachments/). No cloud configured = no check.
function isOwnChatAttachmentUrl(fileUrl: string): boolean {
  const cloudName =
    process.env.CLOUDINARY_CLOUD_NAME ||
    process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME ||
    process.env.CLOUDINARY_URL?.split("@").pop();
  if (!cloudName) return true;
  try {
    const parsed = new URL(fileUrl);
    return (
      parsed.protocol === "https:" &&
      parsed.hostname === "res.cloudinary.com" &&
      parsed.pathname.startsWith(`/${cloudName}/`) &&
      /\/upload\/(?:v\d+\/)?alma_chat_attachments\//.test(parsed.pathname)
    );
  } catch {
    return false;
  }
}

async function getAuthenticatedUser(): Promise<string | null> {
  const session = await verifySessionUser();
  if (!session) return null;
  if (!isStudentRole(session.role) && !isMentorRole(session.role)) {
    return null;
  }
  return session.userId;
}

/**
 * Uploads a file attachment to Cloudinary for a verified mentorship conversation.
 * Max file size: 10MB.
 */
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

    // Verify caller is active student or mentor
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

    // Size limit: 10MB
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

/**
 * Sends a real-time message inside a verified bilateral mentorship.
 * Enforces database persistence + real-time Pusher broadcasting.
 */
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
    const hasFile = Boolean(options?.fileAttachment?.fileUrl);

    if (!trimmedContent && !hasFile) {
      return { success: false, error: "Message must contain text or an attachment." };
    }
    if (hasFile && !isOwnChatAttachmentUrl(options!.fileAttachment!.fileUrl)) {
      return { success: false, error: "Invalid attachment URL." };
    }

    if (!mongoose.Types.ObjectId.isValid(mentorshipId)) {
      return { success: false, error: "Invalid mentorship ID." };
    }

    // Verify caller is active student or mentor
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

    // 1. Persist to MongoDB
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

    // 2. Dispatch Pusher WebSocket broadcast off the sender's critical path
    scheduleChatBroadcast(() =>
      broadcastMessage(mentorshipId, "new-message", serializedMessage)
    );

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

/**
 * Fetches message history using the compound index { mentorshipId: 1, createdAt: -1 }.
 */
export async function fetchMessagesAction(
  mentorshipId: string,
  limit = 50
): Promise<{
  success: boolean;
  messages?: ChatMessageItem[];
  error?: string;
}> {
  try {
    const userId = await getAuthenticatedUser();
    if (!userId) {
      return { success: false, error: "Authentication required." };
    }

    if (!mongoose.Types.ObjectId.isValid(mentorshipId)) {
      return { success: false, error: "Invalid mentorship ID." };
    }

    await connectDB();

    const mentorship = await Mentorship.findById(mentorshipId)
      .select("studentId mentorId status isDeleted")
      .lean();
    if (!mentorship || mentorship.status !== "active" || mentorship.isDeleted) {
      return { success: false, error: "Active mentorship not found." };
    }

    const isParticipant =
      String(mentorship.studentId) === userId || String(mentorship.mentorId) === userId;
    if (!isParticipant) {
      return { success: false, error: "Forbidden." };
    }

    // High performance index-backed query (bounded limit)
    const safeLimit = Math.max(1, Math.min(200, Math.floor(Number(limit) || 100)));
    const rawMessages = await Message.find({ mentorshipId: new mongoose.Types.ObjectId(mentorshipId) })
      .sort({ createdAt: -1 })
      .limit(safeLimit)
      .lean();

    // Reverse to chronological order for client UI display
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
    };
  } catch (error) {
    console.error("fetchMessagesAction error:", error);
    return { success: false, error: "Failed to load message history." };
  }
}

/**
 * Edit Message Action:
 * - Text messages only (media attachments cannot be edited).
 * - Only author can edit within a 15-minute window from send time.
 * - Broadcasts real-time "message-edited" Pusher event.
 */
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

    // Only the original author can edit
    if (String(message.senderId) !== userId) {
      return { success: false, error: "Forbidden: You can only edit your own messages." };
    }

    // Deleted messages cannot be edited
    if (message.isDeleted) {
      return { success: false, error: "Cannot edit a deleted message." };
    }

    // Files/photos cannot be edited (WebSite rule)
    if (message.fileUrl) {
      return {
        success: false,
        error: "Media attachments cannot be edited. You can delete the message instead.",
      };
    }

    // Configurable Edit Window Ceiling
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

    // Broadcast in-place update via Pusher off the critical path
    const editBroadcastMentorshipId = String(message.mentorshipId);
    scheduleChatBroadcast(() =>
      broadcastMessage(editBroadcastMentorshipId, "message-edited", {
        messageId: String(message._id),
        mentorshipId: editBroadcastMentorshipId,
        content: serialized.content,
        isEdited: true,
        editedAt: serialized.editedAt,
      })
    );

    return { success: true, message: serialized };
  } catch (error) {
    console.error("editMessageAction error:", error);
    return { success: false, error: "Failed to edit message." };
  }
}

/**
 * Delete Message Action ("Delete for Everyone"):
 * - Author wipes content and marks message as deleted.
 * - Preserves sequence and timestamp with "You deleted this message" tombstone.
 * - Broadcasts real-time "message-deleted" Pusher event.
 */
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

    // Only the original author can delete
    if (String(message.senderId) !== userId) {
      return { success: false, error: "Forbidden: You can only delete your own messages." };
    }

    if (message.isDeleted) {
      return { success: false, error: "Message is already deleted." };
    }

    // Wipe sensitive payload data
    message.isDeleted = true;
    message.deletedAt = new Date();
    message.content = "";
    message.fileUrl = null;
    message.fileName = null;
    message.fileType = null;
    message.fileSize = null;
    await message.save();

    // Broadcast in-place tombstone update via Pusher off the critical path
    const deleteBroadcastMentorshipId = String(message.mentorshipId);
    const deletedAtIso = message.deletedAt.toISOString();
    scheduleChatBroadcast(() =>
      broadcastMessage(deleteBroadcastMentorshipId, "message-deleted", {
        messageId: String(message._id),
        mentorshipId: deleteBroadcastMentorshipId,
        isDeleted: true,
        deletedAt: deletedAtIso,
      })
    );

    return { success: true };
  } catch (error) {
    console.error("deleteMessageAction error:", error);
    return { success: false, error: "Failed to delete message." };
  }
}

/**
 * Uploads a file attachment for a session note or shared workspace note to Cloudinary.
 * Supported files: PDF, DOC, PPT, XLS, images, code/text files, ZIP (up to 10MB).
 */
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

/**
 * Step 3: Shared Notes Feed with strict Mentorship.startDate filter and recipient scoping.
 * Strictly excludes any notes created prior to the student's mentorship pairing date.
 * If a note was created for a specific mentee (1-on-1), only that mentee can view it.
 * If a note was created for all mentees (cohort), all mentees of this mentor can view it.
 */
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

    // Verify caller is the mentor OR has a legitimate mentorship with this mentor, and anchor to DB startDate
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

    // Validation Check: Strictly filter out any notes created before Mentorship.startDate
    // and isolate 1-on-1 notes vs cohort notes
    const rawNotes = await SharedNote.find({
      mentorId: new mongoose.Types.ObjectId(mentorId),
      createdAt: { $gte: effectiveStartDate },
      $or: [
        { menteeId: new mongoose.Types.ObjectId(userId) },
        { isAllMentees: true },
        { menteeId: null, isAllMentees: { $ne: false } },
        { menteeId: { $exists: false } },
      ],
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

/**
 * Creates a shared guidance note authored by the mentor.
 */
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

    if (options?.menteeId && mongoose.Types.ObjectId.isValid(options.menteeId)) {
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
    if (options?.fileUrl && !isOwnChatAttachmentUrl(options.fileUrl)) {
      return { success: false, error: "Invalid attachment URL." };
    }

    const noteTitle = title?.trim() || options?.fileName || "Shared Resource";
    const noteContent = content?.trim() || "";

    const newNote = await SharedNote.create({
      mentorId: new mongoose.Types.ObjectId(userId),
      menteeId:
        options?.menteeId && mongoose.Types.ObjectId.isValid(options.menteeId)
          ? new mongoose.Types.ObjectId(options.menteeId)
          : null,
      isAllMentees: Boolean(options?.isAllMentees),
      sessionId:
        options?.sessionId && mongoose.Types.ObjectId.isValid(options.sessionId)
          ? new mongoose.Types.ObjectId(options.sessionId)
          : null,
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
      initialSelectedMessages?: ChatMessageItem[];
      initialSelectedMessagesMentorshipId?: string;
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

/**
 * Loads live conversations & officer announcements for the right-side half-screen Chat Drawer.
 * Enforces Invariant 2: student payloads strictly omit alumni email/phone/address.
 */
export async function loadChatDrawerDataAction(options?: {
  menteeId?: string;
  mentorId?: string;
  mentorshipId?: string;
}): Promise<ChatDrawerDataResponse> {
  try {
    const session = await verifySessionUser();
    if (!session) {
      return { success: false, error: "Authentication required." };
    }

    await connectDB();
    const userId = session.userId;

    if (isMentorRole(session.role)) {
      const [broadcastsRes, activeMentorships] = await Promise.all([
        getOfficerBroadcastsForRecipient().catch(() => ({
          success: false,
          broadcasts: [] as OfficerBroadcastItem[],
        })),
        Mentorship.find({
          mentorId: userId,
          status: "active",
          isDeleted: { $ne: true },
        })
          .populate("studentId", "name studentProfile")
          .lean(),
      ]);
      const officerBroadcasts = broadcastsRes.broadcasts || [];

      const studentUserIds = activeMentorships
        .map((m) => {
          const studentUser = (m.studentId as unknown as Record<string, unknown>) || {};
          return studentUser._id ? String(studentUser._id) : null;
        })
        .filter(Boolean) as string[];
      const mentorshipObjectIds = activeMentorships.map((m) => m._id);

      const initialTargetMentorship =
        (options?.mentorshipId
          ? activeMentorships.find((m) => String(m._id) === options.mentorshipId)
          : undefined) ||
        (options?.menteeId
          ? activeMentorships.find((m) => {
              const studentUser = (m.studentId as unknown as Record<string, unknown>) || {};
              return String(studentUser._id || m.studentId) === options.menteeId;
            })
          : undefined) ||
        activeMentorships[0];

      const [studentProfiles, latestMessages, rawInitialMessages] = await Promise.all([
        studentUserIds.length > 0
          ? StudentProfile.find({ userId: { $in: studentUserIds } })
              .select("userId avatarUrl major")
              .lean()
          : Promise.resolve([]),
        mentorshipObjectIds.length > 0
          ? Message.aggregate<{
              _id: unknown;
              content?: string;
              fileUrl?: string;
              isDeleted?: boolean;
              createdAt: Date;
            }>([
              { $match: { mentorshipId: { $in: mentorshipObjectIds } } },
              { $sort: { createdAt: -1 } },
              {
                $group: {
                  _id: "$mentorshipId",
                  content: { $first: "$content" },
                  fileUrl: { $first: "$fileUrl" },
                  isDeleted: { $first: "$isDeleted" },
                  createdAt: { $first: "$createdAt" },
                },
              },
            ])
          : Promise.resolve([]),
        initialTargetMentorship
          ? Message.find({ mentorshipId: initialTargetMentorship._id })
              .sort({ createdAt: -1 })
              .limit(50)
              .lean()
          : Promise.resolve([]),
      ]);

      const profileMap = new Map(studentProfiles.map((p) => [String(p.userId), p]));
      const lastMsgMap = new Map(latestMessages.map((msg) => [String(msg._id), msg]));

      const mentees: DrawerMentorMenteeItem[] = activeMentorships.map((m) => {
        const studentUser = (m.studentId as unknown as Record<string, unknown>) || {};
        const studentUserId = studentUser._id ? String(studentUser._id) : "";

        let avatarUrl: string | undefined;
        let major = "Undergraduate Student";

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

        const lastMsg = lastMsgMap.get(String(m._id));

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
      });

      const initialSelectedMessages: ChatMessageItem[] = rawInitialMessages
        .reverse()
        .map((msg) => ({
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

      return {
        success: true,
        role: "mentor",
        currentUserId: userId,
        mentees,
        initialSelectedMessages,
        initialSelectedMessagesMentorshipId: initialTargetMentorship
          ? String(initialTargetMentorship._id)
          : undefined,
        officerBroadcasts,
      };
    }

    if (isStudentRole(session.role)) {
      const [broadcastsRes, activeMentorships] = await Promise.all([
        getOfficerBroadcastsForRecipient().catch(() => ({
          success: false,
          broadcasts: [] as OfficerBroadcastItem[],
        })),
        Mentorship.find({
          studentId: userId,
          status: "active",
          isDeleted: { $ne: true },
        })
          .populate("mentorId", "name mentorProfile")
          .sort({ startDate: -1 })
          .lean(),
      ]);
      const officerBroadcasts = broadcastsRes.broadcasts || [];

      const mentorIds = activeMentorships
        .map((m) => {
          const mentorUser = (m.mentorId as unknown as Record<string, unknown>) || {};
          return mentorUser._id ? String(mentorUser._id) : null;
        })
        .filter(Boolean) as string[];

      const [standaloneProfiles, rawMessagesPerMentorship] = await Promise.all([
        mentorIds.length > 0
          ? MentorProfile.find({ userId: { $in: mentorIds } })
              .select("userId company jobTitle avatarUrl")
              .lean()
          : Promise.resolve([]),
        Promise.all(
          activeMentorships.map((m) =>
            Message.find({ mentorshipId: m._id })
              .sort({ createdAt: -1 })
              .limit(50)
              .lean()
          )
        ),
      ]);
      const profileMap = new Map(standaloneProfiles.map((p) => [String(p.userId), p]));
      const serializeStudentMessages = (
        rawMessages: (typeof rawMessagesPerMentorship)[number]
      ): ChatMessageItem[] =>
        rawMessages.reverse().map((msg) => ({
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

      const mentorships: DrawerStudentMentorshipItem[] = activeMentorships.map((m, idx) => {
        const mentorUser = (m.mentorId as unknown as Record<string, unknown>) || {};
        const mentorIdStr = mentorUser._id ? String(mentorUser._id) : "";
        const standalone = mentorIdStr ? profileMap.get(mentorIdStr) : undefined;
        const embedded = (mentorUser.mentorProfile || {}) as Record<string, unknown>;

        return {
          mentorshipId: String(m._id),
          mentor: {
            id: mentorIdStr,
            name: (mentorUser.name as string) || "Alumni Mentor",
            company:
              standalone?.company ||
              (embedded.company as string) ||
              "Partner Organization",
            role:
              standalone?.jobTitle ||
              (embedded.jobTitle as string) ||
              "Alumni Mentor",
            avatarUrl:
              standalone?.avatarUrl ||
              (embedded.avatarUrl as string | undefined),
          },
          initialMessages: serializeStudentMessages(rawMessagesPerMentorship[idx] || []),
        };
      });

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
