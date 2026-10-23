import { describe, expect, it } from "vitest";
import { eventDescription, formatDateTime, TASK_STATUS_LABELS } from "./format";
import type { TaskEvent } from "./models";

function event(partial: Partial<TaskEvent>): TaskEvent {
  return {
    id: "evt",
    type: "created",
    fromValue: null,
    toValue: null,
    actorType: "system",
    metadata: null,
    createdAt: "2026-10-22T10:00:00.000Z",
    ...partial,
  };
}

describe("format", () => {
  it("traduce los estados del flujo", () => {
    expect(TASK_STATUS_LABELS.in_progress).toBe("En progreso");
    expect(TASK_STATUS_LABELS.client_review).toBe("Revisión cliente");
    expect(TASK_STATUS_LABELS.done).toBe("Hecha");
  });

  it("describe un cambio de estado", () => {
    expect(
      eventDescription(
        event({ type: "status_changed", fromValue: "todo", toValue: "in_progress" }),
      ),
    ).toBe("Estado: Por hacer → En progreso");
  });

  it("describe los eventos de notificación", () => {
    expect(eventDescription(event({ type: "notification_sent" }))).toBe(
      "Notificación enviada al cliente",
    );
    expect(eventDescription(event({ type: "notification_failed" }))).toBe(
      "Fallo al notificar al cliente",
    );
  });

  it("formatea fechas y muestra un guion si no hay valor", () => {
    expect(formatDateTime(null)).toBe("—");
    expect(formatDateTime("2026-10-22T10:00:00.000Z")).not.toBe("—");
  });
});
