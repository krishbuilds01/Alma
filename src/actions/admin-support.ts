"use server";

import mongoose from "mongoose";
import { z } from "zod";
import { connectDB } from "@/lib/db";
import {
  PlatformSetting,
  SupportMessage,
  SupportTicket,
  SystemAlert,
  User,
  type ISupportMessage,
  type ISupportTicket,
  type ISystemAlert,
  type SupportTicketCategory,
  type SupportTicketPriority,
  type SupportTicketStatus,
} from "@/lib/models";
import { writeSystemLog } from "@/lib/models/SystemLog";
import {
  classifyAdminError,
  getAdminContext,
  type AdminActionErrorCode,
} from "@/lib/admin-context";
import { getOfficerContext } from "@/lib/officer-context";
import {
  evaluateOperationalAlerts,
  getPlatformOpsSettings,
  invalidatePlatformOpsSettingsCache,
  raiseSystemAlert,
  resolveAlertByFingerprint,
  type SerializedMaintenanceNotice,
  type SerializedPlatformOpsSettings,
} from "@/lib/admin-alerts";
import { broadcastAdminOpsEvent, broadcastSupportEvent } from "@/lib/pusher-server";

export interface SerializedSupportTicket {
  id: string;
  institutionId: string;
  officerId: string;
  officerName: string;
  officerEmail: string;
  subject: string;
  category: SupportTicketCategory;
  priority: SupportTicketPriority;
  status: SupportTicketStatus;
  assignedAdminEmail?: string;
  lastMessagePreview: string;
  lastMessageAt: string;
  lastMessageSenderRole: "officer" | "admin";
  unreadByAdmin: number;
  unreadByOfficer: number;
  resolvedAt: string | null;
  createdAt: string;
}

export interface SerializedSupportMessage {
  id: string;
  ticketId: string;
  senderId: string;
  senderName: string;
  senderRole: "officer" | "admin";
  body: string;
  createdAt: string;
}

export interface SerializedSystemAlert {
  id: string;
  fingerprint: string;
  severity: "info" | "warning" | "critical";
  category: "database" | "ml_service" | "quota" | "support" | "security";
  title: string;
  message: string;
  status: "open" | "acknowledged" | "resolved";
  lastEmailSentAt: string | null;
  acknowledgedBy: string | null;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
  createdAt: string;
}

function serializeTicket(doc: Partial<ISupportTicket> & { _id: unknown }): SerializedSupportTicket {
  return {
    id: String(doc._id),
    institutionId: doc.institutionId || "INST-001",
    officerId: String(doc.officerId || ""),
    officerName: doc.officerName || "University Officer",
    officerEmail: doc.officerEmail || "",
    subject: doc.subject || "",
    category: (doc.category as SupportTicketCategory) || "other",
    priority: (doc.priority as SupportTicketPriority) || "normal",
    status: (doc.status as SupportTicketStatus) || "open",
    assignedAdminEmail: doc.assignedAdminEmail,
    lastMessagePreview: doc.lastMessagePreview || "",
    lastMessageAt: doc.lastMessageAt
      ? new Date(doc.lastMessageAt).toISOString()
      : new Date().toISOString(),
    lastMessageSenderRole: doc.lastMessageSenderRole === "admin" ? "admin" : "officer",
    unreadByAdmin: typeof doc.unreadByAdmin === "number" ? doc.unreadByAdmin : 0,
    unreadByOfficer: typeof doc.unreadByOfficer === "number" ? doc.unreadByOfficer : 0,
    resolvedAt: doc.resolvedAt ? new Date(doc.resolvedAt).toISOString() : null,
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : new Date().toISOString(),
  };
}

function serializeMessage(
  doc: Partial<ISupportMessage> & { _id: unknown }
): SerializedSupportMessage {
  return {
    id: String(doc._id),
    ticketId: String(doc.ticketId || ""),
    senderId: String(doc.senderId || ""),
    senderName: doc.senderName || "User",
    senderRole: doc.senderRole === "admin" ? "admin" : "officer",
    body: doc.body || "",
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : new Date().toISOString(),
  };
}

