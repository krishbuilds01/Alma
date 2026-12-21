
import type { MentorCandidate } from "./types";

export const EMBEDDING_DIMENSION = 384;
export const BGE_MODEL_NAME = "BAAI/bge-small-en-v1.5";
export const BGE_QUERY_INSTRUCTION = "Represent this sentence for searching relevant passages: ";

const LOCAL_ML_SERVICE_URL = "http://127.0.0.1:8000";
const ML_SEARCH_TIMEOUT_MS = Number(process.env.ALMA_ML_SEARCH_TIMEOUT_MS) || 2500;
const ML_SYNC_TIMEOUT_MS = Number(process.env.ALMA_ML_SYNC_TIMEOUT_MS) || 5000;
const ML_CIRCUIT_BREAKER_RESET_MS = Number(process.env.ALMA_ML_CIRCUIT_RESET_MS) || 20_000;
const MAX_SYNC_FINGERPRINTS = 2000;

interface GlobalMlState {
  syncedMentorFingerprints: Map<string, string>;
  circuitOpenUntil: number;
  halfOpenProbeInFlight: boolean;
  lastErrorLogAt: number;
}

const globalForMl = globalThis as typeof globalThis & {
  __almaMlClientState?: GlobalMlState;
};

const mlClientState: GlobalMlState =
  globalForMl.__almaMlClientState ??
  (globalForMl.__almaMlClientState = {
    syncedMentorFingerprints: new Map<string, string>(),
    circuitOpenUntil: 0,
    halfOpenProbeInFlight: false,
    lastErrorLogAt: 0,
  });

// Tracks last synced payload JSON per mentor external_id across HMR/route bundles
// to avoid sending redundant /api/mentors/sync calls on every search request.
const syncedMentorFingerprints = mlClientState.syncedMentorFingerprints;

export function isMlCircuitOpen(): boolean {
  if (mlClientState.circuitOpenUntil === 0) return false;
  if (Date.now() > mlClientState.circuitOpenUntil) {
    // Half-open: allow only one probe attempt at a time
    if (mlClientState.halfOpenProbeInFlight) {
      return true;
    }
    return false;
  }
  return true;
}

export function resetMlCircuitBreaker(): void {
  mlClientState.circuitOpenUntil = 0;
  mlClientState.halfOpenProbeInFlight = false;
}

function recordMlFailure(): void {
  mlClientState.circuitOpenUntil = Date.now() + ML_CIRCUIT_BREAKER_RESET_MS;
}

export function clearMlSyncCache(mentorIds?: string[]): void {
  if (!mentorIds) {
    syncedMentorFingerprints.clear();
    return;
  }
  for (const id of mentorIds) {
    syncedMentorFingerprints.delete(id);
  }
}

export function formatMlError(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const cause = (err as Error & { cause?: unknown }).cause;
  if (cause instanceof Error) {
    const code = (cause as Error & { code?: string }).code;
    return `${err.message} (${code ? `${code}: ` : ""}${cause.message})`;
  }
  if (cause) return `${err.message} (${String(cause)})`;
  return err.message;
}

export function getMlServiceUrl(): string | null {
  const configured = getConfiguredMlServiceUrl();
  if (configured) return configured;
  // No implicit third-party default: production must set ALMA_ML_SERVICE_URL,
  // otherwise callers fall back to structured-only scoring.
  return process.env.NODE_ENV === "production" ? null : LOCAL_ML_SERVICE_URL;
}

