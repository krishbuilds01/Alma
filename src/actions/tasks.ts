"use server";

import { revalidatePath } from "next/cache";
import mongoose from "mongoose";
import { connectDB, startSafeTransaction } from "@/lib/db";
import { Action } from "@/lib/models/Tasks";
import { User, StudentProfile } from "@/lib/models/User";
import { verifySessionUser } from "@/lib/dal";
import { invalidateStudentAnalyticsCache } from "@/lib/utils/analytics";
import { isMentorRole, isStudentRole } from "@/lib/token-verify";

async function getVerifiedTaskCaller() {
  const session = await verifySessionUser();
  if (!session) return null;
  if (!isStudentRole(session.role) && !isMentorRole(session.role)) {
    return null;
  }
  return session;
}

export interface ToggleActionResponse {
  success: boolean;
  message?: string;
  error?: string;
  action?: {
    id: string;
    completed: boolean;
    completedAt?: string;
    pointsAwarded?: boolean;
  };
  pointsAwardedThisToggle?: number;
  totalPoints?: number;
}

export async function toggleActionCompletion(
  actionId: string,
  isComplete: boolean
): Promise<ToggleActionResponse> {
  let session: mongoose.ClientSession | null = null;

  try {
    await connectDB();
    const callerSession = await getVerifiedTaskCaller();
    if (!callerSession) {
      return { success: false, error: "Authentication required to update tasks." };
    }
    const isCallerMentor = isMentorRole(callerSession.role);
    if (isCallerMentor && (!callerSession.isVerified || callerSession.verificationStatus !== "verified")) {
      return { success: false, error: "Forbidden: Verified mentor account required." };
    }
    const userId = callerSession.userId;

    if (!userId) {
      return { success: false, error: "Authentication required to update tasks." };
    }

    if (!actionId || !mongoose.Types.ObjectId.isValid(actionId)) {
      return { success: false, error: "Invalid task identifier." };
    }

    session = await startSafeTransaction();

    const action = session ? await Action.findById(actionId).session(session) : await Action.findById(actionId);
    if (!action) {
      if (session) { await session.abortTransaction(); session.endSession(); }
      return { success: false, error: "Task not found." };
    }

    const isStudentOwner = action.studentId && String(action.studentId) === userId;
    const isMentorOwner = action.mentorId && String(action.mentorId) === userId;

    if (!isStudentOwner && !isMentorOwner) {
      if (session) { await session.abortTransaction(); session.endSession(); }
      return { success: false, error: "Forbidden: You are not authorized to update this task." };
    }
    if (action.isDeleted || action.status === "archived") {
      if (session) { await session.abortTransaction(); session.endSession(); }
      return { success: false, error: "Task not found." };
    }
    if (action.studentId && !isStudentOwner) {
      if (session) { await session.abortTransaction(); session.endSession(); }
      return { success: false, error: "Only the student can complete this task." };
    }
    const pointsEligible = Boolean(
      action.addedBy === "mentor" && action.mentorId && action.studentId
    );

    let pointsAwardedThisToggle = 0;

    if (isComplete && pointsEligible) {
      const claimedForPoints = await Action.findOneAndUpdate(
        { _id: actionId, pointsAwarded: { $ne: true }, isDeleted: { $ne: true } },
        { $set: { completed: true, completedAt: new Date(), pointsAwarded: true } },
        { new: true, ...(session ? { session } : {}) }
      );

      if (claimedForPoints) {
        pointsAwardedThisToggle = 20;
        if (action.studentId) {
          await User.findByIdAndUpdate(
            action.studentId,
            { $inc: { "studentProfile.totalPoints": 20 } },
            session ? { session } : {}
          );

          await StudentProfile.findOneAndUpdate(
            { userId: action.studentId },
            { $inc: { totalPoints: 20 } },
            { upsert: true, session: session || undefined }
          );
        }
      } else {
        await Action.updateOne(
          { _id: actionId },
          { $set: { completed: true, completedAt: new Date() } },
          session ? { session } : {}
        );
      }
    } else if (isComplete) {
      await Action.updateOne(
        { _id: actionId, isDeleted: { $ne: true } },
        { $set: { completed: true, completedAt: new Date(), pointsAwarded: false } },
        session ? { session } : {}
      );
    } else {
      const releasedPoints = await Action.findOneAndUpdate(
        { _id: actionId, pointsAwarded: true, isDeleted: { $ne: true } },
        { $set: { completed: false, pointsAwarded: false }, $unset: { completedAt: 1 } },
        { new: true, ...(session ? { session } : {}) }
      );

      if (releasedPoints) {
        pointsAwardedThisToggle = -20;
        if (action.studentId) {
          await User.updateOne(
            { _id: action.studentId, "studentProfile.totalPoints": { $gte: 20 } },
            { $inc: { "studentProfile.totalPoints": -20 } },
            session ? { session } : {}
          );

          await StudentProfile.updateOne(
            { userId: action.studentId, totalPoints: { $gte: 20 } },
            { $inc: { totalPoints: -20 } },
            session ? { session } : {}
          );
        }
      } else {
        await Action.updateOne(
          { _id: actionId },
          { $set: { completed: false }, $unset: { completedAt: 1 } },
          session ? { session } : {}
        );
      }
    }

    if (session) {
      await session.commitTransaction();
      session.endSession();
      session = null;
    }

    let currentTotalPoints: number | undefined;
    if (action.studentId) {
      const [u, sp] = await Promise.all([
        User.findById(action.studentId).lean(),
        StudentProfile.findOne({ userId: action.studentId }).lean(),
      ]);
      currentTotalPoints = sp?.totalPoints ?? u?.studentProfile?.totalPoints;
    }

    if (action.studentId) {
      await invalidateStudentAnalyticsCache(String(action.studentId)).catch(() => {});
    }

    revalidatePath("/student/dashboard");
    revalidatePath("/student/mentorship");
    revalidatePath("/dashboard");
    revalidatePath("/analytics");
    revalidatePath("/student/analytics");
    revalidatePath("/mentor/dashboard");
    revalidatePath("/mentor");

    return {
      success: true,
      message: isComplete
        ? pointsAwardedThisToggle > 0
          ? `Task completed! +${pointsAwardedThisToggle} points awarded.`
          : "Task marked as completed."
        : "Task marked as incomplete.",
      action: {
        id: String(action._id),
        completed: isComplete,
        completedAt: isComplete ? new Date().toISOString() : undefined,
        pointsAwarded: isComplete ? pointsEligible : false,
      },
      pointsAwardedThisToggle,
      totalPoints: currentTotalPoints,
    };
  } catch (error) {
    if (session) {
      try {
        await session.abortTransaction();
        session.endSession();
      } catch {
      }
    }
    console.error("toggleActionCompletion error:", error);
    return {
      success: false,
      error: "An error occurred while updating task completion.",
    };
  }
}