function serializeAlert(doc: Partial<ISystemAlert> & { _id: unknown }): SerializedSystemAlert {
  return {
    id: String(doc._id),
    fingerprint: doc.fingerprint || "",
    severity:
      doc.severity === "critical" || doc.severity === "info" ? doc.severity : "warning",
    category:
      (doc.category as SerializedSystemAlert["category"]) || "support",
    title: doc.title || "",
    message: doc.message || "",
    status:
      doc.status === "acknowledged" || doc.status === "resolved" ? doc.status : "open",
    lastEmailSentAt: doc.lastEmailSentAt ? new Date(doc.lastEmailSentAt).toISOString() : null,
    acknowledgedBy: doc.acknowledgedBy || null,
    acknowledgedAt: doc.acknowledgedAt ? new Date(doc.acknowledgedAt).toISOString() : null,
    resolvedAt: doc.resolvedAt ? new Date(doc.resolvedAt).toISOString() : null,
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : new Date().toISOString(),
  };
}

const createTicketSchema = z
  .object({
    subject: z.string().trim().min(4, "Subject must be at least 4 characters.").max(160),
    category: z.enum(["bug", "access", "performance", "billing", "other"]),
    priority: z.enum(["normal", "high", "critical"]),
    message: z.string().trim().min(5, "Describe the issue before submitting.").max(4000),
  })
  .strict();

const messageBodySchema = z
  .object({
    ticketId: z.string().trim().refine((v) => mongoose.Types.ObjectId.isValid(v), "Invalid ticket ID."),
    body: z.string().trim().min(1, "Message cannot be empty.").max(4000),
  })
  .strict();

const ticketStatusSchema = z
  .object({
    ticketId: z.string().trim().refine((v) => mongoose.Types.ObjectId.isValid(v), "Invalid ticket ID."),
    status: z.enum(["open", "in_progress", "resolved"]),
  })
  .strict();

const updateOpsSettingsSchema = z
  .object({
    maintenanceEnabled: z.boolean(),
    maintenanceMessage: z.string().trim().min(5, "Notice message is too short.").max(500),
    maintenanceSeverity: z.enum(["info", "warning"]),
    alertEmailEnabled: z.boolean(),
  })
  .strict();

// ---------------------------------------------------------------------------
// Officer-Facing Support Actions
// ---------------------------------------------------------------------------

export async function getOfficerSupportData(selectedTicketId?: string): Promise<
  | {
      success: true;
      officer: { id: string; name: string; email: string; institutionId: string };
      tickets: SerializedSupportTicket[];
      activeTicketId: string | null;
      messages: SerializedSupportMessage[];
      maintenanceNotice: SerializedMaintenanceNotice;
    }
  | { success: false; error: string }
> {
  try {
    const ctx = await getOfficerContext();
    await connectDB();

    const [ticketDocs, settings, officerDoc] = await Promise.all([
      SupportTicket.find({ officerId: ctx.officerId })
        .sort({ lastMessageAt: -1 })
        .limit(50)
        .lean(),
      getPlatformOpsSettings(),
      User.findById(ctx.officerId).select("email").lean(),
    ]);

    const tickets = ticketDocs.map((t) => serializeTicket(t));
    const activeTicket =
      (selectedTicketId ? tickets.find((t) => t.id === selectedTicketId) : null) ||
      tickets[0] ||
      null;

    let messages: SerializedSupportMessage[] = [];
    if (activeTicket) {
      const msgDocs = await SupportMessage.find({ ticketId: activeTicket.id })
        .sort({ createdAt: 1 })
        .limit(200)
        .lean();
      messages = msgDocs.map((m) => serializeMessage(m));

      if (activeTicket.unreadByOfficer > 0) {
        await SupportTicket.updateOne(
          { _id: activeTicket.id, officerId: ctx.officerId },
          { $set: { unreadByOfficer: 0 } }
        );
        activeTicket.unreadByOfficer = 0;
      }
    }

    return {
      success: true,
      officer: {
        id: ctx.officerId,
        name: ctx.officerName,
        email: officerDoc?.email || "",
        institutionId: ctx.institutionId,
      },
      tickets,
      activeTicketId: activeTicket ? activeTicket.id : null,
      messages,
      maintenanceNotice: settings.maintenanceNotice,
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Unable to load support workspace.",
    };
  }
}

