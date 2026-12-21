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

export async function GET(request: NextRequest) {
  try {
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

    const searchParams = request.nextUrl.searchParams;
    const fileUrl = searchParams.get("url");
    const rawFilename = searchParams.get("filename") || "attachment";
    const isInline = searchParams.get("inline") === "true";

    if (!fileUrl) {
      return NextResponse.json({ error: "Missing file URL" }, { status: 400 });
    }

    const attachmentPublicId = extractCloudinaryPublicId(fileUrl);
    if (!isAllowedStorageUrl(fileUrl) || !attachmentPublicId?.startsWith("alma_chat_attachments/")) {
      return NextResponse.json(
        { error: "Forbidden: Only authorized storage attachment URLs may be downloaded" },
        { status: 403 }
      );
    }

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
      status: "active",
      isDeleted: { $ne: true },
    })
      .select("_id mentorId studentId status")
      .lean();

    const mentorshipIds = userMentorships.map((m) => m._id);
    const [matchingMessage, matchingNote] = await Promise.all([
      mentorshipIds.length > 0
        ? Message.findOne({ mentorshipId: { $in: mentorshipIds }, fileUrl, isDeleted: { $ne: true }, deletedAt: null }).select("_id").lean()
        : null,
      userMentorships.length > 0
        ? SharedNote.findOne({
            fileUrl,
            $or: userMentorships.flatMap((m) => [
              { mentorId: m.mentorId, menteeId: m.studentId },
              { mentorId: m.mentorId, isAllMentees: true },
            ]),
          })
            .select("_id")
            .lean()
        : null,
    ]);

    if (!matchingMessage && !matchingNote) {
      return NextResponse.json(
        { error: "Forbidden: You are not authorized to access this attachment" },
        { status: 403 }
      );
    }

    const cleanFilename = rawFilename.replace(/["\r\n\\]/g, "_").trim() || "attachment";
    const fallbackMime = getMimeType(cleanFilename);

    const publicId = attachmentPublicId;
    let fetchTargetUrl = fileUrl;

    if (publicId) {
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

    const contentDisposition = `${dispositionType}; filename="${cleanFilename}"; filename*=UTF-8''${encodeURIComponent(cleanFilename)}`;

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
