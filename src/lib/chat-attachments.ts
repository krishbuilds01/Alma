
export function getAttachmentDownloadUrl(fileUrl: string, fileName?: string): string {
  if (!fileUrl) return "";
  const nameParam = fileName ? `&filename=${encodeURIComponent(fileName)}` : "";
  return `/api/v1/chat/download?url=${encodeURIComponent(fileUrl)}${nameParam}`;
}

export function getAttachmentViewUrl(fileUrl: string, fileName?: string): string {
  if (!fileUrl) return "";
  const nameParam = fileName ? `&filename=${encodeURIComponent(fileName)}` : "";
  return `/api/v1/chat/download?url=${encodeURIComponent(fileUrl)}${nameParam}&inline=true`;
}

export function isImageFile(fileType?: string, fileName?: string, fileUrl?: string): boolean {
  if (fileType?.startsWith("image/")) return true;
  if (
    fileType &&
    ["png", "jpg", "jpeg", "webp", "gif", "svg", "image"].includes(fileType.toLowerCase())
  ) {
    return true;
  }
  if (fileName && /\.(png|jpe?g|webp|gif|svg)$/i.test(fileName)) return true;
  if (fileUrl && /\.(png|jpe?g|webp|gif|svg)/i.test(fileUrl)) return true;
  return false;
}

export function isPdfFile(fileType?: string, fileName?: string, fileUrl?: string): boolean {
  if (fileType?.toLowerCase() === "application/pdf" || fileType?.toLowerCase() === "pdf") {
    return true;
  }
  if (fileName && /\.pdf$/i.test(fileName)) return true;
  if (fileUrl && /\.pdf/i.test(fileUrl)) return true;
  return false;
}

export type FileTypeInfo = {
  badge: string;
  badgeBg: string;
  badgeText: string;
  label: string;
};

export function getFileTypeInfo(fileName?: string, fileType?: string): FileTypeInfo {
  const name = (fileName || "").toLowerCase();
  const type = (fileType || "").toLowerCase();

  if (name.endsWith(".pdf") || type === "application/pdf" || type === "pdf") {
    return {
      badge: "PDF",
      badgeBg: "bg-red-500/15 border-red-500/30",
      badgeText: "text-red-500 font-bold",
      label: "PDF Document",
    };
  }

  if (
    name.endsWith(".ppt") ||
    name.endsWith(".pptx") ||
    type.includes("presentation") ||
    type.includes("powerpoint")
  ) {
    return {
      badge: "PPT",
      badgeBg: "bg-amber-500/15 border-amber-500/30",
      badgeText: "text-amber-600 font-bold",
      label: "Presentation Deck",
    };
  }

  if (
    name.endsWith(".doc") ||
    name.endsWith(".docx") ||
    type.includes("word") ||
    type.includes("document")
  ) {
    return {
      badge: "DOC",
      badgeBg: "bg-blue-500/15 border-blue-500/30",
      badgeText: "text-blue-500 font-bold",
      label: "Word Document",
    };
  }

  if (
    name.endsWith(".xls") ||
    name.endsWith(".xlsx") ||
    name.endsWith(".csv") ||
    type.includes("sheet") ||
    type.includes("excel")
  ) {
    return {
      badge: "XLS",
      badgeBg: "bg-emerald-500/15 border-emerald-500/30",
      badgeText: "text-emerald-600 font-bold",
      label: "Spreadsheet",
    };
  }

  if (
    name.endsWith(".zip") ||
    name.endsWith(".tar") ||
    name.endsWith(".gz") ||
    name.endsWith(".rar") ||
    type.includes("zip") ||
    type.includes("archive")
  ) {
    return {
      badge: "ZIP",
      badgeBg: "bg-purple-500/15 border-purple-500/30",
      badgeText: "text-purple-600 font-bold",
      label: "Archive",
    };
  }

  return {
    badge: "FILE",
    badgeBg: "bg-stone-500/15 border-stone-500/30",
    badgeText: "text-stone-600 font-bold",
    label: "Document",
  };
}

export function formatAttachmentBytes(bytes?: number): string {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function expectedCloudName(): string | null {
  const direct =
    process.env.CLOUDINARY_CLOUD_NAME || process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
  if (direct) return direct;
  const url = process.env.CLOUDINARY_URL || "";
  const match = url.match(/^cloudinary:\/\/[^@]+@([^/?#]+)/);
  return match ? match[1] : null;
}

export function parseCloudinaryUrl(url: string, folder: string): string | null {
  const cloud = expectedCloudName();
  if (!cloud || typeof url !== "string") return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (
    parsed.protocol !== "https:" ||
    parsed.hostname !== "res.cloudinary.com" ||
    parsed.username ||
    parsed.password ||
    parsed.port
  ) {
    return null;
  }
  if (/%2f|%5c|\.\./i.test(parsed.pathname)) return null;
  const parts = parsed.pathname.split("/").filter(Boolean);
  if (parts.length < 5 || parts[0] !== cloud) return null;
  if (!["image", "raw", "video"].includes(parts[1]) || parts[2] !== "upload") return null;
  const rest = /^v\d+$/.test(parts[3]) ? parts.slice(4) : parts.slice(3);
  if (rest.length !== 2 || rest[0] !== folder || !rest[1]) return null;
  const name = rest[1].replace(/\.[a-zA-Z0-9]+$/, "");
  if (!name || !/^[a-zA-Z0-9_-]+$/.test(name)) return null;
  return `${folder}/${name}`;
}

export function isChatAttachmentUrl(url: string): boolean {
  return parseCloudinaryUrl(url, "alma_chat_attachments") !== null;
}
