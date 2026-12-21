"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { X, Maximize2, AlertCircle } from "lucide-react";
import {
  fetchMessagesAction,
  loadChatDrawerDataAction,
  type ChatDrawerDataResponse,
  type ChatMessageItem,
} from "@/actions/chat";
const MentorChatWorkspace = dynamic(
  () =>
    import("@/app/(app)/mentor/chat/_components/mentor-chat-workspace").then(
      (m) => m.MentorChatWorkspace
    ),
  { ssr: false }
);
const StudentChatView = dynamic(
  () =>
    import(
      "@/app/(app)/student/mentorship/[mentorId]/chat/_components/student-chat-view"
    ).then((m) => m.StudentChatView),
  { ssr: false }
);
import { ModalPortal } from "./modal-portal";

export interface OpenChatOptions {
  menteeId?: string;
  mentorId?: string;
  mentorshipId?: string;
}

interface ChatDrawerContextValue {
  isOpen: boolean;
  openChat: (options?: OpenChatOptions) => void;
  closeChat: () => void;
}

const ChatDrawerContext = createContext<ChatDrawerContextValue | null>(null);

export function useChatDrawer() {
  return useContext(ChatDrawerContext);
}

export function ChatDrawerProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [target, setTarget] = useState<OpenChatOptions>({});
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drawerData, setDrawerData] = useState<Extract<
    ChatDrawerDataResponse,
    { success: true }
  > | null>(null);

  const [selectedStudentMentorshipId, setSelectedStudentMentorshipId] =
    useState<string | null>(null);
  const [studentMessagesByMentorship, setStudentMessagesByMentorship] =
    useState<Record<string, ChatMessageItem[]>>({});
  const [loadingStudentMentorshipId, setLoadingStudentMentorshipId] =
    useState<string | null>(null);
  const [studentThreadError, setStudentThreadError] = useState<string | null>(
    null
  );
  const studentSelectSeqRef = useRef(0);

  const loadData = useCallback(async (opts: OpenChatOptions) => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await loadChatDrawerDataAction({
        mentorId: opts.mentorId,
        mentorshipId: opts.mentorshipId,
      });

      if (!res.success) {
        setError(res.error || "Unable to load messages.");
        setDrawerData(null);
        return;
      }

      setDrawerData(res);
      if (res.role === "student" && res.mentorships.length > 0) {
        const matched =
          res.mentorships.find(
            (m) =>
              (opts.mentorshipId && m.mentorshipId === opts.mentorshipId) ||
              (opts.mentorId && m.mentor.id === opts.mentorId)
          ) || res.mentorships[0];

        setSelectedStudentMentorshipId(matched.mentorshipId);
        const msgMap: Record<string, ChatMessageItem[]> = {};
        for (const m of res.mentorships) {
          if (m.initialMessages.length > 0) {
            msgMap[m.mentorshipId] = m.initialMessages;
          }
        }
        setStudentMessagesByMentorship(msgMap);
      }
    } catch {
      setError("Network error while loading conversations.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  const openChat = useCallback(
    (options: OpenChatOptions = {}) => {
      setTarget(options);
      setIsOpen(true);
      void loadData(options);
    },
    [loadData]
  );

  const closeChat = useCallback(() => {
    setIsOpen(false);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  const handleSelectStudentMentorship = async (mentorshipId: string) => {
    const seq = ++studentSelectSeqRef.current;
    setSelectedStudentMentorshipId(mentorshipId);
    setStudentThreadError(null);
    if (studentMessagesByMentorship[mentorshipId]) return;
    setLoadingStudentMentorshipId(mentorshipId);
    try {
      const msgRes = await fetchMessagesAction(mentorshipId);
      if (msgRes.success && msgRes.messages) {
        setStudentMessagesByMentorship((prev) => ({
          ...prev,
          [mentorshipId]: msgRes.messages!,
        }));
      } else if (studentSelectSeqRef.current === seq) {
        setStudentThreadError(msgRes.error || "Unable to load messages.");
      }
    } catch {
      if (studentSelectSeqRef.current === seq) {
        setStudentThreadError("Network error while loading messages.");
      }
    } finally {
      if (studentSelectSeqRef.current === seq) {
        setLoadingStudentMentorshipId(null);
      }
    }
  };

  const activeStudentMentorship =
    drawerData?.role === "student"
      ? drawerData.mentorships.find(
          (m) => m.mentorshipId === selectedStudentMentorshipId
        ) || drawerData.mentorships[0]
      : null;

  const fullScreenHref =
    drawerData?.role === "mentor"
      ? target.menteeId || target.mentorshipId
        ? `/mentor/chat?${new URLSearchParams({
            ...(target.menteeId ? { menteeId: target.menteeId } : {}),
            ...(target.mentorshipId
              ? { mentorshipId: target.mentorshipId }
              : {}),
          }).toString()}`
        : "/mentor/chat"
      : activeStudentMentorship
      ? `/student/mentorship/${activeStudentMentorship.mentor.id}/chat`
      : "/student/dashboard?tab=mentorship";

  return (
    <ChatDrawerContext.Provider value={{ isOpen, openChat, closeChat }}>
      {children}

      {isOpen && (
        <ModalPortal>
          <div
            role="dialog"
          aria-modal="true"
          aria-label="In-platform Messages"
          className="fixed inset-0 z-50 flex justify-end"
        >
          <div
            onClick={closeChat}
            aria-hidden="true"
            className="alma-backdrop-fade fixed inset-0 md:right-1/2 bg-deep/25 backdrop-blur-md cursor-pointer"
          />

          <div className="alma-drawer-right relative z-10 w-full md:w-1/2 h-full bg-[#FAF6F0] border-l border-[#E6DDD0] shadow-2xl flex flex-col">
            <div className="bg-white border-b border-[#E6DDD0] px-5 py-3.5 flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <h2 className="text-lg font-semibold font-serif text-deep leading-tight">
                  Messages
                </h2>
                <p className="text-[11px] text-muted truncate">
                  Private, institutional mentorship channel
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <Link
                  href={fullScreenHref}
                  onClick={closeChat}
                  className="px-3 py-1.5 rounded-full border border-[#E6DDD0] bg-[#FAF6F0] hover:bg-[#FAF4EC] text-xs font-medium text-deep inline-flex items-center gap-1.5 transition-colors"
                  title="Open full-page messaging view"
                >
                  <Maximize2 className="w-3 h-3 text-muted" />
                  <span className="hidden sm:inline">Full view</span>
                </Link>
                <button
                  type="button"
                  onClick={closeChat}
                  aria-label="Close messages drawer"
                  className="p-2 rounded-full border border-[#E6DDD0] bg-white hover:bg-[#FAF6F0] text-deep transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {drawerData?.role === "student" &&
              drawerData.mentorships.length > 1 && (
                <div className="bg-white border-b border-[#E6DDD0] px-4 py-2 flex items-center gap-1.5 overflow-x-auto scrollbar-none shrink-0">
                  {drawerData.mentorships.map((m) => {
                    const active =
                      m.mentorshipId === activeStudentMentorship?.mentorshipId;
                    return (
                      <button
                        key={m.mentorshipId}
                        type="button"
                        onClick={() =>
                          handleSelectStudentMentorship(m.mentorshipId)
                        }
                        className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap border transition-colors cursor-pointer shrink-0 ${
                          active
                            ? "bg-deep text-parchment border-deep"
                            : "bg-[#FAF6F0] text-body border-[#E6DDD0] hover:text-deep"
                        }`}
                      >
                        {m.mentor.name}
                      </button>
                    );
                  })}
                </div>
              )}

            <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
              {isLoading ? (
                <div className="p-6 space-y-4 animate-pulse">
                  <div className="h-10 w-2/3 rounded-xl bg-[#EFE7DA]" />
                  <div className="h-24 w-full rounded-2xl bg-[#EFE7DA]/75" />
                  <div className="h-24 w-4/5 ml-auto rounded-2xl bg-[#EFE7DA]/75" />
                  <div className="h-20 w-2/3 rounded-2xl bg-[#EFE7DA]/60" />
                </div>
              ) : error ? (
                <div className="m-6 p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              ) : drawerData?.role === "mentor" ? (
                <MentorChatWorkspace
                  initialMentees={drawerData.mentees}
                  currentUserId={drawerData.currentUserId}
                  initialSelectedMentorshipId={target.mentorshipId}
                  initialSelectedStudentId={target.menteeId}
                  initialOfficerBroadcasts={drawerData.officerBroadcasts}
                  compactDrawer
                />
              ) : drawerData?.role === "student" &&
                activeStudentMentorship &&
                loadingStudentMentorshipId ===
                  activeStudentMentorship.mentorshipId ? (
                <div className="p-6 space-y-4 animate-pulse">
                  <div className="h-10 w-2/3 rounded-xl bg-[#EFE7DA]" />
                  <div className="h-24 w-full rounded-2xl bg-[#EFE7DA]/75" />
                  <div className="h-24 w-4/5 ml-auto rounded-2xl bg-[#EFE7DA]/75" />
                </div>
              ) : drawerData?.role === "student" &&
                activeStudentMentorship &&
                studentThreadError &&
                !studentMessagesByMentorship[
                  activeStudentMentorship.mentorshipId
                ] ? (
                <div className="m-6 p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs space-y-3">
                  <p className="flex items-start gap-2.5">
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span>{studentThreadError}</span>
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      handleSelectStudentMentorship(
                        activeStudentMentorship.mentorshipId
                      )
                    }
                    className="px-4 py-1.5 rounded-full bg-white border border-rose-200 font-medium cursor-pointer"
                  >
                    Retry
                  </button>
                </div>
              ) : drawerData?.role === "student" && activeStudentMentorship ? (
                <StudentChatView
                  key={activeStudentMentorship.mentorshipId}
                  mentorshipId={activeStudentMentorship.mentorshipId}
                  mentor={activeStudentMentorship.mentor}
                  currentUserId={drawerData.currentUserId}
                  initialMessages={
                    studentMessagesByMentorship[
                      activeStudentMentorship.mentorshipId
                    ] || activeStudentMentorship.initialMessages
                  }
                  initialOfficerBroadcasts={drawerData.officerBroadcasts}
                  compactDrawer
                />
              ) : drawerData?.role === "student" ? (
                <div className="m-6 p-6 rounded-2xl bg-white border border-[#E6DDD0] text-center space-y-3">
                  <h3 className="text-lg font-semibold font-serif text-deep">
                    No active mentorship chat yet
                  </h3>
                  <p className="text-xs text-body leading-relaxed">
                    Direct messaging unlocks automatically once a verified mentor accepts your introduction request.
                  </p>
                  <Link
                    href="/student/mentors"
                    onClick={closeChat}
                    className="inline-block px-5 py-2 rounded-full bg-primary-600 hover:bg-primary-700 text-white text-xs font-medium transition-colors"
                  >
                    Find a mentor
                  </Link>
                </div>
              ) : null}
            </div>
          </div>
        </div>
        </ModalPortal>
      )}
    </ChatDrawerContext.Provider>
  );
}
