import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import mongoose from "mongoose";
import { verifyAccess, getUserById } from "@/lib/app-tokens";
import { connectDB, isDatabaseUnavailableError } from "@/lib/db";
import { Message, SharedNote } from "@/lib/models/Communication";
import { Mentorship } from "@/lib/models/Mentorship";
import { cloudinary, extractCloudinaryPublicId } from "@/lib/cloudinary";
import { logApiRequestException } from "@/lib/api-error-logging";

export const dynamic = "force-dynamic";

const ALLOWED_INLINE_MIMES = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "text/plain",
]);

function isAllowedStorageUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return host === "res.cloudinary.com" || host.endsWith(".cloudinary.com");
  } catch {
    return false;
  }
}

function getMimeType(filename: string): string {
  const ext = filename.split(".").pop()?.toLowerCase();
  switch (ext) {
    case "pdf":
      return "application/pdf";
    case "png":
      return "image/png";
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "webp":
      return "image/webp";
    case "gif":
      return "image/gif";
    case "svg":
      return "image/svg+xml";
    case "ppt":
      return "application/vnd.ms-powerpoint";
    case "pptx":
      return "application/vnd.openxmlformats-officedocument.presentationml.presentation";
    case "doc":
      return "application/msword";
    case "docx":
      return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    case "xls":
      return "application/vnd.ms-excel";
    case "xlsx":
      return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    case "csv":
      return "text/csv";
    case "txt":
      return "text/plain";
    case "zip":
      return "application/zip";
    default:
      return "application/octet-stream";
  }
}

/**
 * Proxy Route for Chat File Downloads & In-Browser Previews
 *
 * Route: GET /api/v1/chat/download?url=<fileUrl>&filename=<name>&inline=<true|false>
 *
 * Solves:
 * 1. Cloudinary free-tier "deny or ACL failure (401)" on PDFs and ZIPs by signing the request server-side.
 * 2. Cross-origin browser download restrictions by proxying from the same origin.
 * 3. Enforces user authentication and custom original filename headers.
 */
