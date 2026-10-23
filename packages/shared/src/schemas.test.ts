import { describe, expect, it } from "vitest";
import {
  aiSummarySchema,
  clientCreateSchema,
  taskCreateSchema,
  taskListQuerySchema,
  taskUpdateSchema,
} from "./schemas";

const validSummary = {
  title: "Cambiar el banner de la home",
  summary: "Sustituir la imagen actual por la nueva creatividad.",
  criteria: ["El banner muestra la nueva imagen en escritorio y móvil"],
  priority: "medium",
  category: "contenido",
  missingInfo: [],
};

describe("aiSummarySchema", () => {
  it("acepta un resumen válido", () => {
    expect(aiSummarySchema.safeParse(validSummary).success).toBe(true);
  });

  it("rechaza más de tres criterios y más de dos preguntas", () => {
    const result = aiSummarySchema.safeParse({
      ...validSummary,
      criteria: ["a", "b", "c", "d"],
      missingInfo: ["a", "b", "c"],
    });
    expect(result.success).toBe(false);
  });

  it("rechaza campos desconocidos", () => {
    const result = aiSummarySchema.safeParse({ ...validSummary, extra: true });
    expect(result.success).toBe(false);
  });
});

describe("taskCreateSchema", () => {
  it("aplica valores por defecto de prioridad, categoría y estado", () => {
    const parsed = taskCreateSchema.parse({
      clientId: "cli_1",
      title: validSummary.title,
      summary: validSummary.summary,
      criteria: validSummary.criteria,
    });
    expect(parsed).toMatchObject({
      priority: "medium",
      category: "other",
      status: "backlog",
    });
  });

  it("rechaza prioridades fuera del enum", () => {
    const result = taskCreateSchema.safeParse({
      clientId: "cli_1",
      title: validSummary.title,
      summary: validSummary.summary,
      criteria: validSummary.criteria,
      priority: "critical",
    });
    expect(result.success).toBe(false);
  });
});

describe("taskUpdateSchema", () => {
  it("exige al menos un campo editable", () => {
    expect(taskUpdateSchema.safeParse({}).success).toBe(false);
    expect(taskUpdateSchema.safeParse({ status: "todo" }).success).toBe(true);
  });
});

describe("taskListQuerySchema", () => {
  it("convierte la paginación desde query string y limita el tamaño", () => {
    expect(taskListQuerySchema.parse({ page: "2", pageSize: "50" })).toMatchObject({
      page: 2,
      pageSize: 50,
    });
    expect(taskListQuerySchema.safeParse({ pageSize: "500" }).success).toBe(false);
  });
});

describe("clientCreateSchema", () => {
  it("valida el chat numérico de Telegram", () => {
    expect(
      clientCreateSchema.safeParse({ name: "Acme", telegramChatId: "100000001" }).success,
    ).toBe(true);
    expect(
      clientCreateSchema.safeParse({ name: "Acme", telegramChatId: "chat-1" }).success,
    ).toBe(false);
  });
});
