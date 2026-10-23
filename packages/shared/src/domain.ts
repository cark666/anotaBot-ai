export const TASK_STATUSES = [
  "backlog",
  "todo",
  "in_progress",
  "client_review",
  "done",
  "cancelled",
] as const;

export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_PRIORITIES = ["low", "medium", "high", "urgent"] as const;

export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const TASK_SOURCES = ["telegram", "manual"] as const;

export type TaskSource = (typeof TASK_SOURCES)[number];

export const CONVERSATION_STATUSES = [
  "open",
  "awaiting_info",
  "awaiting_correction",
  "awaiting_review",
  "awaiting_client_answer",
  "awaiting_confirmation",
  "closed",
  "discarded",
] as const;

export type ConversationStatus = (typeof CONVERSATION_STATUSES)[number];

export const DRAFT_STATUSES = [
  "pending",
  "needs_info",
  "confirmed",
  "discarded",
  "superseded",
] as const;

export type DraftStatus = (typeof DRAFT_STATUSES)[number];

export const MESSAGE_DIRECTIONS = ["inbound", "outbound"] as const;

export type MessageDirection = (typeof MESSAGE_DIRECTIONS)[number];

export const USER_ROLES = ["admin", "member"] as const;

export type UserRole = (typeof USER_ROLES)[number];

export const TASK_EVENT_TYPES = [
  "created",
  "edited",
  "status_changed",
  "notification_sent",
  "notification_failed",
] as const;

export type TaskEventType = (typeof TASK_EVENT_TYPES)[number];

export const ACTOR_TYPES = ["user", "bot", "system"] as const;

export type ActorType = (typeof ACTOR_TYPES)[number];

const ALLOWED_TRANSITIONS: Record<TaskStatus, readonly TaskStatus[]> = {
  backlog: ["todo", "cancelled"],
  todo: ["in_progress", "client_review", "cancelled"],
  in_progress: ["client_review", "done", "cancelled"],
  client_review: ["done", "in_progress", "cancelled"],
  done: ["todo"],
  cancelled: ["todo"],
};

export function canTransition(from: TaskStatus, to: TaskStatus): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}
