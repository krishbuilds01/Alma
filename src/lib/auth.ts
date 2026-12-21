import { betterAuth } from "better-auth";
import { mongodbAdapter } from "@better-auth/mongo-adapter";
import { emailOTP, twoFactor } from "better-auth/plugins";
import { MongoClient } from "mongodb";
import { DEFAULT_INSTITUTION_NAME } from "@/lib/config";
import { buildAlmaEmailHtml, buildEmailUrl, escapeHtml, sendAlmaEmail } from "@/lib/email";

const required = (key: string) => {
  const value = process.env[key];
  if (!value) throw new Error(`Missing environment variable: ${key}`);
  if (
    key === "BETTER_AUTH_SECRET" &&
    process.env.NODE_ENV === "production" &&
    (value.length < 32 || value === "default_development_secret_change_me")
  ) {
    throw new Error("BETTER_AUTH_SECRET is missing or invalid.");
  }
  return value;
};

const globalForMongo = globalThis as typeof globalThis & {
  __almaBetterAuthMongoClient?: MongoClient;
};

function getMongoDb(): ReturnType<MongoClient["db"]> {
  if (!globalForMongo.__almaBetterAuthMongoClient) {
    const uri = required("MONGODB_URI");
    const parsedTimeout = Number(process.env.MONGODB_SERVER_SELECTION_TIMEOUT_MS);
    const serverSelectionTimeoutMS =
      Number.isFinite(parsedTimeout) && parsedTimeout >= 1000 ? parsedTimeout : 12000;
    globalForMongo.__almaBetterAuthMongoClient = new MongoClient(uri, {
      maxPoolSize: 10,
      minPoolSize: 0,
      serverSelectionTimeoutMS,
      connectTimeoutMS: 10000,
      socketTimeoutMS: 30000,
      maxIdleTimeMS: 60000,
      ...(uri.startsWith("mongodb+srv://") ? { family: 4 } : {}),
    });
  }
  return globalForMongo.__almaBetterAuthMongoClient.db(process.env.MONGODB_DB || "alumni_network");
}

export const db = new Proxy({} as ReturnType<MongoClient["db"]>, {
  get(_target, prop) {
    const targetDb = getMongoDb();
    const value = Reflect.get(targetDb, prop, targetDb);
    return typeof value === "function" ? value.bind(targetDb) : value;
  },
});

