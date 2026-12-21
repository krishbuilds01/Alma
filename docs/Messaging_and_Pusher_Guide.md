# Pusher, Real-Time Messaging & Cohort Broadcasting Architecture Guide

A complete technical walkthrough of how **Pusher WebSockets**, **1-on-1 Mentorship Chat**, **Cloudinary File Attachments**, and **Mentor Cohort Broadcasts & Polls** work end-to-end inside **Alma**.

---

## 1. What Is Pusher & Why Does Alma Use It?

**Pusher Channels** is a managed **WebSocket (Publish/Subscribe)** service using two packages:
- **Server (`pusher`)**: Triggers events from trusted Next.js backend actions ([`src/lib/pusher-server.ts`](../src/lib/pusher-server.ts)).
- **Browser (`pusher-js`)**: Holds a persistent WebSocket subscription in React components ([`src/lib/pusher-client.ts`](../src/lib/pusher-client.ts)).

### Key Benefits in This Project
1. **Works Natively with Serverless Next.js**: App Router Server Actions and Route Handlers are short-lived stateless HTTP invocations that cannot maintain long-lived custom Socket.IO server memory reliably. Pusher offloads connection management to an external edge WebSocket broker.
2. **Enforces Mentorship Privacy (`private-chat-*`)**: Private chat channels require a cryptographic handshake through [`POST /api/pusher/auth`](../src/app/api/pusher/auth/route.ts), ensuring only the exact `studentId` and `mentorId` of an active `Mentorship` can listen.
3. **Instant UI Updates Without Hammering MongoDB**: Messages, edits, deletions, announcements, and poll vote bars update live across clients without polling the database every second.
4. **Resilient Fallback Mode**:
   - If Pusher keys are not configured, `getPusherServer()` logs mock broadcasts cleanly instead of throwing errors.
   - Client components automatically fall back to timed background polling (`3.5s` offline / `12s` connected in 1-on-1 chat; `10s` in broadcast feeds).

---

## 2. File & Code Map

| Layer | File | Purpose |
| :--- | :--- | :--- |
| **Chat Models** | [`src/lib/models/Communication.ts`](../src/lib/models/Communication.ts) | `Message` and `SharedNote` Mongoose schemas & indexes |
| **Broadcast Models** | [`src/lib/models/Broadcast.ts`](../src/lib/models/Broadcast.ts) | `Broadcast`, `Poll`, `PollOption`, and `PollVote` schemas |
| **Pusher Server** | [`src/lib/pusher-server.ts`](../src/lib/pusher-server.ts) | Singleton server SDK, `broadcastMessage()`, `broadcastToMentorChannel()`, `broadcastSupportEvent()`, `broadcastAdminOpsEvent()` |
| **Pusher Client** | [`src/lib/pusher-client.ts`](../src/lib/pusher-client.ts) | Browser singleton `PusherClient` configured with `authEndpoint: "/api/pusher/auth"` |
| **Channel Auth API** | [`src/app/api/pusher/auth/route.ts`](../src/app/api/pusher/auth/route.ts) | Verifies JWT + live DB user (`isDeleted`/`isSuspended`/`terminationStatus`), then authorizes `private-chat-<id>`, `private-support-<ticketId>`, and `private-admin-ops` |
| **Chat Actions & Drawer** | [`src/actions/chat.ts`](../src/actions/chat.ts) & [`chat-drawer.tsx`](../src/components/shared/chat-drawer.tsx) | Upload, send, fetch, edit, delete messages, shared notes, and `loadChatDrawerDataAction()` / `ChatDrawerProvider` |
| **Shared Chat UI** | [`chat-thread-viewport.tsx`](../src/components/shared/chat-thread-viewport.tsx), [`chat-composer-bar.tsx`](../src/components/shared/chat-composer-bar.tsx), [`chat-image-crop-modal.tsx`](../src/components/shared/chat-image-crop-modal.tsx) | Reusable message viewport, composer/attachment bar, and image cropper |
| **Broadcast Actions** | [`src/actions/broadcast.ts`](../src/actions/broadcast.ts) | Publish broadcasts/polls, serialize feed, atomic poll voting, close/delete |
| **Polling & Sync Helpers** | [`src/lib/utils/realtime-sync.ts`](../src/lib/utils/realtime-sync.ts) | `areBroadcastListsEqual()` and `mergePolledMessages()` fallback reconciliation |
| **Edit Governance** | [`src/lib/chat-governance.ts`](../src/lib/chat-governance.ts) | Enforces `NEXT_PUBLIC_CHAT_MESSAGE_EDIT_WINDOW_MINUTES` (default `15` min) |
| **Attachments & Crop** | [`src/lib/cloudinary.ts`](../src/lib/cloudinary.ts), [`src/lib/chat-attachments.ts`](../src/lib/chat-attachments.ts), [`src/lib/client-image-compression.ts`](../src/lib/client-image-compression.ts), [`chat-image-crop-modal.tsx`](../src/components/shared/chat-image-crop-modal.tsx) | Client image crop/compression, Cloudinary uploads, MIME badges, download URL helpers |
| **Download Proxy** | [`src/app/api/v1/chat/download/route.ts`](../src/app/api/v1/chat/download/route.ts) | Server-signed Cloudinary download/preview proxy bypassing PDF/ZIP ACL blocks |
| **Student Chat UI** | [`page.tsx`](../src/app/(app)/student/mentorship/[mentorId]/chat/page.tsx) & [`student-chat-view.tsx`](../src/app/(app)/student/mentorship/[mentorId]/chat/_components/student-chat-view.tsx) | SSR mentorship guard, initial 50 messages, student WebSocket workspace |
| **Mentor Chat UI** | [`page.tsx`](../src/app/(app)/mentor/chat/page.tsx) & [`mentor-chat-workspace.tsx`](../src/app/(app)/mentor/chat/_components/mentor-chat-workspace.tsx) | Mentee roster sidebar, 1-on-1 workspace, Broadcast mode toggle |
| **Broadcast Feeds & Polls** | [`mentor-broadcast-feed.tsx`](../src/app/(app)/mentor/chat/_components/mentor-broadcast-feed.tsx), [`student-broadcast-feed.tsx`](../src/app/(app)/student/mentorship/_components/student-broadcast-feed.tsx), [`broadcast-poll-card.tsx`](../src/components/shared/broadcast-poll-card.tsx), [`create-poll-modal.tsx`](../src/components/shared/create-poll-modal.tsx), [`poll-voters-modal.tsx`](../src/components/shared/poll-voters-modal.tsx) | Cohort announcements, live poll voting, poll creation, voter inspection |

