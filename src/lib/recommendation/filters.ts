import { MenteeGoalInput, MentorCandidate } from "./types";

export interface FilterResult {
  eligibleMentors: MentorCandidate[];
  excludedCount: number;
  reasonsCount: Record<string, number>;
}

/**
 * Stage 1: Hard Eligibility Filters.
 * Strictly eliminates non-eligible mentors before semantic similarity scoring or ranking.
 *
 * Rules:
 * 1. Institution ID match (multi-tenant boundary)
 * 2. Verification status (must be verified by an alumni relations officer)
 * 3. Account status (must not be soft-deleted or inactive)
 * 4. Accepting requests (availability != 'stopped', status != 'paused', acceptingRequests != false)
 * 5. Invariant: Available capacity > 0 (available_slots = total_capacity - active_mentees - pending_reservations)
 * 6. Cannot already be mentoring the requesting student
 * 7. Cannot have an existing pending request from the requesting student
 * 8. Cannot match self (student cannot mentor self)
 *
 * Note: Department, graduation year, and company are SOFT ranking signals, NOT hard filters.
 */
export function applyHardEligibilityFilters(
  mentee: MenteeGoalInput,
  mentors: MentorCandidate[],
  options: {
    activeMentorIds?: Set<string>;
    pendingMentorIds?: Set<string>;
    enforceInstitution?: boolean;
    requiredInstitutionId?: string;
  } = {}
): FilterResult {
  const activeIds = options.activeMentorIds || new Set<string>();
  const pendingIds = options.pendingMentorIds || new Set<string>();
  const enforceInst = options.enforceInstitution ?? true;
  const normalizeInst = (id?: string) =>
    !id?.trim() || id.trim() === "Lovely Professional University" ? "INST-001" : id.trim();
  const targetInst = normalizeInst(options.requiredInstitutionId || mentee.institutionId);

  const reasonsCount: Record<string, number> = {
    self_match: 0,
    institution_mismatch: 0,
    unverified: 0,
    inactive_account: 0,
    availability_stopped: 0,
    capacity_exhausted: 0,
    already_active_mentorship: 0,
    existing_pending_request: 0,
  };

  const eligibleMentors: MentorCandidate[] = [];

  for (const mentor of mentors) {
    if (mentor.mentorId === mentee.studentId) {
      reasonsCount.self_match++;
      continue;
    }

    if (enforceInst) {
      const mentorInst = normalizeInst(mentor.institutionId);
      if (mentorInst !== targetInst) {
        reasonsCount.institution_mismatch++;
        continue;
      }
    }

    if (
      mentor.isVerified !== true ||
      (mentor.verificationStatus !== undefined && mentor.verificationStatus !== "verified")
    ) {
      reasonsCount.unverified++;
      continue;
    }

    if (mentor.isDeleted === true) {
      reasonsCount.inactive_account++;
      continue;
    }

    const isPaused =
      mentor.acceptingRequests === false ||
      mentor.status === "paused" ||
      mentor.availability === "stopped" ||
      mentor.availability === "waitlist" ||
      (mentor.availability as string) === "paused";

    if (isPaused) {
      reasonsCount.availability_stopped++;
      continue;
    }

    // Formula: available_slots = total_capacity - active_mentees - pending_reservations
    const totalCapacity = mentor.maxMentees ?? 1;
    const active = mentor.activeMentees ?? 0;
    const pendingReservations = mentor.pendingReservations ?? 0;
    const availableSlots = totalCapacity - active - pendingReservations;

    if (availableSlots <= 0) {
      reasonsCount.capacity_exhausted++;
      continue;
    }

    if (activeIds.has(mentor.mentorId)) {
      reasonsCount.already_active_mentorship++;
      continue;
    }

    if (pendingIds.has(mentor.mentorId)) {
      reasonsCount.existing_pending_request++;
      continue;
    }

    eligibleMentors.push(mentor);
  }

  const excludedCount = mentors.length - eligibleMentors.length;
  return {
    eligibleMentors,
    excludedCount,
    reasonsCount,
  };
}
