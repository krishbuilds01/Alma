import React from "react";
import { redirect, notFound } from "next/navigation";
import mongoose from "mongoose";
import { verifySessionUser } from "@/lib/dal";
import { isStudentRole } from "@/lib/token-verify";
import { connectDB } from "@/lib/db";
import { Mentorship } from "@/lib/models/Mentorship";
import { Message } from "@/lib/models/Communication";
import { User, MentorProfile } from "@/lib/models/User";
import { getOfficerBroadcastsForRecipient } from "@/actions/governance";
import { StudentChatView } from "./_components/student-chat-view";

export const metadata = {
  title: "Chat with Mentor | Alma",
  description: "Real-time communication with your verified alumni mentor.",
};

interface StudentChatPageProps {
  params: Promise<{
    mentorId: string;
  }>;
}

export default async function StudentChatPage({ params }: StudentChatPageProps) {
  const { mentorId } = await params;
  if (!mongoose.Types.ObjectId.isValid(mentorId)) {
    notFound();
  }
  await connectDB();

  const session = await verifySessionUser();
  if (!session || !isStudentRole(session.role)) {
    redirect(`/api/v1/auth/clear-session?next=${encodeURIComponent(`/student/mentorship/${mentorId}/chat`)}`);
  }
  const studentId = session.userId;

  // Step 4 Verification: Ensure active mentorship contract exists between this student and mentorId
  const mentorship = await Mentorship.findOne({
    studentId,
    mentorId,
    status: "active",
    isDeleted: { $ne: true },
  }).lean();

  if (!mentorship) {
    redirect("/student/mentorship");
  }

  // Fetch mentor user, profile details, and official officer announcements
  const [mentorUser, mp, officerBroadcastsRes] = await Promise.all([
    User.findById(mentorId).lean(),
    MentorProfile.findOne({ userId: mentorId }).lean(),
    getOfficerBroadcastsForRecipient(),
  ]);

  if (!mentorUser) {
    notFound();
  }

  const embeddedMp = (mentorUser.mentorProfile || {}) as Record<string, unknown>;

  const mentorDetails = {
    id: mentorId,
    name: mentorUser.name || "Alumni Mentor",
    company: mp?.company || (embeddedMp.company as string) || "Partner Organization",
    role: mp?.jobTitle || (embeddedMp.jobTitle as string) || "Alumni Mentor",
    avatarUrl: mp?.avatarUrl || (embeddedMp.avatarUrl as string | undefined),
  };

  // Fetch initial message history
  const rawMessages = await Message.find({ mentorshipId: mentorship._id })
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();

  const initialMessages = rawMessages.reverse().map((m) => ({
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

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6">
      <StudentChatView
        mentorshipId={String(mentorship._id)}
        mentor={mentorDetails}
        currentUserId={studentId}
        initialMessages={initialMessages}
        initialOfficerBroadcasts={officerBroadcastsRes.broadcasts}
      />
    </div>
  );
}