export async function getOfficerTicketMessages(ticketId: string): Promise<{
  success: boolean;
  ticket?: SerializedSupportTicket;
  messages?: SerializedSupportMessage[];
  error?: string;
}> {
  try {
    const ctx = await getOfficerContext();
    if (!mongoose.Types.ObjectId.isValid(ticketId)) {
      return { success: false, error: "Invalid support ticket identifier." };
    }
    await connectDB();

    const ticket = await SupportTicket.findOneAndUpdate(
      { _id: ticketId, officerId: ctx.officerId },
      { $set: { unreadByOfficer: 0 } },
      { new: true }
    ).lean();

    if (!ticket) {
      return { success: false, error: "Support thread not found." };
    }

    const msgDocs = await SupportMessage.find({ ticketId }).sort({ createdAt: 1 }).limit(200).lean();
    return {
      success: true,
      ticket: serializeTicket(ticket),
      messages: msgDocs.map((m) => serializeMessage(m)),
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Unable to fetch messages.",
    };
  }
}

export async function createOfficerSupportTicket(input: {
  subject: string;
  category: SupportTicketCategory;
  priority: SupportTicketPriority;
  message: string;
}): Promise<{
  success: boolean;
  ticket?: SerializedSupportTicket;
  message?: SerializedSupportMessage;
  error?: string;
}> {
  try {
    const ctx = await getOfficerContext();
    const parsed = createTicketSchema.safeParse(input);
    if (!parsed.success) {
      return { success: false, error: parsed.error.issues[0]?.message || "Invalid input." };
    }

    await connectDB();
    const officerUser = await User.findById(ctx.officerId).select("email").lean();
    const officerEmail = officerUser?.email || "officer@alma.edu";
    const now = new Date();
    const preview = parsed.data.message.slice(0, 140);

    const ticket = await SupportTicket.create({
      institutionId: ctx.institutionId,
      officerId: ctx.officerId,
      officerName: ctx.officerName,
      officerEmail,
      subject: parsed.data.subject,
      category: parsed.data.category,
      priority: parsed.data.priority,
      status: "open",
      lastMessagePreview: preview,
      lastMessageAt: now,
      lastMessageSenderRole: "officer",
      unreadByAdmin: 1,
      unreadByOfficer: 0,
    });

    const msg = await SupportMessage.create({
      ticketId: ticket._id,
      senderId: ctx.officerId,
      senderName: ctx.officerName,
      senderRole: "officer",
      body: parsed.data.message,
    });

    const serializedTicket = serializeTicket(ticket.toObject());
    const serializedMsg = serializeMessage(msg.toObject());

    await writeSystemLog({
      level: parsed.data.priority === "critical" ? "warn" : "info",
      category: "officer",
      action: "OFFICER_SUPPORT_TICKET_OPENED",
      message: `${officerEmail || ctx.officerName} opened ${parsed.data.priority} support ticket: "${parsed.data.subject}".`,
      actorId: ctx.officerId,
      actorRole: ctx.role,
      actorEmail: officerEmail,
      institutionId: ctx.institutionId,
      metadata: { ticketId: serializedTicket.id, category: parsed.data.category },
    });

    await broadcastAdminOpsEvent("ticket-created", {
      ticket: serializedTicket,
    });

    if (parsed.data.priority === "high" || parsed.data.priority === "critical") {
      await raiseSystemAlert({
        fingerprint: `support_ticket_${serializedTicket.id}`,
        severity: parsed.data.priority === "critical" ? "critical" : "warning",
        category: "support",
        title: `${parsed.data.priority === "critical" ? "Urgent" : "High-priority"} officer issue: ${parsed.data.subject}`,
        message: `${ctx.officerName} (${officerEmail}) reported: ${preview}`,
        metadata: { ticketId: serializedTicket.id },
        forceEmail: parsed.data.priority === "critical",
      });
    }

    return { success: true, ticket: serializedTicket, message: serializedMsg };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to submit support request.",
    };
  }
}