export function getConfiguredMlServiceUrl(): string | null {
  const configuredUrl = process.env.ALMA_ML_SERVICE_URL?.trim() || process.env.ML_SERVICE_URL?.trim();
  if (!configuredUrl) return null;
  try {
    const url = new URL(configuredUrl);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return configuredUrl.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

function mlEndpoint(path: string): string {
  const base = getMlServiceUrl();
  if (!base) {
    throw new Error("ML service URL is not configured (set ALMA_ML_SERVICE_URL).");
  }
  const secret = process.env.ALMA_ML_INTERNAL_SECRET?.trim();
  if (secret) {
    const url = new URL(base);
    const loopback = ["127.0.0.1", "localhost", "::1"].includes(url.hostname);
    if (url.protocol !== "https:" && !loopback) {
      throw new Error("ML service URL must use HTTPS when ALMA_ML_INTERNAL_SECRET is set.");
    }
  }
  return `${base}${path}`;
}

export function validateAndNormalizeEmbedding(
  vector: Float32Array | number[]
): Float32Array {
  const arr = vector instanceof Float32Array ? new Float32Array(vector) : new Float32Array(vector);
  if (arr.length !== EMBEDDING_DIMENSION) {
    throw new Error(`Invalid vector dimension: expected ${EMBEDDING_DIMENSION}, got ${arr.length}`);
  }

  let sumSq = 0;
  for (let i = 0; i < EMBEDDING_DIMENSION; i++) {
    const val = arr[i];
    if (!Number.isFinite(val)) {
      throw new Error("Embedding vector contains NaN or infinite values");
    }
    sumSq += val * val;
  }

  const norm = Math.sqrt(sumSq);
  if (!Number.isFinite(norm) || norm <= 1e-12) {
    throw new Error("Embedding vector has zero or invalid L2 norm");
  }

  for (let i = 0; i < EMBEDDING_DIMENSION; i++) {
    arr[i] = arr[i] / norm;
  }
  return arr;
}

/**
 * Calculates raw Cosine Similarity between two 384-dimensional L2-normalized vectors.
 * Returns raw cosine similarity in [-1.0, 1.0]. Never clamps negative similarities to zero.
 */
export function computeCosineSimilarity(vecA: Float32Array, vecB: Float32Array): number {
  const normA = validateAndNormalizeEmbedding(vecA);
  const normB = validateAndNormalizeEmbedding(vecB);

  let dotProduct = 0;
  for (let i = 0; i < EMBEDDING_DIMENSION; i++) {
    dotProduct += normA[i] * normB[i];
  }

  return Math.max(-1.0, Math.min(1.0, dotProduct));
}

async function postMlJson<TResponse>(
  path: string,
  payload: unknown,
  timeoutMs: number = ML_SEARCH_TIMEOUT_MS
): Promise<TResponse> {
  if (isMlCircuitOpen()) {
    throw new Error("ML service circuit breaker open (cooldown active).");
  }

  const wasHalfOpen = mlClientState.circuitOpenUntil > 0 && Date.now() > mlClientState.circuitOpenUntil;
  if (wasHalfOpen) {
    mlClientState.halfOpenProbeInFlight = true;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const internalSecret = process.env.ALMA_ML_INTERNAL_SECRET?.trim();
    const res = await fetch(mlEndpoint(path), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(internalSecret ? { "X-Alma-Internal-Secret": internalSecret } : {}),
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
      cache: "no-store",
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => res.statusText);
      if (res.status >= 500) {
        recordMlFailure();
      }
      throw new Error(`ML service ${path} returned HTTP ${res.status}: ${detail}`);
    }

    resetMlCircuitBreaker();
    return (await res.json()) as TResponse;
  } catch (err) {
    if (!(err instanceof Error && err.message.includes("returned HTTP 4"))) {
      recordMlFailure();
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (wasHalfOpen) {
      mlClientState.halfOpenProbeInFlight = false;
    }
  }
}

export async function getDenseEmbedding(
  text: string,
  isQuery: boolean = false
): Promise<Float32Array> {
  const cleaned = text.trim().slice(0, 8000);
  if (!cleaned) {
    throw new Error("Cannot generate embedding for empty text.");
  }

  const endpoint = isQuery ? "/api/embeddings/query" : "/api/embeddings/document";
  const data = await postMlJson<{
    embedding: number[];
    dimension: number;
    model_name: string;
  }>(endpoint, { text: cleaned });

  return validateAndNormalizeEmbedding(data.embedding);
}

export interface MlSearchResultItem {
  mentor_id: number;
  external_id: string | null;
  name: string;
  similarity_score: number;
  skill_match_score: number;
  career_alignment_score: number;
  interest_alignment_score: number;
  final_score: number;
  matched_skills: string[];
  matched_interests: string[];
  recommendation_reasons: string[];
}

export interface MlSearchResponse {
  results: MlSearchResultItem[];
  total_results: number;
  eligible_candidates: number;
  query_analysis: Record<string, unknown>;
  weights_used: Record<string, number>;
  timing_ms: number;
}

/**
 * Maps sanitized MentorCandidate objects to the FastAPI sync payload.
 * Never includes private email, phone, or physical address (Invariant 2).
 */
export function serializeMentorsForSync(mentors: MentorCandidate[]) {
  const clampNum = (val: unknown, min: number, max: number, fallback: number): number => {
    const n = Number(val);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
  };
  const clipStr = (val: unknown, maxLen: number, fallback = ""): string =>
    typeof val === "string" ? val.trim().slice(0, maxLen) : fallback;
  const clipList = (val: unknown, maxItems = 200, maxLen = 200): string[] =>
    Array.isArray(val)
      ? val
          .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
          .slice(0, maxItems)
          .map((v) => v.trim().slice(0, maxLen))
      : [];
  const clipYear = (val: unknown): number | null => {
    const year = Math.round(Number(val));
    return Number.isFinite(year) && year >= 1950 && year <= 2100 ? year : null;
  };

  return mentors.map((m) => {
    const declaredZeroCap = m.maxMentees === 0;
    const maxMentees = Math.round(clampNum(declaredZeroCap ? 1 : m.maxMentees ?? 5, 1, 100, 5));
    const activeMentees = Math.round(clampNum(m.activeMentees ?? 0, 0, 100, 0));
    const pendingRes = Math.round(clampNum(m.pendingReservations ?? 0, 0, 100, 0));
    const menteeSlots = declaredZeroCap
      ? 0
      : Math.max(0, maxMentees - activeMentees - pendingRes);

    const safeName = clipStr(m.name, 160) || "Alumni Mentor";
    const rawAvail = m.availability || "open";
    const availability =
      rawAvail === "waitlist" || rawAvail === "stopped" ? rawAvail : "open";
    const safeRating =
      typeof m.averageRating === "number" && Number.isFinite(m.averageRating)
        ? Math.min(5.0, Math.max(0.0, m.averageRating))
        : null;

    return {
      external_id: clipStr(m.mentorId, 128),
      institution_id: clipStr(m.institutionId, 128) || "INST-001",
      name: safeName,
      skills: clipList(m.skills),
      skills_can_teach: clipList(m.skillsCanTeach),
      interests: clipList(
        Array.isArray(m.interests)
          ? m.interests
          : Array.isArray(m.topicsCanMentor)
          ? m.topicsCanMentor
          : m.expertiseTags
      ),
      career_goals: clipStr(m.careerGoals, 4000),
      company: clipStr(m.company, 200),
      job_title: clipStr(m.jobTitle, 200),
      industry: clipStr(m.industry, 200),
      headline: clipStr(m.headline, 500),
      bio: clipStr(m.bio, 4000),
      department: clipStr(m.department, 200),
      graduation_year: clipYear(m.graduationYear),
      years_of_experience: clampNum(m.yearsOfExperience ?? 0, 0, 80, 0),
      mentee_slots: menteeSlots,
      max_mentees: maxMentees,
      active_mentees: activeMentees,
      pending_reservations: pendingRes,
      is_active: m.isDeleted !== true,
      is_verified: m.isVerified !== false && (!m.verificationStatus || m.verificationStatus === "verified"),
      accepting_requests: m.acceptingRequests !== false && m.status !== "paused",
      availability,
      preferred_mentoring_style: clipStr(m.preferredMentoringStyle, 80) || "any",
      meeting_preference: clipStr(m.meetingPreference, 40) || "remote",
      availability_schedule: Array.isArray(m.availabilitySchedule)
        ? m.availabilitySchedule.slice(0, 50).map((slot) => ({
            dayOfWeek: Math.min(6, Math.max(0, Math.round(Number(slot?.dayOfWeek) || 0))),
            startTime: clipStr(slot?.startTime, 10),
            endTime: clipStr(slot?.endTime, 10),
          }))
        : [],
      reliability_stats:
        m.reliabilityStats && typeof m.reliabilityStats === "object"
          ? Object.fromEntries(
              Object.entries(m.reliabilityStats)
                .filter(([, v]) => typeof v === "number" && Number.isFinite(v))
                .slice(0, 20)
            )
          : {},
      average_rating: safeRating,
      review_count: Math.max(0, Math.round(clampNum(m.reviewCount ?? 0, 0, 100000, 0))),
    };
  });
}

export async function syncMentorsWithMlService(
  mentors: MentorCandidate[],
  options: { force?: boolean } = {}
): Promise<{ synced: number; reembedded: number; skipped_unchanged: number } | null> {
  if (mentors.length === 0) {
    return { synced: 0, reembedded: 0, skipped_unchanged: 0 };
  }

  const serializedAll = serializeMentorsForSync(mentors);
  const fingerprintOf = (item: (typeof serializedAll)[number]): string =>
    JSON.stringify({
      external_id: item.external_id,
      institution_id: item.institution_id,
      name: item.name,
      skills: item.skills,
      skills_can_teach: item.skills_can_teach,
      interests: item.interests,
      career_goals: item.career_goals,
      company: item.company,
      job_title: item.job_title,
      industry: item.industry,
      headline: item.headline,
      bio: item.bio,
      department: item.department,
      graduation_year: item.graduation_year,
      years_of_experience: item.years_of_experience,
      is_active: item.is_active,
      is_verified: item.is_verified,
      accepting_requests: item.accepting_requests,
      availability: item.availability,
      mentee_slots: item.mentee_slots > 0,
    });
  const pendingPayloads = options.force
    ? serializedAll
    : serializedAll.filter(
        (item) => syncedMentorFingerprints.get(item.external_id) !== fingerprintOf(item)
      );

  if (pendingPayloads.length === 0) {
    return { synced: 0, reembedded: 0, skipped_unchanged: mentors.length };
  }

  const MAX_SYNC_BATCH = 500;
  let totalSynced = 0;
  let totalReembedded = 0;
  let totalSkipped = 0;

  for (let i = 0; i < pendingPayloads.length; i += MAX_SYNC_BATCH) {
    const batch = pendingPayloads.slice(i, i + MAX_SYNC_BATCH);
    const res = await postMlJson<{ synced: number; reembedded: number; skipped_unchanged: number }>(
      "/api/mentors/sync",
      {
        mentors: batch,
        force_reembed: false,
      },
      ML_SYNC_TIMEOUT_MS
    );

    totalSynced += Number(res?.synced || 0);
    totalReembedded += Number(res?.reembedded || 0);
    totalSkipped += Number(res?.skipped_unchanged || 0);

    for (const item of batch) {
      if (syncedMentorFingerprints.size >= MAX_SYNC_FINGERPRINTS) {
        const oldest = syncedMentorFingerprints.keys().next().value;
        if (oldest) syncedMentorFingerprints.delete(oldest);
      }
      syncedMentorFingerprints.set(item.external_id, fingerprintOf(item));
    }
  }

  return {
    synced: totalSynced,
    reembedded: totalReembedded,
    skipped_unchanged: totalSkipped + (mentors.length - pendingPayloads.length),
  };
}

export async function searchMentorsViaMlService(params: {
  query: string;
  topK: number;
  institutionId?: string;
  department?: string;
  industry?: string;
  studentId?: string;
  excludeMentorIds?: string[];
  candidateExternalIds?: string[];
  currentSkills?: string[];
  desiredSkills?: string[];
  careerGoals?: string;
  interests?: string[];
  targetRole?: string;
  targetIndustry?: string;
}): Promise<MlSearchResponse> {
  const clip = (v: string | undefined, max: number) =>
    v?.trim() ? v.trim().slice(0, max) : null;
  const clipList = (v: string[] | undefined, maxItems: number) =>
    (v || [])
      .filter((s) => typeof s === "string" && s.trim())
      .slice(0, maxItems)
      .map((s) => s.trim().slice(0, 200));
  return postMlJson<MlSearchResponse>("/api/mentors/search", {
    query: (params.query || "mentorship").slice(0, 4000),
    top_k: Math.max(1, Math.min(500, Math.round(params.topK) || 1)),
    filters: {
      institution_id: clip(params.institutionId, 128),
      department: clip(params.department, 200),
      industry: clip(params.industry, 200),
    },
    student_id: clip(params.studentId, 128),
    exclude_mentor_ids: clipList(params.excludeMentorIds, 20000),
    candidate_external_ids: params.candidateExternalIds
      ? clipList(params.candidateExternalIds, 20000)
      : null,
    current_skills: clipList(params.currentSkills, 200),
    desired_skills: clipList(params.desiredSkills, 200),
    career_goals: clip(params.careerGoals, 4000),
    interests: clipList(params.interests, 200),
    target_role: clip(params.targetRole, 200),
    target_industry: clip(params.targetIndustry, 200),
  });
}

export interface MlServiceHealthResult {
  healthy: boolean;
  detail: string;
}

export async function probeMlServiceHealth(): Promise<MlServiceHealthResult> {
  const base = getMlServiceUrl();
  if (!base) {
    return { healthy: false, detail: "ML service URL is not configured (set ALMA_ML_SERVICE_URL)." };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1000);
  try {
    const res = await fetch(`${base}/api/health`, {
      method: "GET",
      signal: controller.signal,
      cache: "no-store",
    });
    type MlHealthPayload = { status?: string; model_loaded?: boolean; database_ok?: boolean };
    let data: MlHealthPayload;
    try {
      data = (await res.json()) as MlHealthPayload;
    } catch {
      if (!res.ok) {
        return { healthy: false, detail: `Health endpoint returned HTTP ${res.status} without JSON.` };
      }
      return { healthy: false, detail: "Health endpoint returned invalid JSON." };
    }

    if (!res.ok) {
      if (data.database_ok === false) {
        return {
          healthy: false,
          detail: `Health endpoint returned HTTP ${res.status} and database_ok=false.`,
        };
      }
      if (data.model_loaded === false) {
        return {
          healthy: false,
          detail: `Health endpoint returned HTTP ${res.status} and model_loaded=false.`,
        };
      }
      return {
        healthy: false,
        detail: `Health endpoint returned HTTP ${res.status} (status="${data.status || "missing"}").`,
      };
    }

    if (data.database_ok === false) {
      return { healthy: false, detail: "Health endpoint reports database_ok=false." };
    }
    if (data.status !== "ok") {
      return {
        healthy: false,
        detail: `Health endpoint reports status "${data.status || "missing"}".`,
      };
    }
    if (data.model_loaded !== true) {
      return { healthy: false, detail: "Health endpoint reports model_loaded=false." };
    }

    resetMlCircuitBreaker();
    return { healthy: true, detail: "Health endpoint reports status=ok and model_loaded=true." };
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      return { healthy: false, detail: "Health request timed out after 1000 ms." };
    }
    return { healthy: false, detail: `Health request failed: ${formatMlError(error)}` };
  } finally {
    clearTimeout(timer);
  }
}

export async function checkMlServiceHealth(): Promise<boolean> {
  return (await probeMlServiceHealth()).healthy;
}
