/**
 * Task utilities for categorization, deadline evaluation, and date formatting.
 */

export type TaskCategory = "ongoing" | "completed" | "missed";

/**
 * Checks if a task's deadline day has passed (the very next day at 00:00:00).
 * A task due on date D remains ongoing until D 23:59:59.999 local time.
 */
export function isTaskExpired(dueDateInput: string | Date): boolean {
  if (!dueDateInput) return false;
  let dueDateStr: string;
  if (typeof dueDateInput === "string") {
    dueDateStr = dueDateInput;
  } else {
    if (Number.isNaN(dueDateInput.getTime())) return false;
    dueDateStr = dueDateInput.toISOString();
  }
  const parts = dueDateStr.split("T")[0].split("-");
  if (parts.length === 3) {
    const year = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10) - 1;
    const day = parseInt(parts[2], 10);
    const endOfDueDay = new Date(year, month, day, 23, 59, 59, 999);
    const now = new Date();
    return now.getTime() > endOfDueDay.getTime();
  }
  const d = new Date(dueDateStr);
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  return d.getTime() < startOfToday.getTime();
}

/**
 * Categorizes a task into "completed", "missed", or "ongoing".
 */
export function getTaskStatus(task: { completed: boolean; dueDate: string | Date }): TaskCategory {
  if (task.completed) {
    return "completed";
  }
  if (isTaskExpired(task.dueDate)) {
    return "missed";
  }
  return "ongoing";
}

/**
 * Groups an array of tasks into ongoing, completed, and missed buckets.
 */
export function categorizeTasks<T extends { completed: boolean; dueDate: string | Date }>(
  tasks: T[]
): {
  ongoing: T[];
  completed: T[];
  missed: T[];
  all: T[];
} {
  const ongoing: T[] = [];
  const completed: T[] = [];
  const missed: T[] = [];

  for (const task of tasks) {
    const status = getTaskStatus(task);
    if (status === "completed") {
      completed.push(task);
    } else if (status === "missed") {
      missed.push(task);
    } else {
      ongoing.push(task);
    }
  }

  return { ongoing, completed, missed, all: tasks };
}

/**
 * Formats an ISO or date string to YYYY-MM-DD for standard HTML input[type="date"].
 */
export function formatDateForInput(dateStr: string): string {
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return "";
    return d.toISOString().split("T")[0];
  } catch {
    return "";
  }
}