export async function sendOfficerSupportMessage(input: {
  ticketId: string;
  body: string;
}): Promise<{
  success: boolean;
  ticket?: SerializedSupportTicket;
  message?: SerializedSupportMessage;
  error?: string;
}> {
  try {
    const ctx = await getOfficerContext();
    const parsed = messageBodySchema.safeParse(input);
    if (!parsed.success) {
      return { success: false, error: parsed.error.issues[0]?.message || "Invalid message." };
    }

    await connectDB();
    const existingTicket = await SupportTicket.findOne({
      _id: parsed.data.ticketId,
      officerId: ctx.officerId,
    });

    if (!existingTicket) {
      return { success: false, error: "Support conversation not found." };
    }

    const msg = await SupportMessage.create({
      ticketId: existingTicket._id,
      senderId: ctx.officerId,
      senderName: ctx.officerName,
      senderRole: "officer",
      body: parsed.data.body,
    });

    const nextStatus: SupportTicketStatus =
      existingTicket.status === "resolved" ? "open" : existingTicket.status;

    const updatedTicket = await SupportTicket.findOneAndUpdate(
      { _id: existingTicket._id },
      {
        $set: {
          status: nextStatus,
          resolvedAt: nextStatus === "open" ? null : existingTicket.resolvedAt,
          lastMessagePreview: parsed.data.body.slice(0, 140),
          lastMessageAt: new Date(),
          lastMessageSenderRole: "officer",
          unreadByOfficer: 0,
        },
        $inc: { unreadByAdmin: 1 },
      },
      { new: true }
    ).lean();

    const serializedTicket = updatedTicket
      ? serializeTicket(updatedTicket)
      : serializeTicket(existingTicket.toObject());
    const serializedMsg = serializeMessage(msg.toObject());

    await Promise.all([
      broadcastSupportEvent(serializedTicket.id, "new-message", {
        message: serializedMsg,
        ticket: serializedTicket,
      }),
      broadcastAdminOpsEvent("ticket-updated", {
        ticket: serializedTicket,
      }),
    ]);

    return { success: true, ticket: serializedTicket, message: serializedMsg };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to send message.",
    };
  }
}

// ---------------------------------------------------------------------------
// Admin-Facing Support & Alerts Actions
// ---------------------------------------------------------------------------

export async function getAdminSupportData(selectedTicketId?: string): Promise<
  | {
      success: true;
      admin: { id: string; name: string; email: string };
      tickets: SerializedSupportTicket[];
      activeTicketId: string | null;
      messages: SerializedSupportMessage[];
      openAlertCount: number;
    }
  | { success: false; errorCode: AdminActionErrorCode; error: string }