function parseDueDate(dueDateStr: string): Date {
  if (dueDateStr.length === 10 && dueDateStr.includes("-")) {
    return new Date(`${dueDateStr}T23:59:59.999Z`);
  }
  return new Date(dueDateStr);
}

export async function createTaskAction(data: {
  title: string;
  dueDate: string;
  description?: string;
  studentId?: string;
  mentorId?: string;
  linkedMenteeId?: string;
  goalId?: string;
  mentorshipId?: string;
  addedBy?: "student" | "mentor";
}): Promise<{
  success: boolean;
  task?: {
    id: string;
    title: string;
    description?: string;
    dueDate: string;
    completed: boolean;
    addedBy: "student" | "mentor";
    linkedMenteeId?: string;
    linkedMenteeName?: string;
  };
  error?: string;
}> {
  try {
    await connectDB();
    const callerSession = await getVerifiedTaskCaller();
    if (!callerSession) return { success: false, error: "Authentication required." };
    const userId = callerSession.userId;

    if (!data.title?.trim()) {
      return { success: false, error: "Task title is required." };
    }
    if (!data.dueDate || Number.isNaN(parseDueDate(data.dueDate).getTime())) {
      return { success: false, error: "A valid due date is mandatory." };
    }

    const isCallerMentor = isMentorRole(callerSession.role);
    if (isCallerMentor && (!callerSession.isVerified || callerSession.verificationStatus !== "verified")) {
      return { success: false, error: "Forbidden: Verified mentor account required to assign tasks." };
    }

    let resolvedStudentId: string | undefined;
    let resolvedMentorId: string | undefined;
    let resolvedLinkedMenteeId: string | undefined;
    let resolvedLinkedMenteeName: string | undefined;
    let resolvedAddedBy: "student" | "mentor";

    if (isCallerMentor) {
      resolvedAddedBy = "mentor";
      resolvedMentorId = userId;
      if (data.studentId) {
        if (!mongoose.Types.ObjectId.isValid(data.studentId)) {
          return { success: false, error: "Invalid student identifier." };
        }
        const { Mentorship } = await import("@/lib/models/Mentorship");
        const hasPairing = await Mentorship.findOne({
          mentorId: new mongoose.Types.ObjectId(userId),
          studentId: new mongoose.Types.ObjectId(data.studentId),
          status: "active",
        }).lean();
        if (!hasPairing) {
          return { success: false, error: "Forbidden: Student is not in your active mentorship cohort." };
        }
        resolvedStudentId = data.studentId;
      } else if (data.linkedMenteeId) {
        if (!mongoose.Types.ObjectId.isValid(data.linkedMenteeId)) {
          return { success: false, error: "Invalid mentee identifier." };
        }
        const { Mentorship } = await import("@/lib/models/Mentorship");
        const hasPairing = await Mentorship.findOne({
          mentorId: new mongoose.Types.ObjectId(userId),
          studentId: new mongoose.Types.ObjectId(data.linkedMenteeId),
          status: "active",
        })
          .populate("studentId", "name")
          .lean();
        if (!hasPairing) {
          return { success: false, error: "Forbidden: Student is not in your active mentorship cohort." };
        }
        resolvedLinkedMenteeId = data.linkedMenteeId;
        const studentRef = hasPairing.studentId as unknown as { name?: string } | null;
        resolvedLinkedMenteeName = studentRef?.name;
      }
      if (data.studentId && data.linkedMenteeId && data.studentId !== data.linkedMenteeId) {
        return { success: false, error: "Student and linked mentee do not match." };
      }
    } else {
      resolvedAddedBy = "student";
      resolvedStudentId = userId;
    }
    let resolvedMentorshipId: string | undefined;
    if (data.mentorshipId) {
      if (!mongoose.Types.ObjectId.isValid(data.mentorshipId)) {
        return { success: false, error: "Invalid mentorship identifier." };
      }
      const { Mentorship } = await import("@/lib/models/Mentorship");
      const pairing = await Mentorship.findOne({
        _id: data.mentorshipId,
        status: "active",
        ...(isCallerMentor
          ? { mentorId: userId, ...(resolvedStudentId ? { studentId: resolvedStudentId } : {}) }
          : { studentId: userId }),
      }).lean();
      if (!pairing) {
        return { success: false, error: "Forbidden: Mentorship not found for this task." };
      }
      resolvedMentorshipId = data.mentorshipId;
      if (isCallerMentor && !resolvedStudentId && !resolvedLinkedMenteeId) {
        resolvedStudentId = String(pairing.studentId);
      }
    }

    const newTask = await Action.create({
      title: data.title.trim(),
      description: data.description?.trim(),
      dueDate: parseDueDate(data.dueDate),
      studentId: resolvedStudentId,
      mentorId: resolvedMentorId,
      linkedMenteeId: resolvedLinkedMenteeId,
      goalId: data.goalId && mongoose.Types.ObjectId.isValid(data.goalId) ? data.goalId : undefined,
      mentorshipId: resolvedMentorshipId,
      addedBy: resolvedAddedBy,
      status: "active",
      isDeleted: false,
    });

    revalidatePath("/student/dashboard");
    revalidatePath("/mentor/dashboard");
    revalidatePath("/mentor");
    revalidatePath("/analytics");

    return {
      success: true,
      task: {
        id: String(newTask._id),
        title: newTask.title,
        description: newTask.description,
        dueDate: newTask.dueDate.toISOString(),
        completed: newTask.completed,
        addedBy: newTask.addedBy,
        linkedMenteeId: resolvedLinkedMenteeId,
        linkedMenteeName: resolvedLinkedMenteeName,
      },
    };
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : "Failed to create task.";
    return {
      success: false,
      error: errMsg,
    };
  }
}