---

## 3. Data Models & Database Storage

### Entity Relationship Overview

```mermaid
erDiagram
    User ||--o{ Mentorship : "participates as student or mentor"
    Mentorship ||--o{ Message : "scopes 1-on-1 chat"
    User ||--o{ Broadcast : "publishes cohort feed"
    Broadcast ||--o| Poll : "embeds optional poll + poll.votes[]"
    User ||--o{ OfficerBroadcast : "publishes institution pop-ups"
    User ||--o{ SupportTicket : "officer-admin support threads"
```

### A. `Message` Schema ([`src/lib/models/Communication.ts`](../src/lib/models/Communication.ts))

| Field | Type | Purpose & Constraints |
| :--- | :--- | :--- |
| `mentorshipId` | `ObjectId` (ref `Mentorship`) | Links message to a single active mentorship pairing (indexed) |
| `senderId` | `ObjectId` (ref `User`) | Author of the message (indexed) |
| `senderRole` | `"student" \| "mentor"` | Derived authoritatively on the server from the `Mentorship` record |
| `content` | `String` (max `4000`) | Trimmed message text (empty string allowed when sending attachment-only) |
| `fileUrl`, `fileName`, `fileType`, `fileSize` | `String` / `Number` (nullable) | Cloudinary `secure_url` and original attachment metadata |
| `isEdited`, `editedAt` | `Boolean`, `Date \| null` | Set when author edits text inside the allowed window |
| `isDeleted`, `deletedAt` | `Boolean`, `Date \| null` | Soft-delete tombstone flags (indexed); content & file fields are wiped on delete |
| `createdAt`, `updatedAt` | `Date` | Automatic timestamps; compound index `{ mentorshipId: 1, createdAt: -1 }` |

### B. `Broadcast` Schema ([`src/lib/models/Broadcast.ts`](../src/lib/models/Broadcast.ts))

| Field | Type | Purpose & Constraints |
| :--- | :--- | :--- |
| `mentorId` | `ObjectId` (ref `User`) | Owning mentor (indexed; compound index `{ mentorId: 1, createdAt: -1 }`) |
| `institutionId` | `String` | Tenant identifier (default `"INST-001"`) |
| `content` | `String` (max `5000`) | Text body of the cohort announcement |
| `pinned` | `Boolean` | Optional pin flag |
| `poll` | `PollSchema \| null` | Embedded sub-document when the broadcast includes a poll |
| `poll.question` | `String` (max `300`) | Poll prompt |
| `poll.options` | `[{ id, text }]` | 2 to 8 choices with immutable IDs (`opt-1-...`) |
| `poll.allowMultipleAnswers` | `Boolean` | Single-choice radio vs multi-select checkboxes |
| `poll.showVotersToMentees` | `Boolean` | Controls whether students can view who voted per option (default `false`) |
| `poll.isClosed` | `Boolean` | Blocks further votes once mentor closes the poll |
| `poll.votes` | `[{ studentId, optionIds, votedAt }]` | One ballot entry per student, updated atomically |