> {
  try {
    const admin = await getAdminContext();
    await connectDB();

    const [ticketDocs, openAlertCount] = await Promise.all([
      SupportTicket.find().sort({ lastMessageAt: -1 }).limit(100).lean(),
      SystemAlert.countDocuments({ status: "open" }),
    ]);

    const tickets = ticketDocs.map((t) => serializeTicket(t));
    const activeTicket =
      (selectedTicketId ? tickets.find((t) => t.id === selectedTicketId) : null) ||
      tickets[0] ||
      null;

    let messages: SerializedSupportMessage[] = [];
    if (activeTicket) {
      const msgDocs = await SupportMessage.find({ ticketId: activeTicket.id })
        .sort({ createdAt: 1 })
        .limit(200)
        .lean();
      messages = msgDocs.map((m) => serializeMessage(m));

      if (activeTicket.unreadByAdmin > 0) {
        await SupportTicket.updateOne(
          { _id: activeTicket.id },
          { $set: { unreadByAdmin: 0 } }
        );
        activeTicket.unreadByAdmin = 0;
      }
    }

    return {
      success: true,
      admin: { id: admin.adminId, name: admin.adminName, email: admin.adminEmail },
      tickets,
      activeTicketId: activeTicket ? activeTicket.id : null,
      messages,
      openAlertCount,
    };
  } catch (err) {
    const code = classifyAdminError(err);
    return {
      success: false,
      errorCode: code,
      error: err instanceof Error ? err.message : "Failed to load admin support workspace.",
    };
  }
}

export async function getAdminTicketMessages(ticketId: string): Promise<{
  success: boolean;
  ticket?: SerializedSupportTicket;
  messages?: SerializedSupportMessage[];
  error?: string;
}> {
  try {
    await getAdminContext();
    if (!mongoose.Types.ObjectId.isValid(ticketId)) {
      return { success: false, error: "Invalid support ticket ID." };
    }
    await connectDB();

    const ticket = await SupportTicket.findOneAndUpdate(
      { _id: ticketId },
      { $set: { unreadByAdmin: 0 } },
      { new: true }
    ).lean();

    if (!ticket) {
      return { success: false, error: "Support ticket not found." };
    }

    const msgDocs = await SupportMessage.find({ ticketId }).sort({ createdAt: 1 }).limit(200).lean();
    return {
      success: true,
      ticket: serializeTicket(ticket),
      messages: msgDocs.map((m) => serializeMessage(m)),
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Unable to load messages.",
    };
  }
}

export async function sendAdminSupportMessage(input: {
  ticketId: string;
  body: string;
}): Promise<{
  success: boolean;
  ticket?: SerializedSupportTicket;
  message?: SerializedSupportMessage;
  error?: string;
}> {
  try {
    const admin = await getAdminContext();
    const parsed = messageBodySchema.safeParse(input);
    if (!parsed.success) {
      return { success: false, error: parsed.error.issues[0]?.message || "Invalid message." };
    }

    await connectDB();
    const existing = await SupportTicket.findById(parsed.data.ticketId);
    if (!existing) {
      return { success: false, error: "Support thread not found." };
    }

    const msg = await SupportMessage.create({
      ticketId: existing._id,
      senderId: admin.adminId,
      senderName: `${admin.adminName} (System Admin)`,
      senderRole: "admin",
      body: parsed.data.body,
    });

    const nextStatus: SupportTicketStatus =
      existing.status === "open" ? "in_progress" : existing.status;

    const updated = await SupportTicket.findOneAndUpdate(
      { _id: existing._id },
      {
        $set: {
          status: nextStatus,
          assignedAdminId: admin.adminId,
          assignedAdminEmail: admin.adminEmail,
          lastMessagePreview: parsed.data.body.slice(0, 140),
          lastMessageAt: new Date(),
          lastMessageSenderRole: "admin",
          unreadByAdmin: 0,
        },
        $inc: { unreadByOfficer: 1 },
      },
      { new: true }
    ).lean();

    const serializedTicket = updated ? serializeTicket(updated) : serializeTicket(existing.toObject());
    const serializedMsg = serializeMessage(msg.toObject());

    await Promise.all([
      broadcastSupportEvent(serializedTicket.id, "new-message", {
        message: serializedMsg,
        ticket: serializedTicket,
      }),
      broadcastAdminOpsEvent("ticket-updated", {
        ticket: serializedTicket,
      }),
    ]);

    return { success: true, ticket: serializedTicket, message: serializedMsg };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to send response.",
    };
  }
}