export async function updateTaskAction(
  actionId: string,
  data: {
    title: string;
    dueDate: string;
    description?: string;
    linkedMenteeId?: string | null;
  }
): Promise<{
  success: boolean;
  task?: {
    id: string;
    title: string;
    description?: string;
    dueDate: string;
    completed: boolean;
    addedBy: "student" | "mentor";
    linkedMenteeId?: string;
    linkedMenteeName?: string;
  };
  error?: string;
}> {
  try {
    await connectDB();
    const callerSession = await getVerifiedTaskCaller();
    if (!callerSession) {
      return { success: false, error: "Authentication required to edit task." };
    }
    if (
      isMentorRole(callerSession.role) &&
      (!callerSession.isVerified || callerSession.verificationStatus !== "verified")
    ) {
      return { success: false, error: "Forbidden: Verified mentor account required." };
    }
    const userId = callerSession.userId;

    if (!actionId || !mongoose.Types.ObjectId.isValid(actionId)) {
      return { success: false, error: "Invalid task ID." };
    }

    if (!data.title?.trim()) {
      return { success: false, error: "Task title cannot be empty." };
    }
    if (!data.dueDate || Number.isNaN(parseDueDate(data.dueDate).getTime())) {
      return { success: false, error: "A valid due date is required." };
    }

    const task = await Action.findById(actionId);
    if (!task) {
      return { success: false, error: "Task not found." };
    }

    const isStudentOwner = task.studentId && String(task.studentId) === userId;
    const isMentorOwner = task.mentorId && String(task.mentorId) === userId;
    if (!isStudentOwner && !isMentorOwner) {
      return { success: false, error: "Forbidden: You are not authorized to edit this task." };
    }

    if (isStudentOwner && !isMentorOwner && task.addedBy === "mentor") {
      return { success: false, error: "You cannot edit tasks assigned by your mentor." };
    }

    task.title = data.title.trim();
    task.dueDate = parseDueDate(data.dueDate);
    if (data.description !== undefined) {
      task.description = data.description.trim();
    }
    let resolvedLinkedMenteeName: string | undefined;
    if (isMentorOwner && data.linkedMenteeId !== undefined) {
      if (data.linkedMenteeId) {
        if (!mongoose.Types.ObjectId.isValid(data.linkedMenteeId)) {
          return { success: false, error: "Invalid mentee identifier." };
        }
        const { Mentorship } = await import("@/lib/models/Mentorship");
        const hasPairing = await Mentorship.findOne({
          mentorId: new mongoose.Types.ObjectId(userId),
          studentId: new mongoose.Types.ObjectId(data.linkedMenteeId),
          status: "active",
        })
          .populate("studentId", "name")
          .lean();
        if (!hasPairing) {
          return { success: false, error: "Forbidden: Student is not in your active mentorship cohort." };
        }
        task.linkedMenteeId = new mongoose.Types.ObjectId(data.linkedMenteeId);
        const studentRef = hasPairing.studentId as unknown as { name?: string } | null;
        resolvedLinkedMenteeName = studentRef?.name;
      } else {
        task.linkedMenteeId = undefined;
      }
    }
    await task.save();

    revalidatePath("/student/dashboard");
    revalidatePath("/mentor/dashboard");
    revalidatePath("/analytics");

    return {
      success: true,
      task: {
        id: String(task._id),
        title: task.title,
        description: task.description,
        dueDate: task.dueDate.toISOString(),
        completed: task.completed,
        addedBy: task.addedBy,
        linkedMenteeId: task.linkedMenteeId ? String(task.linkedMenteeId) : undefined,
        linkedMenteeName: resolvedLinkedMenteeName,
      },
    };
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : "Failed to update task.";
    return { success: false, error: errMsg };
  }
}