function createAuth() {
  const trustedOrigins = Array.from(
    new Set(
      [
        ...(process.env.AUTH_TRUSTED_ORIGINS || "").split(","),
        process.env.PRODUCTION_APP_URL || "",
      ]
        .map((origin) => origin.trim())
        .filter(Boolean)
    )
  );

  return betterAuth({
  appName: "Alumni Mentorship Network",
  baseURL: required("BETTER_AUTH_URL"),
  secret: required("BETTER_AUTH_SECRET"),
  database: mongodbAdapter(db),
  trustedOrigins,
  emailAndPassword: { enabled: true, requireEmailVerification: true },
  emailVerification: { sendOnSignUp: true },
  user: {
    additionalFields: {
      role: { type: "string", required: false, defaultValue: "student", input: false },
      institutionId: { type: "string", required: false, input: false },
    },
  },
  session: { expiresIn: 7 * 24 * 60 * 60, updateAge: 24 * 60 * 60, cookieCache: { enabled: false } },
  advanced: {
    useSecureCookies: process.env.NODE_ENV === "production",
    defaultCookieAttributes: { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" },
  },
  plugins: [
    emailOTP({
      otpLength: 6,
      expiresIn: 300,
      allowedAttempts: 3,
      disableSignUp: true,
      overrideDefaultEmailVerification: true,
      sendVerificationOnSignUp: true,
      storeOTP: "hashed",
      rateLimit: { window: 60, max: 3 },
      async sendVerificationOTP({ email, otp, type }) {
        const loginUrl = buildEmailUrl("/login");
        const modeLabel = type === "sign-in" ? "sign-in" : "verification";
        const { error, skipped } = await sendAlmaEmail({
          apiKey: required("RESEND_API_KEY"),
          to: email,
          subject: "Your Alumni Network verification code",
          text: `Your ${modeLabel} code is ${otp}. It expires in 5 minutes.\n\nOpen Alma Sign-In: ${loginUrl}`,
          html: buildAlmaEmailHtml({
            previewText: `Your Alma ${modeLabel} code is ${otp}.`,
            institutionName: DEFAULT_INSTITUTION_NAME,
            ctaLabel: "Open Alma Portal",
            ctaPath: "/login",
            ctaVariant: "dark",
            bodyHtml: `
              <h2 style="margin: 0 0 12px 0; font-size: 20px; font-weight: 700; color: #1c1917;">Your ${escapeHtml(modeLabel)} code</h2>
              <p style="font-size: 15px; margin: 0 0 18px 0; color: #334155;">Use the one-time code below to continue on the ${escapeHtml(DEFAULT_INSTITUTION_NAME)} Alumni Mentorship Network.</p>
              <div style="background-color: #fff7ed; border: 1px solid #fed7aa; border-radius: 12px; padding: 18px 20px; text-align: center; margin: 20px 0;">
                <p style="margin: 0 0 6px 0; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.12em; color: #c2410c;">Verification Code</p>
                <p style="margin: 0; font-size: 32px; font-weight: 800; letter-spacing: 0.22em; color: #1c1917; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;">${escapeHtml(otp)}</p>
                <p style="margin: 8px 0 0 0; font-size: 12px; color: #64748b;">Expires in 5 minutes</p>
              </div>
            `,
          }),
        });
        if (error || skipped) throw new Error("Unable to send verification email");
      },
    }),
    twoFactor({
      issuer: "Alumni Mentorship Network",
      allowPasswordless: true,
      totpOptions: { digits: 6, period: 30 },
      otpOptions: { sendOTP: async ({ user, otp }) => {
        const loginUrl = buildEmailUrl("/login");
        const { error, skipped } = await sendAlmaEmail({
          apiKey: required("RESEND_API_KEY"),
          to: user.email,
          subject: "Your administrator sign-in code",
          text: `Your one-time code is ${otp}.\n\nOpen Alma Sign-In: ${loginUrl}`,
          html: buildAlmaEmailHtml({
            previewText: `Your administrator sign-in code is ${otp}.`,
            institutionName: DEFAULT_INSTITUTION_NAME,
            ctaLabel: "Open Alma Admin Portal",
            ctaPath: "/login",
            ctaVariant: "dark",
            bodyHtml: `
              <h2 style="margin: 0 0 12px 0; font-size: 20px; font-weight: 700; color: #1c1917;">Administrator Two-Factor Verification</h2>
              <p style="font-size: 15px; margin: 0 0 18px 0; color: #334155;">Enter the one-time verification code below to finish signing in to the ${escapeHtml(DEFAULT_INSTITUTION_NAME)} Alma command portal.</p>
              <div style="background-color: #fff7ed; border: 1px solid #fed7aa; border-radius: 12px; padding: 18px 20px; text-align: center; margin: 20px 0;">
                <p style="margin: 0 0 6px 0; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.12em; color: #c2410c;">One-Time Code</p>
                <p style="margin: 0; font-size: 32px; font-weight: 800; letter-spacing: 0.22em; color: #1c1917; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;">${escapeHtml(otp)}</p>
              </div>
            `,
          }),
        });
        if (error || skipped) throw new Error("Unable to send verification email");
      } },
    }),
  ],
  databaseHooks: {
    user: { create: { before: async (user) => ({ data: { ...user, role: process.env.DEFAULT_USER_ROLE || "student" } }) } },
  },
  });
}

let instance: ReturnType<typeof createAuth> | undefined;
export function getAuth() {
  if (!instance) instance = createAuth();
  return instance;
}
