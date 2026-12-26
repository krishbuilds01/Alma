import type { BroadcastItem } from "@/actions/broadcast";
import type { ChatMessageItem } from "@/actions/chat";

/**
 * Compares two broadcast timelines so polling intervals skip state updates
 * when no broadcast, poll metadata, or vote counts changed.
 */
export function areBroadcastListsEqual(
  prev: BroadcastItem[],
  next: BroadcastItem[]
): boolean {
  if (prev.length !== next.length) return false;

  for (let i = 0; i < prev.length; i++) {
    const a = prev[i];
    const b = next[i];
    if (
      a.id !== b.id ||
      a.content !== b.content ||
      Boolean(a.pinned) !== Boolean(b.pinned)
    ) {
      return false;
    }

    if (Boolean(a.poll) !== Boolean(b.poll)) return false;

    if (a.poll && b.poll) {
      if (
        a.poll.isClosed !== b.poll.isClosed ||
        a.poll.totalVotes !== b.poll.totalVotes ||
        a.poll.userVotedOptionIds.length !== b.poll.userVotedOptionIds.length ||
        a.poll.options.length !== b.poll.options.length
      ) {
        return false;
      }

      for (let j = 0; j < a.poll.userVotedOptionIds.length; j++) {
        if (a.poll.userVotedOptionIds[j] !== b.poll.userVotedOptionIds[j]) {
          return false;
        }
      }

      for (let j = 0; j < a.poll.options.length; j++) {
        const optA = a.poll.options[j];
        const optB = b.poll.options[j];
        if (
          optA.id !== optB.id ||
          optA.voteCount !== optB.voteCount ||
          optA.votePercentage !== optB.votePercentage
        ) {
          return false;
        }
      }
    }
  }

  return true;
}

/**
 * Reconciles server-fetched chat messages with local state during fallback polling.
 * Syncs edits, deletions, and new arrivals while preserving any in-flight optimistic `temp-` items.
 */
export function mergePolledMessages(
  prev: ChatMessageItem[],
  incoming: ChatMessageItem[]
): ChatMessageItem[] {
  const committedPrev = prev.filter((m) => !m.id.startsWith("temp-"));
  // Drop a pending temp- message once its real copy arrives in this poll
  // (matched against newly arrived messages only, one temp per real message).
  const committedIds = new Set(committedPrev.map((m) => m.id));
  const arrived = incoming.filter((m) => !committedIds.has(m.id));
  const pendingOptimistic = prev.filter((m) => {
    if (!m.id.startsWith("temp-")) return false;
    const match = arrived.findIndex(
      (r) =>
        r.senderId === m.senderId &&
        (r.content || "") === (m.content || "") &&
        (r.fileName || "") === (m.fileName || "")
    );
    if (match === -1) return true;
    arrived.splice(match, 1);
    return false;
  });

  let committedChanged = committedPrev.length !== incoming.length;
  if (!committedChanged) {
    for (let i = 0; i < committedPrev.length; i++) {
      const a = committedPrev[i];
      const b = incoming[i];
      if (
        a.id !== b.id ||
        (a.content || "") !== (b.content || "") ||
        Boolean(a.isEdited) !== Boolean(b.isEdited) ||
        a.editedAt !== b.editedAt ||
        Boolean(a.isDeleted) !== Boolean(b.isDeleted) ||
        a.deletedAt !== b.deletedAt ||
        Boolean(a.fileUrl) !== Boolean(b.fileUrl)
      ) {
        committedChanged = true;
        break;
      }
    }
  }

  if (!committedChanged) {
    return prev;
  }

  return pendingOptimistic.length > 0 ? [...incoming, ...pendingOptimistic] : incoming;
}
