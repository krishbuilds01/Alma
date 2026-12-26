import mongoose from "mongoose";
import { MongoClient } from "mongodb";

/**
 * Shape of the global mongoose connection cache.
 * Prevents multiple connections during hot-reload in development.
 */
interface MongooseCache {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
  listenersRegistered?: boolean;
  isReplSetCached?: boolean | null;
}

declare global {
  var mongooseCache: MongooseCache | undefined;
}

const cached: MongooseCache = global.mongooseCache || { conn: null, promise: null };

if (!global.mongooseCache) {
  global.mongooseCache = cached;
}

const DB_CONNECTION_ERROR_NAMES = new Set([
  "DatabaseUnavailableError",
  "MongooseServerSelectionError",
  "MongoServerSelectionError",
  "MongoNetworkError",
  "MongoNetworkTimeoutError",
  "MongoWaitQueueTimeoutError",
]);

/**
 * Plain serializable Error raised when MongoDB cannot be reached.
 * Deliberately omits Mongoose/driver class instances (e.g. TopologyDescription, Set)
 * so Next.js Server Component error boundaries never fail RSC serialization.
 */
export class DatabaseUnavailableError extends Error {
  readonly code = "DB_UNAVAILABLE";

  constructor(message = "Database service is temporarily unavailable. Please verify connectivity and try again.") {
    super(message);
    this.name = "DatabaseUnavailableError";
  }
}

export function isDatabaseUnavailableError(error: unknown): boolean {
  if (error instanceof DatabaseUnavailableError) return true;
  if (!error || typeof error !== "object") return false;
  if ("digest" in error) return false;
  const record = error as {
    name?: unknown;
    code?: unknown;
    syscall?: unknown;
    hostname?: unknown;
    message?: unknown;
  };
  if (record.code === "DB_UNAVAILABLE") return true;
  if (typeof record.name === "string" && DB_CONNECTION_ERROR_NAMES.has(record.name)) {
    return true;
  }
  if (
    record.syscall === "querySrv" ||
    (typeof record.hostname === "string" && record.hostname.includes("_mongodb._tcp")) ||
    (typeof record.message === "string" && /querySrv|_mongodb\._tcp/i.test(record.message))
  ) {
    return true;
  }
  return false;
}

export function toPlainDatabaseError(error: unknown): Error {
  if (error instanceof Error && "digest" in error) {
    return error;
  }
  if (error instanceof DatabaseUnavailableError) {
    return error;
  }
  if (isDatabaseUnavailableError(error)) {
    const rawMsg = error instanceof Error ? error.message : String(error);
    const isAtlasHint = /whitelist|ReplicaSetNoPrimary|Could not connect to any servers/i.test(rawMsg);
    return new DatabaseUnavailableError(
      isAtlasHint
        ? "Could not connect to the MongoDB cluster. Check network access / Atlas IP whitelist and try again."
        : "Database service is temporarily unavailable. Please try again in a moment."
    );
  }
  return error instanceof Error ? error : new Error(String(error));
}

/**
 * Establishes (or reuses) a cached Mongoose connection to MongoDB.
 * Uses global caching to survive Next.js hot-module reloads without leaking connections.
 *
 * @returns The connected Mongoose instance.
 * @throws {Error} If MONGODB_URI is missing from environment variables.
 */