export async function updateSupportTicketStatus(input: {
  ticketId: string;
  status: SupportTicketStatus;
}): Promise<{
  success: boolean;
  ticket?: SerializedSupportTicket;
  error?: string;
}> {
  try {
    const admin = await getAdminContext();
    const parsed = ticketStatusSchema.safeParse(input);
    if (!parsed.success) {
      return { success: false, error: parsed.error.issues[0]?.message || "Invalid status update." };
    }

    await connectDB();
    const updated = await SupportTicket.findOneAndUpdate(
      { _id: parsed.data.ticketId },
      {
        $set: {
          status: parsed.data.status,
          resolvedAt: parsed.data.status === "resolved" ? new Date() : null,
          assignedAdminId: admin.adminId,
          assignedAdminEmail: admin.adminEmail,
        },
      },
      { new: true }
    ).lean();

    if (!updated) {
      return { success: false, error: "Support thread not found." };
    }

    const serializedTicket = serializeTicket(updated);

    if (parsed.data.status === "resolved") {
      await resolveAlertByFingerprint(`support_ticket_${serializedTicket.id}`);
    }

    await writeSystemLog({
      level: "info",
      category: "admin",
      action: "SUPPORT_TICKET_STATUS_UPDATED",
      message: `${admin.adminEmail} marked ticket "${serializedTicket.subject}" as ${parsed.data.status}.`,
      actorId: admin.adminId,
      actorRole: admin.role,
      actorEmail: admin.adminEmail,
      institutionId: serializedTicket.institutionId,
      metadata: { ticketId: serializedTicket.id, status: parsed.data.status },
    });

    await Promise.all([
      broadcastSupportEvent(serializedTicket.id, "status-updated", {
        ticket: serializedTicket,
      }),
      broadcastAdminOpsEvent("ticket-updated", {
        ticket: serializedTicket,
      }),
    ]);

    return { success: true, ticket: serializedTicket };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to update ticket status.",
    };
  }
}

// ---------------------------------------------------------------------------
// System Alerts & Global Maintenance Settings
// ---------------------------------------------------------------------------

export async function getAdminAlertsData(): Promise<
  | {
      success: true;
      alerts: SerializedSystemAlert[];
      settings: SerializedPlatformOpsSettings;
    }
  | { success: false; errorCode: AdminActionErrorCode; error: string }
> {
  try {
    await getAdminContext();
    await connectDB();

    const [alertDocs, settings] = await Promise.all([
      SystemAlert.find().sort({ status: 1, createdAt: -1 }).limit(100).lean(),
      getPlatformOpsSettings(),
    ]);

    return {
      success: true,
      alerts: alertDocs.map((a) => serializeAlert(a)),
      settings,
    };
  } catch (err) {
    const code = classifyAdminError(err);
    return {
      success: false,
      errorCode: code,
      error: err instanceof Error ? err.message : "Failed to load alerts center.",
    };
  }
}

export async function runAdminDiagnosticsScan(): Promise<{
  success: boolean;
  alerts?: SerializedSystemAlert[];
  error?: string;
}> {
  try {
    const admin = await getAdminContext();
    await evaluateOperationalAlerts();

    await writeSystemLog({
      level: "info",
      category: "admin",
      action: "MANUAL_DIAGNOSTICS_SCAN",
      message: `${admin.adminEmail} ran an operational alert threshold scan.`,
      actorId: admin.adminId,
      actorRole: admin.role,
      actorEmail: admin.adminEmail,
    });

    const alertDocs = await SystemAlert.find().sort({ status: 1, createdAt: -1 }).limit(100).lean();
    return {
      success: true,
      alerts: alertDocs.map((a) => serializeAlert(a)),
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Diagnostics scan failed.",
    };
  }
}

