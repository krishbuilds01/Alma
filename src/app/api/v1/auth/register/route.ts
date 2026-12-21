import { NextResponse } from "next/server";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { connectDB, isDatabaseUnavailableError } from "@/lib/db";
import {
  User,
  StudentProfile,
  MentorProfile,
  AlumniProfile,
  MentorCapacity,
} from "@/lib/models";
import { Action } from "@/lib/models/Tasks";
import {
  VerificationRequest,
  VerificationDocument,
} from "@/lib/models/Verification";
import { uploadVerificationDocumentToCloudinary } from "@/lib/cloudinary";
import { signAccessToken, generateRefreshToken } from "@/lib/app-tokens";
import { shouldUseSecureCookies } from "@/lib/token-verify";
import { syncMentorProfileToMlService } from "@/lib/recommendation/sync";
import { checkOriginIfPresent, rateLimit } from "@/lib/auth-security";
import { MAX_MENTEES_PER_MENTOR } from "@/lib/config";
import { getCached } from "@/lib/redis";
import { Institution } from "@/lib/models/Institution";
import { getSafeRequestId, logApiException } from "@/lib/api-error-logging";

export const runtime = "nodejs";

const ALLOWED_DOC_MIMES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
]);
const MAX_VERIFICATION_DOC_BYTES = 5 * 1024 * 1024; // 5 MB

const registerSchema = z.object({
  email: z.string().trim().email("Invalid email address"),
  password: z.string().min(8, "Password must be at least 8 characters long"),
  role: z.enum(["student", "alumni"]).default("student"),
  fullName: z.string().trim().optional(),
  name: z.string().trim().optional(),
  institutionId: z.string().trim().optional(),
  // Student fields
  careerInterests: z.string().trim().optional(),
  rolesExploring: z.string().trim().optional(),
  industriesCurious: z.string().trim().optional(),
  targetIndustries: z.array(z.string()).optional(),
  skillsToDevelop: z.array(z.string()).optional(),
  major: z.string().trim().optional(),
  graduationYear: z.union([z.string(), z.number()]).optional(),
  // Alumni fields
  institutionalId: z.string().trim().optional(),
  currentRole: z.string().trim().optional(),
  company: z.string().trim().optional(),
  jobTitle: z.string().trim().optional(),
  industry: z.string().trim().optional(),
  professionalHeadline: z.string().trim().optional(),
  headline: z.string().trim().optional(),
  mentoringInterests: z.string().trim().optional(),
  expertiseTags: z.array(z.string()).optional(),
});