---

## 4. End-to-End Flow 1: Personal 1-on-1 Chat

```mermaid
sequenceDiagram
    participant U as "Browser (Student or Mentor)"
    participant Next as "Next.js Server / Actions"
    participant Auth as "POST /api/pusher/auth"
    participant DB as "MongoDB (Message)"
    participant Cloud as "Cloudinary"
    participant Push as "Pusher WebSocket"

    U->>Next: "Open chat page (SSR)"
    Next->>DB: "Verify active Mentorship & load last 50 Messages"
    Next-->>U: "Render initialMessages"

    U->>Push: "Subscribe private-chat-{mentorshipId}"
    Push->>Auth: "Handshake (socket_id, channel_name + cookie)"
    Auth->>DB: "Verify JWT & active Mentorship participant"
    Auth-->>U: "Signed channel auth token"

    Note over U,Cloud: "Optional attachment flow on Send"
    U->>Next: "uploadChatAttachmentAction(mentorshipId, FormData)"
    Next->>Cloud: "Stream buffer to alma_chat_attachments"
    Cloud-->>Next: "secure_url + metadata"

    U->>Next: "sendMessageAction(mentorshipId, content, attachment)"
    Next->>DB: "Message.create(...)"
    Next->>Push: "trigger(private-chat-{id}, new-message, payload)"
    Push-->>U: "Deliver live bubble to both participants"
```

### Step-by-Step Breakdown

#### Step 1: Server-Side Initialization & Security Gate
- **Universal Session Guard (`verifySessionUser()`):** Both full-page chat views and the slide-over `ChatDrawerProvider` / `loadChatDrawerDataAction()` authenticate callers via `verifySessionUser()` (`src/lib/dal.ts`), ensuring active DB user status (`!isDeleted`, `!isSuspended`, `!pending_termination`) and stripping mentor contact info.
- **Student entry** ([`src/app/(app)/student/mentorship/[mentorId]/chat/page.tsx`](../src/app/(app)/student/mentorship/[mentorId]/chat/page.tsx)):
  1. Authenticates student via `verifySessionUser()`.
  2. Queries `Mentorship.findOne({ studentId, mentorId, status: "active", isDeleted: { $ne: true } })`. If missing, redirects cleanly.
  3. Fetches the latest 50 messages via `Message.find({ mentorshipId }).sort({ createdAt: -1 }).limit(50)` and reverses them into chronological order.
- **Mentor entry** ([`src/app/(app)/mentor/chat/page.tsx`](../src/app/(app)/mentor/chat/page.tsx)):
  1. Queries all active `Mentorship` documents for `mentorId`, batch-loads `StudentProfile` records, and grabs the latest `Message` preview per mentee for the sidebar.
  2. When the mentor clicks a mentee in `MentorChatWorkspace`, `fetchMessagesAction(selectedMentee.mentorshipId)` loads that thread's 50 most recent messages.
- **Global Half-Screen Drawer (`ChatDrawerProvider`):** Embedded in Student and Mentor shells so users can message active pairings or view institutional announcements without leaving their current workspace tab.
- **Draft Persistence**: `StudentChatView` and `MentorChatWorkspace` auto-save unsent text in `localStorage` under `alma_chat_draft_${mentorshipId}`.

#### Step 2: Private Pusher Channel Authentication (`POST /api/pusher/auth`)
- [`POST /api/pusher/auth`](../src/app/api/pusher/auth/route.ts) authenticates `access_token` + live MongoDB user state (`!isDeleted && !isSuspended && terminationStatus !== "pending_termination"`) and authorizes three private channel patterns:
  1. **`private-chat-<mentorshipId>`:** Verifies `Mentorship.status === "active"` and confirms caller is strictly `studentId` (with `isStudentRole`) or `mentorId` (with `isMentorRole`).
  2. **`private-support-<ticketId>`:** Authorizes `isAdminRole` or the owning `isOfficerRole` creator of the `SupportTicket`.
  3. **`private-admin-ops`:** Authorizes strictly `isAdminRole` for platform operations alerts and ticket updates.
