import type { TaskPriority, TaskStatus } from "@anotabot/shared";
import type { TaskEvent } from "./models";

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  backlog: "Pendiente",
  todo: "Por hacer",
  in_progress: "En progreso",
  client_review: "Revisión cliente",
  done: "Hecha",
  cancelled: "Cancelada",
};

export const TASK_PRIORITY_LABELS: Record<TaskPriority, string> = {
  low: "Baja",
  medium: "Media",
  high: "Alta",
  urgent: "Urgente",
};

export function formatDateTime(value: string | null | undefined): string {
  if (!value) {
    return "—";
  }

  return new Intl.DateTimeFormat("es-ES", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export function eventDescription(event: TaskEvent): string {
  switch (event.type) {
    case "created":
      return "Tarea creada";
    case "status_changed":
      return `Estado: ${labelStatus(event.fromValue)} → ${labelStatus(event.toValue)}`;
    case "edited":
      return "Tarea editada";
    case "notification_sent":
      return "Notificación enviada al cliente";
    case "notification_failed":
      return "Fallo al notificar al cliente";
    default:
      return event.type;
  }
}

function labelStatus(value: string | null): string {
  if (!value) {
    return "—";
  }
  return TASK_STATUS_LABELS[value as TaskStatus] ?? value;
}
