import React from "react";
import { redirect } from "next/navigation";
import { verifySessionUser } from "@/lib/dal";
import { getOfficerBroadcastsForRecipient } from "@/actions/governance";
import { isMentorRole } from "@/lib/token-verify";
import { connectDB } from "@/lib/db";
import { Mentorship } from "@/lib/models/Mentorship";
import { Message } from "@/lib/models/Communication";
import { StudentProfile } from "@/lib/models/User";
import {
  MentorChatWorkspace,
  MenteeConversationItem,
} from "./_components/mentor-chat-workspace";


export const metadata = {
  title: "Mentor Communications | Alma",
  description: "Real-time bilateral messaging with verified student mentees.",
};

interface MentorChatPageProps {
  searchParams?: Promise<{
    menteeId?: string;
    mentorshipId?: string;
    studentId?: string;
  }>;
}

export default async function MentorChatPage(props: MentorChatPageProps) {
  const session = await verifySessionUser();
  if (!session || !isMentorRole(session.role)) {
    redirect("/api/v1/auth/clear-session?next=%2Fmentor%2Fchat");
  }

  await connectDB();

  const resolvedParams = props.searchParams ? await props.searchParams : undefined;
  const initialMenteeId = resolvedParams?.menteeId || resolvedParams?.studentId;
  const initialMentorshipId = resolvedParams?.mentorshipId;

  const mentorId = session.userId;
  let mentees: MenteeConversationItem[] = [];

  try {
    {
      {

        // Query active mentorships for this mentor
        const activeMentorships = await Mentorship.find({
          mentorId,
          status: "active",
          isDeleted: { $ne: true },
        })
          .populate("studentId")
          .lean();

        // Batch fetch all student profiles for chat roster in 1 query
        const studentUserIds = activeMentorships
          .map((m) => {
            const studentUser = (m.studentId as unknown as Record<string, unknown>) || {};
            return studentUser._id ? String(studentUser._id) : null;
          })
          .filter(Boolean) as string[];

        const studentProfiles =
          studentUserIds.length > 0
            ? await StudentProfile.find({ userId: { $in: studentUserIds } }).lean()
            : [];
        const profileMap = new Map(studentProfiles.map((p) => [String(p.userId), p]));

        mentees = await Promise.all(
          activeMentorships.map(async (m) => {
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

            // Fetch last message for preview
            const lastMsg = await Message.findOne({ mentorshipId: m._id })
              .sort({ createdAt: -1 })
              .lean();

            let lastMessageTime: string | undefined;
            if (lastMsg) {
              lastMessageTime = new Date(lastMsg.createdAt).toLocaleDateString("en-US", {
                month: "short",
                day: "numeric",
              });
            }

            return {
              mentorshipId: String(m._id),
              studentId: studentUserId,
              name: (studentUser.name as string) || "Student Mentee",
              major,
              avatarUrl,
              lastMessage: lastMsg?.isDeleted
                ? "🚫 This message was deleted"
                : lastMsg?.content
                ? lastMsg.content
                : lastMsg?.fileUrl
                ? "📎 Sent an attachment"
                : "Conversation active",
              lastMessageTime,
            };
          })
        );
      }
    }
  } catch (err) {
    if (err && typeof err === "object" && "digest" in err) {
      throw err;
    }
    console.error("Error loading mentor chat:", err);
  }

  if (!mentorId) {
    redirect("/api/v1/auth/clear-session?next=%2Fmentor%2Fchat");
  }

  const officerBroadcastsRes = await getOfficerBroadcastsForRecipient();

  return (
    <div className="max-w-[1440px] mx-auto">
      <MentorChatWorkspace
        initialMentees={mentees}
        currentUserId={mentorId}
        initialSelectedMentorshipId={initialMentorshipId}
        initialSelectedStudentId={initialMenteeId}
        initialOfficerBroadcasts={officerBroadcastsRes.broadcasts}
      />
    </div>
  );
}
