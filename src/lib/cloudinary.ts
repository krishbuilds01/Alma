import { randomUUID } from "node:crypto";
import { v2 as cloudinary } from "cloudinary";

const cloudName =
  process.env.CLOUDINARY_CLOUD_NAME ||
  process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
const apiKey = process.env.CLOUDINARY_API_KEY;
const apiSecret = process.env.CLOUDINARY_API_SECRET;
const cloudinaryUrl = process.env.CLOUDINARY_URL;

const isConfigured = Boolean(cloudinaryUrl || (cloudName && apiKey && apiSecret));

if (cloudinaryUrl) {
  cloudinary.config({ url: cloudinaryUrl });
} else if (cloudName && apiKey && apiSecret) {
  cloudinary.config({
    cloud_name: cloudName,
    api_key: apiKey,
    api_secret: apiSecret,
    secure: true,
  });
}

export function extractCloudinaryPublicId(url?: string): string | undefined {
  if (!url || typeof url !== "string") return undefined;
  if (!url.includes("cloudinary.com") && !url.includes("res.cloudinary.com")) {
    return undefined;
  }

  try {
    const match = url.match(/\/upload\/(?:v\d+\/)?([^.#?]+)(?:\.[a-zA-Z0-9]+)?/);
    if (match && match[1]) {
      return match[1];
    }
  } catch {
  }
  return undefined;
}

export async function purgeCloudinaryAsset(
  publicId?: string,
  resourceType: "image" | "raw" | "video" = "image"
): Promise<{ success: boolean; result?: string; error?: string }> {
  if (!publicId || typeof publicId !== "string" || !publicId.trim()) {
    return { success: false, error: "No publicId provided for purge." };
  }

  const cleanPublicId = publicId.trim();
  if (!cleanPublicId.startsWith("alma_avatars/") && !cleanPublicId.startsWith("alma_banners/")) {
    return { success: false, error: "Refusing to purge non-avatar/banner asset." };
  }

  if (
    cleanPublicId.startsWith("demo") ||
    cleanPublicId === "placeholder" ||
    cleanPublicId === "default"
  ) {
    return { success: true, result: "skipped_reserved" };
  }

  if (!isConfigured) {
    console.warn(
      `[Cloudinary] Purge skipped for "${cleanPublicId}": Cloudinary API credentials not configured.`
    );
    return { success: false, error: "Cloudinary credentials not configured." };
  }

  try {
    let response = await cloudinary.uploader.destroy(cleanPublicId, {
      invalidate: true,
      resource_type: resourceType,
    });

    if (response.result === "not found" && resourceType === "image") {
      const rawResp = await cloudinary.uploader.destroy(cleanPublicId, {
        invalidate: true,
        resource_type: "raw",
      });
      if (rawResp.result === "ok") {
        response = rawResp;
      }
    }

    return {
      success: response.result === "ok" || response.result === "not found",
      result: response.result,
    };
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : "Unknown Cloudinary error";
    console.error(`[Cloudinary] Error purging asset "${cleanPublicId}":`, errMsg);
    return { success: false, error: errMsg };
  }
}

export interface CloudinaryUploadResult {
  secure_url: string;
  public_id: string;
  bytes: number;
  format?: string;
  resource_type: string;
}

export async function uploadChatAttachmentToCloudinary(
  buffer: Buffer,
  originalFilename: string
): Promise<{ success: boolean; data?: CloudinaryUploadResult; error?: string }> {
  if (!isConfigured) {
    return { success: false, error: "Cloudinary credentials not configured." };
  }

  void originalFilename;

  return new Promise((resolve) => {
    let settled = false;
    const finish = (res: { success: boolean; data?: CloudinaryUploadResult; error?: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(res);
    };

    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder: "alma_chat_attachments",
        resource_type: "auto",
        public_id: randomUUID(),
        overwrite: false,
      },
      (error, result) => {
        if (error || !result) {
          const errMsg = error?.message || "Failed to upload file to Cloudinary.";
          console.error("[Cloudinary] Upload failed:", errMsg);
          return finish({
            success: false,
            error: errMsg,
          });
        }
        finish({
          success: true,
          data: {
            secure_url: result.secure_url,
            public_id: result.public_id,
            bytes: result.bytes,
            format: result.format,
            resource_type: result.resource_type,
          },
        });
      }
    );

    const timer = setTimeout(() => {
      try {
        uploadStream.destroy(new Error("Cloudinary upload timed out"));
      } catch {
      }
      finish({ success: false, error: "Upload timed out. Please try again." });
    }, 25_000);

    uploadStream.on("error", (err) => {
      const errMsg = err instanceof Error ? err.message : "Cloudinary stream error";
      console.error("[Cloudinary] Stream error:", errMsg);
      finish({ success: false, error: errMsg });
    });

    uploadStream.end(buffer);
  });
}

export async function uploadVerificationDocumentToCloudinary(
  buffer: Buffer,
  originalFilename: string
): Promise<{ success: boolean; data?: CloudinaryUploadResult; error?: string }> {
  if (!isConfigured) {
    return { success: false, error: "Cloudinary credentials not configured." };
  }

  const extMatch = originalFilename.match(/\.([a-zA-Z0-9]+)$/);
  const ext = extMatch ? '.' + extMatch[1].toLowerCase() : "";

  return new Promise((resolve) => {
    let settled = false;
    const finish = (res: { success: boolean; data?: CloudinaryUploadResult; error?: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(res);
    };

    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder: "alma_verification_documents",
        resource_type: "auto",
        public_id: randomUUID() + ext,
        overwrite: false,
      },
      (error, result) => {
        if (error || !result) {
          const errMsg = error?.message || "Failed to upload verification document to Cloudinary.";
          console.error("[Cloudinary Verification] Upload failed:", errMsg);
          return finish({
            success: false,
            error: errMsg,
          });
        }
        finish({
          success: true,
          data: {
            secure_url: result.secure_url,
            public_id: result.public_id,
            bytes: result.bytes,
            format: result.format,
            resource_type: result.resource_type,
          },
        });
      }
    );

    const timer = setTimeout(() => {
      try {
        uploadStream.destroy(new Error("Cloudinary verification upload timed out"));
      } catch {
      }
      finish({ success: false, error: "Verification upload timed out." });
    }, 25_000);

    uploadStream.on("error", (err) => {
      const errMsg = err instanceof Error ? err.message : "Cloudinary stream error";
      console.error("[Cloudinary Verification] Stream error:", errMsg);
      finish({ success: false, error: errMsg });
    });

    uploadStream.end(buffer);
  });
}

export { cloudinary };
