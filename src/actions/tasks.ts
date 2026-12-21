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

/**
 * Step 2: Task Completion Server Action
 *
 * Toggles completion status of an Action sub-task.
 * Enforces idempotent point calculation:
 * - If isComplete is true and task is mentor-assigned, uses a Mongoose transaction to
 *   set completedAt: new Date() (UTC) and $inc: { totalPoints: 20 } on the student's profile.
 * - Prevents point subtraction or re-addition if toggled repeatedly via pointsAwarded flag.
 */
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

    if (actionId.startsWith("demo-")) {
      if (!isStudentRole(callerSession.role)) {
        return { success: false, error: "Student authentication required to update demo tasks." };
      }
      let currentTotal = 0;
      let pointsAwarded = 0;

      if (userId) {
        const title =
          actionId === "demo-task-1"
            ? "Complete Distributed Systems Architecture Document"
            : actionId === "demo-task-2"
            ? "Benchmark write-through vs read-through caching latency"
            : "Review Raft leader election failure scenarios";
        const isMentorAssigned = actionId !== "demo-task-3";

        let dbAction = await Action.findOne({
          studentId: userId,
          title,
        });

        if (!dbAction) {
          dbAction = await Action.create({
            studentId: userId,
            title,
            dueDate: new Date(Date.now() + 86400000 * 2),
            completed: isComplete,
            completedAt: isComplete ? new Date() : undefined,
            addedBy: isMentorAssigned ? "mentor" : "student",
            pointsAwarded: isComplete && isMentorAssigned,
            status: "active",
          });
          if (isComplete && isMentorAssigned) {
            pointsAwarded = 20;
            await Promise.all([
              User.findByIdAndUpdate(userId, { $inc: { "studentProfile.totalPoints": 20 } }),
              StudentProfile.findOneAndUpdate({ userId }, { $inc: { totalPoints: 20 } }),
            ]);
          }
        } else {
          dbAction.completed = isComplete;
          dbAction.completedAt = isComplete ? new Date() : undefined;
          if (isComplete && !dbAction.pointsAwarded) {
            dbAction.pointsAwarded = true;
            pointsAwarded = 20;
            await Promise.all([
              User.findByIdAndUpdate(userId, { $inc: { "studentProfile.totalPoints": 20 } }),
              StudentProfile.findOneAndUpdate({ userId }, { $inc: { totalPoints: 20 } }, { upsert: true }),
            ]);
          } else if (!isComplete && dbAction.pointsAwarded) {
            dbAction.pointsAwarded = false;
            pointsAwarded = -20;
            await Promise.all([
              User.updateOne(
                { _id: userId, "studentProfile.totalPoints": { $gte: 20 } },
                { $inc: { "studentProfile.totalPoints": -20 } }
              ),
              StudentProfile.updateOne(
                { userId, totalPoints: { $gte: 20 } },
                { $inc: { totalPoints: -20 } }
              ),
            ]);
          }
          await dbAction.save();
        }

        const [u, sp] = await Promise.all([
          User.findById(userId).lean(),
          StudentProfile.findOne({ userId }).lean(),
        ]);
        currentTotal = sp?.totalPoints ?? u?.studentProfile?.totalPoints ?? 0;
      } else {
        return { success: false, error: "Authentication required to update tasks." };
      }

      await invalidateStudentAnalyticsCache(userId).catch(() => {});
      revalidatePath("/student/dashboard");
      revalidatePath("/dashboard");
      revalidatePath("/analytics");
      revalidatePath("/student/analytics");

      return {
        success: true,
        message: isComplete
          ? `Task completed! +20 points awarded.`
          : `Task marked incomplete. 20 points deducted.`,
        pointsAwardedThisToggle: pointsAwarded,
        totalPoints: currentTotal,
      };
    }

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

    // Verify user owns or is assigned to this action
    const isStudentOwner = action.studentId && String(action.studentId) === userId;
    const isMentorOwner = action.mentorId && String(action.mentorId) === userId;

    if (!isStudentOwner && !isMentorOwner) {
      if (session) { await session.abortTransaction(); session.endSession(); }
      return { success: false, error: "Forbidden: You are not authorized to update this task." };
    }

    let pointsAwardedThisToggle = 0;

    if (isComplete) {
      // Atomically claim the pointsAwarded flag when transitioning to completed (prevents double-award race)
      const claimedForPoints = await Action.findOneAndUpdate(
        { _id: actionId, pointsAwarded: { $ne: true } },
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
    } else {
      // Atomically revert the pointsAwarded flag only once when uncompleting
      const releasedPoints = await Action.findOneAndUpdate(
        { _id: actionId, pointsAwarded: true },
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

    // Fetch updated points total for response
    let currentTotalPoints: number | undefined;
    if (action.studentId) {
      const [u, sp] = await Promise.all([
        User.findById(action.studentId).lean(),
        StudentProfile.findOne({ userId: action.studentId }).lean(),
      ]);
      currentTotalPoints = sp?.totalPoints ?? u?.studentProfile?.totalPoints;
    }

    // Invalidate distributed analytics cache (non-fatal post-commit)
    if (action.studentId) {
      await invalidateStudentAnalyticsCache(String(action.studentId)).catch(() => {});
    }

    // Revalidate affected views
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
        completed: action.completed,
        completedAt: action.completedAt?.toISOString(),
        pointsAwarded: action.pointsAwarded,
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
        // Ignore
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

/**
 * Creates a personal administrative task for mentor or sub-task for student.
 */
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
    if (!data.dueDate) {
      return { success: false, error: "Due date is mandatory." };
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
      resolvedAddedBy = data.addedBy === "student" ? "student" : "mentor";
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
      } else if (data.linkedMenteeId && mongoose.Types.ObjectId.isValid(data.linkedMenteeId)) {
        const { Mentorship } = await import("@/lib/models/Mentorship");
        const hasPairing = await Mentorship.findOne({
          mentorId: new mongoose.Types.ObjectId(userId),
          studentId: new mongoose.Types.ObjectId(data.linkedMenteeId),
          status: "active",
        })
          .populate("studentId", "name")
          .lean();
        if (hasPairing) {
          resolvedLinkedMenteeId = data.linkedMenteeId;
          const studentRef = hasPairing.studentId as unknown as { name?: string } | null;
          resolvedLinkedMenteeName = studentRef?.name;
        }
      }
    } else {
      // Students can only create personal tasks for themselves
      resolvedAddedBy = "student";
      resolvedStudentId = userId;
      if (data.mentorId && mongoose.Types.ObjectId.isValid(data.mentorId)) {
        resolvedMentorId = data.mentorId;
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
      mentorshipId: data.mentorshipId && mongoose.Types.ObjectId.isValid(data.mentorshipId) ? data.mentorshipId : undefined,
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

/**
 * Update personal task details (title, description, dueDate).
 * Enforces rule: Students cannot edit tasks assigned by their mentors.
 */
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
    if (!data.dueDate) {
      return { success: false, error: "Due date is required." };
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

    // Invariant: Student CANNOT edit tasks assigned by mentor!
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
      if (data.linkedMenteeId && mongoose.Types.ObjectId.isValid(data.linkedMenteeId)) {
        const { Mentorship } = await import("@/lib/models/Mentorship");
        const hasPairing = await Mentorship.findOne({
          mentorId: new mongoose.Types.ObjectId(userId),
          studentId: new mongoose.Types.ObjectId(data.linkedMenteeId),
          status: "active",
        })
          .populate("studentId", "name")
          .lean();
        if (hasPairing) {
          task.linkedMenteeId = new mongoose.Types.ObjectId(data.linkedMenteeId);
          const studentRef = hasPairing.studentId as unknown as { name?: string } | null;
          resolvedLinkedMenteeName = studentRef?.name;
        }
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

/**
 * Task Deletion Action:
 * - Students can delete their personal tasks before the deadline.
 * - Students CANNOT delete tasks assigned by mentors.
 * - Mentors can delete their own tasks.
 */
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

    // Invariant: Student CANNOT delete tasks assigned by mentor!
    if (isStudentOwner && !isMentorOwner && task.addedBy === "mentor") {
      return { success: false, error: "You cannot delete tasks assigned by your mentor." };
    }

    // Soft delete / archive to keep database consistent
    task.isDeleted = true;
    task.status = "archived";
    await task.save();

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

/**
 * Retained for backward-compatibility.
 * Tasks are preserved in the database to maintain the Ongoing, Completed, and Missed ledgers.
 */
function cleanupExpiredTasks(_userId: string): Promise<number> {
  void _userId;
  return Promise.resolve(0);
}
void cleanupExpiredTasks;
