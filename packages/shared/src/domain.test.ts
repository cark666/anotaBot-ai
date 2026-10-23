import { describe, expect, it } from "vitest";
import { canTransition, TASK_STATUSES } from "./domain";

describe("canTransition", () => {
  it("permite las transiciones del flujo principal", () => {
    expect(canTransition("backlog", "todo")).toBe(true);
    expect(canTransition("todo", "in_progress")).toBe(true);
    expect(canTransition("in_progress", "done")).toBe(true);
  });

  it("permite pasar a revisión cliente y completar desde ahí", () => {
    expect(canTransition("in_progress", "client_review")).toBe(true);
    expect(canTransition("client_review", "done")).toBe(true);
    expect(canTransition("client_review", "in_progress")).toBe(true);
  });

  it("permite cancelar desde cualquier estado activo", () => {
    expect(canTransition("backlog", "cancelled")).toBe(true);
    expect(canTransition("todo", "cancelled")).toBe(true);
    expect(canTransition("in_progress", "cancelled")).toBe(true);
  });

  it("permite reabrir tareas terminadas o canceladas", () => {
    expect(canTransition("done", "todo")).toBe(true);
    expect(canTransition("cancelled", "todo")).toBe(true);
  });

  it("rechaza saltos no definidos y transiciones al mismo estado", () => {
    expect(canTransition("backlog", "done")).toBe(false);
    expect(canTransition("cancelled", "done")).toBe(false);
    for (const status of TASK_STATUSES) {
      expect(canTransition(status, status)).toBe(false);
    }
  });
});