export async function connectDB(): Promise<typeof mongoose> {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error("MONGODB_URI is not defined in environment variables");
  }

  // Return existing connection immediately only if still connected
  if (cached.conn && mongoose.connection.readyState === 1) {
    return cached.conn;
  }

  if (mongoose.connection.readyState !== 1) {
    cached.conn = null;
    cached.isReplSetCached = null;
  }

  if (!cached.listenersRegistered) {
    cached.listenersRegistered = true;
    mongoose.connection.on("disconnected", () => {
      cached.conn = null;
      cached.promise = null;
      cached.isReplSetCached = null;
    });
    mongoose.connection.on("error", () => {
      cached.conn = null;
      cached.promise = null;
      cached.isReplSetCached = null;
    });
  }

  if (!cached.promise) {
    const parsedTimeout = Number(process.env.MONGODB_SERVER_SELECTION_TIMEOUT_MS);
    const serverSelectionTimeoutMS =
      Number.isFinite(parsedTimeout) && parsedTimeout >= 1000 ? parsedTimeout : 12000;

    const opts: mongoose.ConnectOptions = {
      bufferCommands: false,
      dbName: process.env.MONGODB_DB || "alumni_network",
      maxPoolSize: 25,
      minPoolSize: process.env.NODE_ENV === "production" ? 5 : 1,
      serverSelectionTimeoutMS,
      connectTimeoutMS: 10000,
      socketTimeoutMS: 30000,
      maxIdleTimeMS: 60000,
      heartbeatFrequencyMS: 10000,
      ...(uri.startsWith("mongodb+srv://") ? { family: 4 } : {}),
    };

    const connectWithRetry = async (): Promise<typeof mongoose> => {
      if (mongoose.connection.readyState === 3) {
        await mongoose.disconnect().catch(() => {});
      }
      try {
        return await mongoose.connect(uri, opts);
      } catch (firstErr) {
        if (!isDatabaseUnavailableError(firstErr)) {
          throw firstErr;
        }
        await mongoose.disconnect().catch(() => {});
        await new Promise((resolve) => setTimeout(resolve, 350));
        return await mongoose.connect(uri, opts);
      }
    };

    cached.promise = connectWithRetry()
      .then((instance) => {
        cached.conn = instance;
        return instance;
      })
      .finally(() => {
        cached.promise = null;
      });
  }

  try {
    cached.conn = await cached.promise;
  } catch (error) {
    // Reset cached handles so the next call retries cleanly
    cached.promise = null;
    cached.conn = null;
    cached.isReplSetCached = null;
    console.error(
      "[DB connectDB] Connection failure:",
      error instanceof Error ? error.message : String(error)
    );
    throw toPlainDatabaseError(error);
  }

  return cached.conn;
}

/**
 * Checks if the connected MongoDB instance is a replica set or mongos capable of multi-document transactions.
 */
export async function isReplicaSet(): Promise<boolean> {
  if (cached.isReplSetCached !== null && cached.isReplSetCached !== undefined) {
    return cached.isReplSetCached;
  }
  try {
    const admin = mongoose.connection.db?.admin();
    if (!admin) return false;
    const hello = await admin.command({ hello: 1 });
    const isRepl = Boolean(hello.setName || hello.hosts);
    cached.isReplSetCached = isRepl;
    return isRepl;
  } catch {
    return false;
  }
}

/**
 * Safely starts a Mongoose transaction if supported by the connected MongoDB cluster (Replica Set / mongos).
 * Returns null if running against a standalone MongoDB instance without replica set support.
 *
 * @returns A started ClientSession with an active transaction, or null for standalone instances.
 */
export async function startSafeTransaction(): Promise<mongoose.ClientSession | null> {
  await connectDB();
  const repl = await isReplicaSet();
  if (!repl) {
    return null;
  }
  const session = await mongoose.startSession();
  session.startTransaction();
  return session;
}

export default connectDB;

const globalForMongo = globalThis as typeof globalThis & {
  __almaMongoClient?: MongoClient;
};

function getMongoDb(): ReturnType<MongoClient["db"]> {
  if (!globalForMongo.__almaMongoClient) {
    const uri = process.env.MONGODB_URI;
    if (!uri) throw new Error("Missing environment variable: MONGODB_URI");
    const parsedTimeout = Number(process.env.MONGODB_SERVER_SELECTION_TIMEOUT_MS);
    const serverSelectionTimeoutMS =
      Number.isFinite(parsedTimeout) && parsedTimeout >= 1000 ? parsedTimeout : 12000;
    globalForMongo.__almaMongoClient = new MongoClient(uri, {
      maxPoolSize: 10,
      minPoolSize: 0,
      serverSelectionTimeoutMS,
      connectTimeoutMS: 10000,
      socketTimeoutMS: 30000,
      maxIdleTimeMS: 60000,
      ...(uri.startsWith("mongodb+srv://") ? { family: 4 } : {}),
    });
  }
  return globalForMongo.__almaMongoClient.db(process.env.MONGODB_DB || "alumni_network");
}

export const db = new Proxy({} as ReturnType<MongoClient["db"]>, {
  get(_target, prop) {
    const targetDb = getMongoDb();
    const value = Reflect.get(targetDb, prop, targetDb);
    return typeof value === "function" ? value.bind(targetDb) : value;
  },
});