- Subscriptions bind live handlers (`new-message`, `message-edited`, `message-deleted`) and call `channel.unbind_all()` + `pusher.unsubscribe(channelName)` on unmount/mentee switch to prevent memory leaks.

#### Step 3: Sending Text & File Attachments (Optimistic UI)
1. **Local Staging**: When a user picks a file (`<= 10 MB`), an image preview is shown locally first. Images can optionally be cropped via `ChatImageCropModal` and are automatically compressed in the browser by `compressChatImageFile()` before upload.
2. **Optimistic Message**: Clicking **Send** inserts a temporary message (`id: "temp-<timestamp>"`, `isUploading: true` if a file is attached) directly into React state and clears the input & `localStorage` draft.
3. **Cloudinary Upload**: If an attachment is present, `uploadChatAttachmentAction(mentorshipId, formData)` ([`src/actions/chat.ts`](../src/actions/chat.ts)) verifies active mentorship membership and streams the buffer to Cloudinary folder `alma_chat_attachments` via `uploadChatAttachmentToCloudinary()`.
4. **DB Persistence + Broadcast**: `sendMessageAction(mentorshipId, content, { fileAttachment })` saves the authoritative `Message` document in MongoDB and calls `broadcastMessage(mentorshipId, "new-message", serializedMessage)`.
5. **Reconciliation & Deduplication**:
   - The sender swaps `temp-...` for the authoritative server `Message`.
   - Incoming `new-message` Pusher events check `if (prev.some((m) => m.id === incoming.id))` so the sender never renders a duplicate bubble.
   - Background fallback polling (`3.5s` offline / `12s` connected) uses `mergePolledMessages()` ([`src/lib/utils/realtime-sync.ts`](../src/lib/utils/realtime-sync.ts)) to sync edits and deletions when offline while preserving in-flight `temp-...` attachments.
   - If the upload or DB save fails, the optimistic bubble is rolled back cleanly.

#### Step 4: Viewing & Downloading Attachments
- File links generated by `getAttachmentViewUrl()` and `getAttachmentDownloadUrl()` ([`src/lib/chat-attachments.ts`](../src/lib/chat-attachments.ts)) route through [`GET /api/v1/chat/download`](../src/app/api/v1/chat/download/route.ts).
- This proxy authenticates the user, generates a server-signed `cloudinary.utils.private_download_url(...)` using Cloudinary API secrets (bypassing free-tier ACL `401` errors on PDFs/ZIPs), and streams the file with RFC 5987 `Content-Disposition` headers so the downloaded file retains its exact original filename.

#### Step 5: WhatsApp-Style Editing & Soft Deletion
- **Editing (`editMessageAction`, [`src/actions/chat.ts`](../src/actions/chat.ts))**:
  - Allowed only for the original sender, on text-only messages (`!message.fileUrl`), when `!message.isDeleted`, and within `CHAT_MESSAGE_EDIT_WINDOW_MINUTES` (configured via `NEXT_PUBLIC_CHAT_MESSAGE_EDIT_WINDOW_MINUTES`, default `15` minutes).
  - Sets `isEdited: true`, `editedAt: new Date()`, and broadcasts **`message-edited`** so both participants see `(edited)` in-place.
- **Deleting (`deleteMessageAction`, [`src/actions/chat.ts`](../src/actions/chat.ts))**:
  - Author-only `"Delete for Everyone"`.
  - Sets `isDeleted: true`, `deletedAt: new Date()`, and **wipes sensitive fields** (`content: ""`, `fileUrl: null`, `fileName: null`, `fileType: null`, `fileSize: null`).
  - Broadcasts **`message-deleted`** so both views replace the message body with a deleted-message tombstone while preserving timeline chronology.

#### Step 6: Mentorship Termination Broadcast
- If either participant terminates the pairing via `terminateMentorshipAction()` ([`src/actions/mentorship.ts`](../src/actions/mentorship.ts)), the backend triggers **`mentorship-terminated`** on `private-chat-${mentorshipId}`, locking/closing active chat sessions.

---

## 5. End-to-End Flow 2: Mentor Broadcasting & Interactive Polls

Broadcasting provides a **one-to-many** announcement and polling stream from a mentor to all of their active mentees on channel **`mentor-broadcast-${mentorId}`**.