export async function POST(request: Request) {
  const requestId = getSafeRequestId(request.headers);
  try {
    if (!checkOriginIfPresent(request)) {
      return NextResponse.json({ error: "Untrusted request origin" }, { status: 403 });
    }
    const allowed = await rateLimit(request, 10, 60);
    if (!allowed) {
      return NextResponse.json(
        { error: "Too many registration attempts. Please try again shortly." },
        { status: 429 }
      );
    }

    const contentType = request.headers.get("content-type") || "";
    let rawData: Record<string, unknown> = {};
    let idProofFile: File | null = null;
    let extraDocumentFile: File | null = null;
    let faceCaptureFile: File | null = null;

    if (contentType.includes("multipart/form-data")) {
      let formData: FormData;
      try {
        formData = await request.formData();
      } catch {
        return NextResponse.json({ error: "Invalid multipart form data" }, { status: 400 });
      }
      for (const [key, value] of formData.entries()) {
        if (key === "idProof" && value instanceof File) {
          idProofFile = value;
        } else if (key === "extraDocument" && value instanceof File) {
          extraDocumentFile = value;
        } else if (key === "faceCapture" && value instanceof File) {
          faceCaptureFile = value;
        } else if (typeof value === "string") {
          rawData[key] = value;
        }
      }
    } else {
      rawData = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    }

    const parsed = registerSchema.safeParse(rawData);

    if (!parsed.success) {
      const firstError = parsed.error.issues[0]?.message || "Invalid registration data";
      return NextResponse.json({ error: firstError }, { status: 400 });
    }

    const {
      email,
      password,
      role,
      fullName,
      name,
      institutionId,
      careerInterests,
      rolesExploring,
      industriesCurious,
      targetIndustries,
      skillsToDevelop,
      major,
      graduationYear,
      institutionalId,
      currentRole,
      company,
      jobTitle,
      industry,
      professionalHeadline,
      headline,
      mentoringInterests,
      expertiseTags,
    } = parsed.data;

    const normalizedEmail = email.toLowerCase().trim();

    if (process.env.NODE_ENV === "production") {
      const emailVerified = await getCached<boolean>(`auth:email-verified:${normalizedEmail}`);
      if (!emailVerified) {
        return NextResponse.json(
          { error: "Please verify your email address with a verification code before registering." },
          { status: 403 }
        );
      }
    }

    if (role === "alumni") {
      if (!faceCaptureFile || faceCaptureFile.size === 0) {
        return NextResponse.json(
          { error: "Live camera face capture is required for alumni registration." },
          { status: 400 }
        );
      }
      if (faceCaptureFile.type && !faceCaptureFile.type.toLowerCase().startsWith("image/")) {
        return NextResponse.json(
          { error: "Live face capture must be a valid image file." },
          { status: 400 }
        );
      }
    }

    for (const file of [idProofFile, extraDocumentFile, faceCaptureFile]) {
      if (file && file.size > 0) {
        if (file.size > MAX_VERIFICATION_DOC_BYTES) {
          return NextResponse.json(
            { error: "Verification document exceeds the 5MB size limit." },
            { status: 400 }
          );
        }
        if (file.type && !ALLOWED_DOC_MIMES.has(file.type.toLowerCase())) {
          return NextResponse.json(
            { error: "Unsupported document format. Please upload a PDF, JPEG, PNG, or WEBP file." },
            { status: 400 }
          );
        }
      }
    }

    const rawGradYear =
      graduationYear !== undefined && graduationYear !== ""
        ? Number(graduationYear)
        : role === "student"
        ? new Date().getFullYear() + 2
        : new Date().getFullYear();
    if (!Number.isFinite(rawGradYear) || rawGradYear < 1950 || rawGradYear > 2100) {
      return NextResponse.json({ error: "Invalid graduation year provided" }, { status: 400 });
    }
    const parsedGradYear = Math.floor(rawGradYear);

    const resolvedName =
      fullName?.trim() ||
      name?.trim() ||
      normalizedEmail.split("@")[0] ||
      (role === "alumni" ? "Alumni Mentor" : "Student");

    let resolvedInstitution = "INST-001";
    await connectDB();
    if (institutionId && institutionId.trim() && institutionId.trim() !== "Lovely Professional University") {
      const candidateInst = institutionId.trim();
      if (candidateInst !== "INST-001") {
        const instDoc = await Institution.findOne({ code: candidateInst }).select("code").lean();
        if (!instDoc) {
          return NextResponse.json({ error: "Invalid or unrecognized institution identifier" }, { status: 400 });
        }
        resolvedInstitution = instDoc.code;
      }
    }

    const existingUser = await User.findOne({ email: normalizedEmail });
    if (existingUser) {
      return NextResponse.json(
        { error: "User already exists with this email address" },
        { status: 400 }
      );
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    // Prepare role-specific profile payloads
    let studentProfilePayload: Record<string, unknown> | undefined = undefined;
    let mentorProfilePayload: Record<string, unknown> | undefined = undefined;

    if (role === "student") {
      const parsedTargetIndustries =
        targetIndustries && targetIndustries.length > 0
          ? targetIndustries
          : industriesCurious
          ? industriesCurious
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean)
          : ["Technology"];

      const parsedSkillsToDevelop =
        skillsToDevelop && skillsToDevelop.length > 0
          ? skillsToDevelop
          : careerInterests
          ? careerInterests
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean)
          : [];

      const parsedMajor =
        major?.trim() || (rolesExploring?.trim() ? rolesExploring.trim() : "Undergraduate Student");

      studentProfilePayload = {
        bio: careerInterests ? `Exploring ${careerInterests}` : "",
        major: parsedMajor,
        graduationYear: parsedGradYear,
        targetIndustries: parsedTargetIndustries,
        skillsToDevelop: parsedSkillsToDevelop,
        skills: parsedSkillsToDevelop,
        projects: [],
        experience: [],
        totalPoints: 0,
      };
    } else if (role === "alumni") {
      const parsedJobTitle = currentRole?.trim() || jobTitle?.trim() || "Mentor";
      const parsedCompany = company?.trim() || "Independent";
      const parsedIndustry = industry?.trim() || "Technology";
      const parsedHeadline =
        professionalHeadline?.trim() ||
        headline?.trim() ||
        (currentRole?.trim() ? `${currentRole.trim()} · Alma Mentor` : "Alma Verified Mentor");
      const parsedBio = mentoringInterests?.trim()
        ? `Interested in mentoring students on: ${mentoringInterests.trim()}`
        : "";

      const parsedTags =
        expertiseTags && expertiseTags.length > 0
          ? expertiseTags
          : mentoringInterests
          ? mentoringInterests
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean)
          : ["Career Guidance", "Mentorship"];

      const parsedSkills = parsedTags.map((name) => ({ name, endorsements: 0 }));

      mentorProfilePayload = {
        jobTitle: parsedJobTitle,
        company: parsedCompany,
        industry: parsedIndustry,
        headline: parsedHeadline,
        bio: parsedBio,
        availability: "open",
        expertiseTags: parsedTags,
        skills: parsedSkills,
        mentorshipAreas: [
          {
            title: "Career & Technical Guidance",
            description: `Mentoring in ${parsedIndustry} and ${parsedJobTitle} pathways.`,
          },
        ],
        experience: [],
        featuredWork: [],
        totalMentees: 0,
        sessionsCompleted: 0,
        isVerified: false,
      };
    }

    const user = await User.create({
      email: normalizedEmail,
      password: hashedPassword,
      name: resolvedName,
      role,
      institutionId: resolvedInstitution,
      studentProfile: studentProfilePayload,
      mentorProfile: mentorProfilePayload,
      verificationStatus: role === "alumni" ? "pending" : "verified",
      isVerified: role === "alumni" ? false : true,
    });

    const userId = String(user._id);

    // Create standalone documents in matching collections
    if (role === "student" && studentProfilePayload) {
      await StudentProfile.findOneAndUpdate(
        { userId: user._id },
        { $set: { userId: user._id, ...studentProfilePayload } },
        { upsert: true }
      );

      // Seed 3 interactive real starter tasks in MongoDB for the new student
      await Action.insertMany([
        {
          studentId: user._id,
          title: "Explore verified alumni mentors in your focus industries",
          dueDate: new Date(Date.now() + 86400000 * 2),
          completed: false,
          addedBy: "mentor",
          pointsAwarded: false,
          status: "active",
        },
        {
          studentId: user._id,
          title: "Review career goals and update your student skills profile",
          dueDate: new Date(Date.now() + 86400000 * 4),
          completed: false,
          addedBy: "mentor",
          pointsAwarded: false,
          status: "active",
        },
        {
          studentId: user._id,
          title: "Draft questions and schedule your first 1-on-1 mentorship consultation",
          dueDate: new Date(Date.now() + 86400000 * 6),
          completed: false,
          addedBy: "student",
          pointsAwarded: false,
          status: "active",
        },
      ]);
    } else if (role === "alumni" && mentorProfilePayload) {
      await MentorProfile.findOneAndUpdate(
        { userId: user._id },
        { $set: { userId: user._id, ...mentorProfilePayload, isVerified: false } },
        { upsert: true }
      );

      await AlumniProfile.findOneAndUpdate(
        { userId: user._id },
        { $set: { userId: user._id, ...mentorProfilePayload, isVerified: false } },
        { upsert: true }
      );

      // Enforce Invariant 1: Ensure mentor capacity document exists (acceptingRequests is false until verified!)
      const maxLimit = MAX_MENTEES_PER_MENTOR;
      await MentorCapacity.findOneAndUpdate(
        { mentorId: user._id },
        {
          $set: {
            mentorId: user._id,
            maxMentees: maxLimit,
            activeMentees: 0,
            acceptingRequests: false,
          },
        },
        { upsert: true }
      );

      // Persist initial mentor profile & embedding in SQLite store (never computed at search time)
      void syncMentorProfileToMlService(userId);

      // Process uploaded documents and create VerificationRequest
      const docIds: string[] = [];

      // Helper function to upload file safely
      const processUpload = async (
        file: File,
        docType: "institutional_id_proof" | "additional_document" | "live_face_capture"
      ) => {
        try {
          const bytes = await file.arrayBuffer();
          const buffer = Buffer.from(bytes);
          const uploadRes = await uploadVerificationDocumentToCloudinary(buffer, file.name);

          let fileUrl: string;
          let objectKey: string;

          if (uploadRes.success && uploadRes.data?.secure_url) {
            fileUrl = uploadRes.data.secure_url;
            objectKey = uploadRes.data.public_id;
          } else {
            if (buffer.byteLength > 2 * 1024 * 1024) {
              throw new Error("Verification file upload failed and exceeds local fallback size");
            }
            // Safe bounded fallback data-URI if Cloudinary is not configured or offline
            const mimeType = file.type || "application/pdf";
            fileUrl = `data:${mimeType};base64,${buffer.toString("base64")}`;
            objectKey = `doc_${Date.now()}_${file.name.replace(/[^a-zA-Z0-9_-]/g, "_")}`;
          }

          const doc = await VerificationDocument.create({
            institutionId: resolvedInstitution,
            userId: user._id,
            documentType: docType,
            objectKey,
            fileName: file.name,
            fileUrl,
            declaredContentType: file.type || "application/pdf",
            sizeBytes: file.size,
            status: "pending_upload",
            uploadedAt: new Date(),
          });

          return String(doc._id);
        } catch (uploadErr) {
          console.error(`[Upload Error] for ${docType}:`, uploadErr);
          return null;
        }
      };

      if (idProofFile && idProofFile.size > 0) {
        const idDocId = await processUpload(idProofFile, "institutional_id_proof");
        if (idDocId) docIds.push(idDocId);
      }

      if (extraDocumentFile && extraDocumentFile.size > 0) {
        const extraDocId = await processUpload(extraDocumentFile, "additional_document");
        if (extraDocId) docIds.push(extraDocId);
      }

      if (faceCaptureFile && faceCaptureFile.size > 0) {
        const faceDocId = await processUpload(faceCaptureFile, "live_face_capture");
        if (faceDocId) docIds.push(faceDocId);
      }

      const resolvedIdentifier = institutionalId?.trim() || `LPU-ALUM-${parsedGradYear}-${Date.now().toString().slice(-4)}`;

      const verifReq = await VerificationRequest.create({
        institutionId: resolvedInstitution,
        alumnusId: user._id,
        userId: user._id,
        institutionalIdentifier: resolvedIdentifier,
        graduationYear: parsedGradYear,
        degree: currentRole?.trim() || jobTitle?.trim() || "Alumni Mentor",
        status: "pending",
        submittedAt: new Date(),
        documents: docIds,
      });

      // Link verificationRequestId to documents
      if (docIds.length > 0) {
        await VerificationDocument.updateMany(
          { _id: { $in: docIds } },
          { $set: { verificationRequestId: verifReq._id } }
        );
      }
    }

    const accessToken = await signAccessToken({
      id: userId,
      email: user.email,
      role: user.role,
      institutionId: user.institutionId,
    });
    const refreshToken = await generateRefreshToken(userId);

    const response = NextResponse.json(
      {
        user: {
          id: userId,
          email: user.email,
          name: user.name,
          role: user.role,
          verificationStatus: user.verificationStatus,
          isVerified: user.isVerified,
          createdAt: user.createdAt,
        },
      },
      { status: 201 }
    );

    const secureCookie = shouldUseSecureCookies(request);
    const SESSION_MAX_AGE = 7 * 24 * 60 * 60; // 7 days (604,800 seconds)

    response.cookies.set("access_token", accessToken, {
      httpOnly: true,
      secure: secureCookie,
      sameSite: "lax",
      maxAge: SESSION_MAX_AGE,
      path: "/",
    });

    response.cookies.set("refresh_token", refreshToken, {
      httpOnly: true,
      secure: secureCookie,
      sameSite: "lax",
      maxAge: 30 * 24 * 60 * 60,
      path: "/",
    });

    return response;
  } catch (error) {
    await logApiException(error, { route: "/api/v1/auth/register", method: "POST", requestId, statusCode: isDatabaseUnavailableError(error) ? 503 : 500 });
    if (isDatabaseUnavailableError(error)) {
      return NextResponse.json(
        { error: "Service temporarily unavailable due to a database connection issue. Please try again shortly." },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: "Internal server error during registration" },
      { status: 500 }
    );
  }
}