export async function GET(request: NextRequest) {
  try {
    // 1. Verify user authentication
    let token: string | undefined;
    try {
      const cookieStore = await cookies();
      token = cookieStore.get("access_token")?.value;
    } catch {
      token = request.cookies.get("access_token")?.value;
    }
    if (!token) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const payload = await verifyAccess(token);
    if (!payload?.sub) {
      return NextResponse.json({ error: "Invalid session" }, { status: 401 });
    }

    // 2. Parse query parameters
    const searchParams = request.nextUrl.searchParams;
    const fileUrl = searchParams.get("url");
    const rawFilename = searchParams.get("filename") || "attachment";
    const isInline = searchParams.get("inline") === "true";

    if (!fileUrl) {
      return NextResponse.json({ error: "Missing file URL" }, { status: 400 });
    }

    if (!isAllowedStorageUrl(fileUrl)) {
      return NextResponse.json(
        { error: "Forbidden: Only authorized storage attachment URLs may be downloaded" },
        { status: 403 }
      );
    }

    // 2B. Verify caller exists in DB and is an authorized participant of a mentorship/note owning this attachment
    await connectDB();
    const dbUser = await getUserById(String(payload.sub));
    if (
      !dbUser ||
      (dbUser as { isDeleted?: boolean }).isDeleted === true ||
      (dbUser as { isSuspended?: boolean }).isSuspended === true ||
      (dbUser as { terminationStatus?: string }).terminationStatus === "pending_termination"
    ) {
      return NextResponse.json({ error: "Invalid session" }, { status: 401 });
    }
    const userId = String(dbUser._id);
    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return NextResponse.json({ error: "Invalid user session" }, { status: 401 });
    }
    const userObjId = new mongoose.Types.ObjectId(userId);
    const userMentorships = await Mentorship.find({
      $or: [{ studentId: userObjId }, { mentorId: userObjId }],
      isDeleted: { $ne: true },
    })
      .select("_id mentorId status")
      .lean();

    const mentorshipIds = userMentorships.map((m) => m._id);
    const activeMentorIds = userMentorships
      .filter((m) => m.status === "active")
      .map((m) => m.mentorId);

    const [matchingMessage, matchingNote] = await Promise.all([
      mentorshipIds.length > 0
        ? Message.findOne({ mentorshipId: { $in: mentorshipIds }, fileUrl, isDeleted: { $ne: true } }).select("_id").lean()
        : null,
      SharedNote.findOne({
        fileUrl,
        $or: [
          { mentorId: userObjId },
          { menteeId: userObjId },
          ...(activeMentorIds.length > 0 ? [{ mentorId: { $in: activeMentorIds }, isAllMentees: true }] : []),
        ],
      })
        .select("_id")
        .lean(),
    ]);

    if (!matchingMessage && !matchingNote) {
      return NextResponse.json(
        { error: "Forbidden: You are not authorized to access this attachment" },
        { status: 403 }
      );
    }

    const cleanFilename = rawFilename.replace(/["\r\n\\]/g, "_").trim() || "attachment";
    const fallbackMime = getMimeType(cleanFilename);

    // 3. Handle Cloudinary delivery with signed authorization to bypass ACL restrictions
    const publicId = extractCloudinaryPublicId(fileUrl);
    let fetchTargetUrl = fileUrl;

    if (publicId && publicId.startsWith("alma_chat_attachments/")) {
      const resourceTypeMatch = fileUrl.match(
        /cloudinary\.com\/(?:[^/]+\/)?(image|raw|video)\/upload/
      );
      const resourceType = (resourceTypeMatch ? resourceTypeMatch[1] : "image") as
        | "image"
        | "raw"
        | "video";

      const extMatch = fileUrl.match(/\.([a-zA-Z0-9]+)(?:\?.*)?$/);
      const format = extMatch ? extMatch[1] : cleanFilename.split(".").pop() || "pdf";

      try {
        // Generate signed private download URL using Cloudinary API Secret
        const signedUrl = cloudinary.utils.private_download_url(publicId, format, {
          resource_type: resourceType,
          type: "upload",
          attachment: false,
        });

        if (signedUrl && isAllowedStorageUrl(signedUrl)) {
          fetchTargetUrl = signedUrl;
        }
      } catch (signErr) {
        console.warn("[Chat Download] Failed to sign Cloudinary URL, falling back to direct URL:", signErr);
      }
    }

    // 4. Fetch the file buffer from Cloudinary with bounded timeout and strict redirect handling
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    let upstreamRes: Response;
    try {
      upstreamRes = await fetch(fetchTargetUrl, {
        signal: controller.signal,
        redirect: "manual",
      });
    } finally {
      clearTimeout(timer);
    }

    if (upstreamRes.status >= 300 && upstreamRes.status < 400) {
      return NextResponse.json({ error: "Upstream storage redirect rejected" }, { status: 502 });
    }

    if (!upstreamRes.ok) {
      console.error(
        `[Chat Download] Upstream fetch failed with status ${upstreamRes.status}`
      );
      return NextResponse.json(
        { error: `Failed to retrieve file from storage provider (${upstreamRes.status})` },
        { status: upstreamRes.status >= 500 ? 502 : upstreamRes.status }
      );
    }

    const rawContentType = (upstreamRes.headers.get("content-type") || fallbackMime).split(";")[0].trim().toLowerCase();
    const safeInline = isInline && ALLOWED_INLINE_MIMES.has(rawContentType);
    const contentType = rawContentType || fallbackMime;
    const dispositionType = safeInline ? "inline" : "attachment";

    // Encode filename for RFC 5987 compliance (supports non-ASCII characters & spaces)
    const contentDisposition = `${dispositionType}; filename="${cleanFilename}"; filename*=UTF-8''${encodeURIComponent(cleanFilename)}`;

    // 5. Stream response directly to client with strict content-type & sandbox protections
    return new NextResponse(upstreamRes.body, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": contentDisposition,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox",
        "Cache-Control": "private, max-age=86400",
      },
    });
  } catch (err: unknown) {
    await logApiRequestException(err, request, "/api/v1/chat/download", "GET", isDatabaseUnavailableError(err) ? 503 : 500);
    if (isDatabaseUnavailableError(err)) {
      return NextResponse.json({ error: "Database service temporarily unavailable" }, { status: 503 });
    }
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