export interface DeleteTaskResponse {
  success: boolean;
  archived?: boolean;
  deleted?: boolean;
  message?: string;
  error?: string;
}

export async function deleteTaskAction(actionId: string): Promise<DeleteTaskResponse> {
  try {
    await connectDB();
    const callerSession = await getVerifiedTaskCaller();
    if (!callerSession) {
      return { success: false, error: "Authentication required to delete task." };
    }
    if (
      isMentorRole(callerSession.role) &&
      (!callerSession.isVerified || callerSession.verificationStatus !== "verified")
    ) {
      return { success: false, error: "Forbidden: Verified mentor account required." };
    }
    const userId = callerSession.userId;

    if (!actionId || !mongoose.Types.ObjectId.isValid(actionId)) {
      return { success: false, error: "Invalid task ID." };
    }

    const task = await Action.findById(actionId);
    if (!task) {
      return { success: false, error: "Task not found." };
    }

    const isStudentOwner = task.studentId && String(task.studentId) === userId;
    const isMentorOwner = task.mentorId && String(task.mentorId) === userId;
    if (!isStudentOwner && !isMentorOwner) {
      return { success: false, error: "Forbidden: You are not authorized to delete this task." };
    }

    if (isStudentOwner && !isMentorOwner && task.addedBy === "mentor") {
      return { success: false, error: "You cannot delete tasks assigned by your mentor." };
    }

    const claimed = await Action.findOneAndUpdate(
      { _id: actionId, pointsAwarded: true, isDeleted: { $ne: true } },
      { $set: { isDeleted: true, status: "archived", pointsAwarded: false } },
      { new: true }
    );
    if (claimed?.studentId) {
      await Promise.all([
        User.updateOne(
          { _id: claimed.studentId, "studentProfile.totalPoints": { $gte: 20 } },
          { $inc: { "studentProfile.totalPoints": -20 } }
        ),
        StudentProfile.updateOne(
          { userId: claimed.studentId, totalPoints: { $gte: 20 } },
          { $inc: { totalPoints: -20 } }
        ),
      ]);
      await invalidateStudentAnalyticsCache(String(claimed.studentId)).catch(() => {});
    } else if (!claimed) {
      const deleted = await Action.updateOne(
        { _id: actionId, isDeleted: { $ne: true } },
        { $set: { isDeleted: true, status: "archived" } }
      );
      if (!deleted.modifiedCount) {
        return { success: false, error: "Task not found." };
      }
    }

    revalidatePath("/student/dashboard");
    revalidatePath("/mentor/dashboard");
    revalidatePath("/analytics");

    return {
      success: true,
      deleted: true,
      message: "Task successfully deleted.",
    };
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : "Failed to delete task.";
    return { success: false, error: errMsg };
  }
}

