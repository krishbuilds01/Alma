export interface SerializedStudentProject {
  title: string;
  description?: string;
  liveLink?: string;
  githubLink?: string;
  techStack: string[];
}

export interface SerializedStudentExperience {
  role: string;
  company: string;
  startDate?: string;
  endDate?: string;
  current?: boolean;
  description?: string;
}

export interface SerializedCodingProfile {
  platform: string;
  username?: string;
  url?: string;
  synced?: boolean;
}

export interface SerializedSocialLink {
  platform: string;
  url: string;
}

export interface SerializedOtherLink {
  title: string;
  url: string;
}

/**
 * Converts Mongoose `.lean()` student project subdocuments into plain serializable objects
 * without ObjectId `_id` properties (preventing Next.js RSC toJSON errors).
 */
export function serializeStudentProjects(raw?: unknown[]): SerializedStudentProject[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => {
    const p = (item || {}) as Record<string, unknown>;
    return {
      title: String(p.title || ""),
      ...(p.description !== undefined ? { description: String(p.description) } : {}),
      ...(p.liveLink !== undefined ? { liveLink: String(p.liveLink) } : {}),
      ...(p.githubLink !== undefined ? { githubLink: String(p.githubLink) } : {}),
      techStack: Array.isArray(p.techStack) ? p.techStack.map((t) => String(t)) : [],
    };
  });
}

/**
 * Converts Mongoose `.lean()` student experience subdocuments into plain serializable objects
 * with ISO date strings and no Mongoose ObjectIds.
 */
export function serializeStudentExperience(raw?: unknown[]): SerializedStudentExperience[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => {
    const exp = (item || {}) as Record<string, unknown>;
    const startD = exp.startDate instanceof Date ? exp.startDate : exp.startDate ? new Date(String(exp.startDate)) : null;
    const endD = exp.endDate instanceof Date ? exp.endDate : exp.endDate ? new Date(String(exp.endDate)) : null;
    return {
      role: String(exp.role || ""),
      company: String(exp.company || ""),
      startDate:
        startD && !Number.isNaN(startD.getTime())
          ? startD.toISOString()
          : exp.startDate && !(exp.startDate instanceof Date)
          ? String(exp.startDate)
          : undefined,
      endDate:
        endD && !Number.isNaN(endD.getTime())
          ? endD.toISOString()
          : exp.endDate && !(exp.endDate instanceof Date)
          ? String(exp.endDate)
          : undefined,
      current: Boolean(exp.current),
      description: exp.description ? String(exp.description) : undefined,
    };
  });
}

/**
 * Strips Mongoose subdocument `_id` ObjectIds from `codingProfiles` entries.
 */
export function serializeCodingProfiles(raw?: unknown[]): SerializedCodingProfile[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => {
    const cp = (item || {}) as Record<string, unknown>;
    return {
      platform: String(cp.platform || ""),
      ...(cp.username !== undefined ? { username: String(cp.username) } : {}),
      ...(cp.url !== undefined ? { url: String(cp.url) } : {}),
      ...(cp.synced !== undefined ? { synced: Boolean(cp.synced) } : {}),
    };
  });
}

/**
 * Strips Mongoose subdocument `_id` ObjectIds from `socialLinks` entries.
 */
export function serializeSocialLinks(raw?: unknown[]): SerializedSocialLink[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => {
    const link = (item || {}) as Record<string, unknown>;
    return {
      platform: String(link.platform || ""),
      url: String(link.url || ""),
    };
  });
}

/**
 * Strips Mongoose subdocument `_id` ObjectIds from `otherLinks` entries.
 */
export function serializeOtherLinks(raw?: unknown[]): SerializedOtherLink[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => {
    const link = (item || {}) as Record<string, unknown>;
    return {
      title: String(link.title || ""),
      url: String(link.url || ""),
    };
  });
}