export async function acknowledgeSystemAlert(alertId: string): Promise<{
  success: boolean;
  alert?: SerializedSystemAlert;
  error?: string;
}> {
  try {
    const admin = await getAdminContext();
    if (!mongoose.Types.ObjectId.isValid(alertId)) {
      return { success: false, error: "Invalid alert identifier." };
    }
    await connectDB();

    const updated = await SystemAlert.findOneAndUpdate(
      { _id: alertId },
      {
        $set: {
          status: "acknowledged",
          acknowledgedBy: admin.adminEmail,
          acknowledgedAt: new Date(),
        },
      },
      { new: true }
    ).lean();

    if (!updated) {
      return { success: false, error: "Alert not found." };
    }

    const serialized = serializeAlert(updated);
    await broadcastAdminOpsEvent("alert-updated", { alert: serialized });
    return { success: true, alert: serialized };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to acknowledge alert.",
    };
  }
}

export async function resolveSystemAlert(alertId: string): Promise<{
  success: boolean;
  alert?: SerializedSystemAlert;
  error?: string;
}> {
  try {
    const admin = await getAdminContext();
    if (!mongoose.Types.ObjectId.isValid(alertId)) {
      return { success: false, error: "Invalid alert identifier." };
    }
    await connectDB();

    const updated = await SystemAlert.findOneAndUpdate(
      { _id: alertId },
      {
        $set: {
          status: "resolved",
          resolvedAt: new Date(),
          acknowledgedBy: admin.adminEmail,
        },
      },
      { new: true }
    ).lean();

    if (!updated) {
      return { success: false, error: "Alert not found." };
    }

    const serialized = serializeAlert(updated);
    await writeSystemLog({
      level: "info",
      category: "admin",
      action: "SYSTEM_ALERT_RESOLVED",
      message: `${admin.adminEmail} resolved system alert "${serialized.title}".`,
      actorId: admin.adminId,
      actorRole: admin.role,
      actorEmail: admin.adminEmail,
      metadata: { alertId: serialized.id },
    });

    await broadcastAdminOpsEvent("alert-updated", { alert: serialized });
    return { success: true, alert: serialized };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to resolve alert.",
    };
  }
}

export async function updatePlatformOpsSettings(input: {
  maintenanceEnabled: boolean;
  maintenanceMessage: string;
  maintenanceSeverity: "info" | "warning";
  alertEmailEnabled: boolean;
}): Promise<{
  success: boolean;
  settings?: SerializedPlatformOpsSettings;
  error?: string;
}> {
  try {
    const admin = await getAdminContext();
    const parsed = updateOpsSettingsSchema.safeParse(input);
    if (!parsed.success) {
      return { success: false, error: parsed.error.issues[0]?.message || "Invalid settings input." };
    }

    await connectDB();
    await PlatformSetting.findOneAndUpdate(
      { key: "global_ops" },
      {
        $set: {
          alertEmailEnabled: parsed.data.alertEmailEnabled,
          "maintenanceNotice.enabled": parsed.data.maintenanceEnabled,
          "maintenanceNotice.message": parsed.data.maintenanceMessage,
          "maintenanceNotice.severity": parsed.data.maintenanceSeverity,
          "maintenanceNotice.updatedByEmail": admin.adminEmail,
          "maintenanceNotice.updatedAt": new Date(),
        },
      },
      { upsert: true, new: true }
    );
    invalidatePlatformOpsSettingsCache();

    await writeSystemLog({
      level: parsed.data.maintenanceEnabled ? "warn" : "info",
      category: "admin",
      action: "PLATFORM_OPS_SETTINGS_UPDATED",
      message: `${admin.adminEmail} ${parsed.data.maintenanceEnabled ? "enabled" : "updated/cleared"} maintenance notice (email alerts: ${parsed.data.alertEmailEnabled ? "on" : "off"}).`,
      actorId: admin.adminId,
      actorRole: admin.role,
      actorEmail: admin.adminEmail,
    });

    const fresh = await getPlatformOpsSettings();
    await broadcastAdminOpsEvent("ops-settings-updated", fresh);
    return { success: true, settings: fresh };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Unable to update platform ops settings.",
    };
  }
}