```mermaid
sequenceDiagram
    participant M as "Mentor (MentorBroadcastFeed)"
    participant S as "Active Mentees (StudentBroadcastFeed)"
    participant Act as "Server Actions (broadcast.ts)"
    participant DB as "MongoDB (Broadcast + AuditLog)"
    participant Push as "Pusher (mentor-broadcast-{mentorId})"

    M->>Act: "createBroadcastAction({ content, poll })"
    Act->>DB: "Broadcast.create(...) + AuditLog.create(...)"
    Act->>Push: "trigger(mentor-broadcast-{id}, new-broadcast)"
    Push-->>M: "Prepend broadcast card"
    Push-->>S: "Prepend broadcast card live"

    S->>Act: "votePollAction(broadcastId, optionId)"
    Act->>DB: "$pull previous vote -> $push updated vote"
    Act->>Push: "trigger(mentor-broadcast-{id}, poll-updated)"
    Push-->>M: "Update vote counts & percentages live"
    Push-->>S: "Update vote counts & percentages live"
```

### How Broadcasts & Polls Work

1. **Feed Authorization (`fetchBroadcastsAction`, [`src/actions/broadcast.ts`](../src/actions/broadcast.ts))**:
   - Verifies caller is either the `mentorId` OR has an active `Mentorship` (`status: "active", isDeleted: { $ne: true }`) with that mentor.
   - `serializeBroadcast()` computes per-option counts, percentages (`Math.round((count / totalVotes) * 100)`), and `userVotedOptionIds`.
   - Voter identities (`votersByOption`) are populated **only** for the mentor or when `poll.showVotersToMentees === true`.
2. **Creating Announcements & Polls (`createBroadcastAction`, [`src/actions/broadcast.ts`](../src/actions/broadcast.ts))**:
   - Mentors toggle Broadcast mode inside `MentorChatWorkspace` → `MentorBroadcastFeed` ([`mentor-broadcast-feed.tsx`](../src/app/(app)/mentor/chat/_components/mentor-broadcast-feed.tsx)), where they can post text announcements or open `CreatePollModal` (2 to 8 options, single/multi-choice toggle, voter visibility toggle; `CreatePollModal` isolates its form-reset effect to `isOpen` transitions so background polling never clears typed inputs).
   - Server writes the `Broadcast` doc, records a `MENTOR_BROADCAST_CREATED` `AuditLog` entry, and triggers **`new-broadcast`** on `mentor-broadcast-${mentorId}`.
3. **Concurrency-Safe Atomic Voting (`votePollAction`, [`src/actions/broadcast.ts`](../src/actions/broadcast.ts))**:
   - Confirms caller is an active mentee of `broadcastDoc.mentorId` and `!broadcastDoc.poll.isClosed`.
   - Computes `updatedOptionIds` (adds/removes options when `allowMultipleAnswers` is enabled; switches or clears choice in single-choice mode).
   - Executes two atomic MongoDB updates so a student can never cast duplicate ballots under concurrent clicks:
     1. `$pull: { "poll.votes": { studentId } }`
     2. `$push: { "poll.votes": { studentId, optionIds, votedAt } }` (if `updatedOptionIds.length > 0`)
   - Reloads the document, serializes fresh totals, and triggers **`poll-updated`** so `MentorBroadcastFeed` and every `StudentBroadcastFeed` update live.
4. **Closing & Deleting (`closePollAction`, `deleteBroadcastAction`)**:
   - Owning mentor can lock voting (`poll.isClosed = true` → triggers **`poll-closed`**) or permanently remove a broadcast (`Broadcast.findByIdAndDelete` → triggers **`broadcast-deleted`**).
   - Both `MentorBroadcastFeed` and `StudentBroadcastFeed` also run a `10s` polling fallback interval guarded by `areBroadcastListsEqual()` so unchanged polls avoid unnecessary re-renders while staying eventually consistent if a client's WebSocket drops.

---

## 6. Institutional Announcements & Admin–Officer Support Channels

In addition to mentor–mentee messaging (`Broadcast` + `private-chat-*`), Alma operates two institutional communication flows:
- **`OfficerBroadcast` (`src/models/OfficerBroadcast.ts` & `src/actions/governance.ts`):** University officers broadcast institution-scoped pop-up announcements targeting `"alumni"`, `"mentees"`, or `"both"`, delivered via `OfficerAnnouncementPopup` (`loadChatDrawerDataAction()` / `getOfficerBroadcastsForRecipient()`) and tracked via `acknowledgedBy[]`.
- **`SupportTicket` / `SupportMessage` (`src/actions/admin-support.ts` & `/officer/support` ↔ `/admin/support`):** Operational support threads between Officers and System Administrators streamed in real time over authenticated Pusher channels **`private-support-${ticketId}`** and **`private-admin-ops`**.
