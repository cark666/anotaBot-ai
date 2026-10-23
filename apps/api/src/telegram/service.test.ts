import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { join } from "node:path";
import type { AiSummary } from "@anotabot/shared";
import type { TaskDraft } from "@prisma/client";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AiError } from "../ai/errors";
import type { RequestSummarizer } from "../ai/summarizer";
import type { Env } from "../config/env";
import type { SendMessageOptions, TelegramMessenger } from "./api";
import { TelegramService } from "./service";
import type { TelegramCallbackQuery, TelegramUpdate } from "./types";

const CHAT_ID = 100000001;
const ADMIN_CHAT_ID = 100000099;
const dbFile = `test-telegram-${randomUUID()}.db`;
const dbUrl = `file:./${dbFile}`;
const dbPath = join(process.cwd(), "prisma", dbFile);

const env: Env = {
  NODE_ENV: "test",
  PORT: 3000,
  DATABASE_URL: dbUrl,
  JWT_SECRET: "t".repeat(32),
  TELEGRAM_MODE: "polling",
  AI_PROVIDER: "deepseek",
  PUBLIC_WEB_URL: "https://panel.test",
};

const summary: AiSummary = {
  title: "Cambiar el banner de la home",
  summary: "Sustituir la imagen actual por la nueva creatividad.",
  criteria: ["El banner se ve bien en escritorio", "Se adapta a móvil"],
  priority: "high",
  category: "contenido",
  missingInfo: [],
};

class FakeMessenger implements TelegramMessenger {
  readonly sent: Array<{
    chatId: string;
    text: string;
    options?: SendMessageOptions;
  }> = [];
  readonly answers: Array<{ id: string; text?: string }> = [];

  async sendMessage(
    chatId: string,
    text: string,
    options?: SendMessageOptions,
  ): Promise<void> {
    this.sent.push({ chatId, text, options });
  }

  async answerCallbackQuery(callbackId: string, text?: string): Promise<void> {
    this.answers.push({ id: callbackId, text });
  }

  reset(): void {
    this.sent.length = 0;
    this.answers.length = 0;
  }
}

class FakeSummarizer implements RequestSummarizer {
  readonly calls: string[] = [];
  summaries: AiSummary[] = [summary];
  fail = false;
  lastUsed: {
    name: string;
    model: string;
    at: Date;
  } | null = null;

  async summarize(text: string): Promise<AiSummary[]> {
    this.calls.push(text);
    if (this.fail) {
      throw new AiError("HTTP_ERROR", "Proveedor caído");
    }
    this.lastUsed = {
      name: "Groq",
      model: "llama-3.3-70b-versatile",
      at: new Date(),
    };
    return this.summaries;
  }

  status() {
    return {
      providers: [
        { name: "Groq", model: "llama-3.3-70b-versatile" },
        { name: "Gemini", model: "gemini-3.5-flash" },
      ],
      lastUsed: this.lastUsed,
    };
  }

  reset(value: AiSummary | AiSummary[] = summary): void {
    this.calls.length = 0;
    this.summaries = Array.isArray(value) ? value : [value];
    this.fail = false;
    this.lastUsed = null;
  }
}

let prisma: PrismaClient;
let messenger: FakeMessenger;
let summarizer: FakeSummarizer;
let service: TelegramService;
let adminService: TelegramService;

const inbox = {
  registerContact: vi.fn(
    async (_input: {
      telegramChatId: string;
      authorTelegramId?: string;
      authorName?: string;
      authorUsername?: string;
      message: string;
    }): Promise<"company_requested" | "pending"> => "pending",
  ),
  notifyDrafts: vi.fn(async (_drafts: TaskDraft[]) => undefined),
  handleAdminCallback: vi.fn(
    async (_query: TelegramCallbackQuery) => false,
  ),
  handleClientCallback: vi.fn(
    async (_query: TelegramCallbackQuery) => false,
  ),
};

function messageUpdate(
  updateId: number,
  messageId: number,
  text?: string,
  chatId = CHAT_ID,
  author: { id: number; first_name?: string; username?: string } = {
    id: 7001,
    first_name: "Ana",
    username: "ana_acme",
  },
): TelegramUpdate {
  return {
    update_id: updateId,
    message: {
      message_id: messageId,
      chat: { id: chatId },
      from: author,
      text,
    },
  };
}

function callbackUpdate(updateId: number, data: string, chatId = CHAT_ID): TelegramUpdate {
  return {
    update_id: updateId,
    callback_query: {
      id: `cb-${updateId}`,
      from: { id: 1 },
      data,
      message: { message_id: 99, chat: { id: chatId } },
    },
  };
}

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy", {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: dbUrl },
    stdio: "pipe",
  });

  prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
  messenger = new FakeMessenger();
  summarizer = new FakeSummarizer();
  service = new TelegramService({
    prisma,
    env,
    messenger,
    summarizer,
    inbox,
    autoFlush: false,
  });
});

afterAll(async () => {
  service.stop();
  await prisma.$disconnect();
  for (const suffix of ["", "-journal", "-wal", "-shm"]) {
    rmSync(`${dbPath}${suffix}`, { force: true });
  }
});

beforeEach(async () => {
  await prisma.taskEvent.deleteMany();
  await prisma.taskDraft.deleteMany();
  await prisma.task.deleteMany();
  await prisma.message.deleteMany();
  await prisma.conversation.deleteMany();
  await prisma.processedUpdate.deleteMany();
  await prisma.contactRequest.deleteMany();
  await prisma.client.deleteMany();

  await prisma.client.create({
    data: {
      id: "cli_bot_test",
      name: "Acme Bot",
      company: "Acme",
    },
  });

  await prisma.telegramChat.createMany({
    data: [
      {
        id: "chat_bot_ana",
        clientId: "cli_bot_test",
        telegramChatId: String(CHAT_ID),
        label: "Ana",
        isPrimary: true,
      },
      {
        id: "chat_bot_luis",
        clientId: "cli_bot_test",
        telegramChatId: "100000004",
        label: "Luis",
      },
    ],
  });

  messenger.reset();
  summarizer.reset();
  inbox.registerContact.mockClear();
  inbox.registerContact.mockResolvedValue("pending");
  inbox.notifyDrafts.mockClear();
  inbox.handleAdminCallback.mockClear();
  inbox.handleAdminCallback.mockResolvedValue(false);
  inbox.handleClientCallback.mockClear();
  inbox.handleClientCallback.mockResolvedValue(false);

  adminService = new TelegramService({
    prisma,
    env: { ...env, ADMIN_TELEGRAM_CHAT_ID: String(ADMIN_CHAT_ID) },
    messenger,
    summarizer,
    inbox,
    autoFlush: false,
  });
});

async function createDraft(): Promise<string> {
  await service.handleUpdate(messageUpdate(1, 1, "Quiero cambiar el banner"));
  await service.handleUpdate(messageUpdate(2, 2, "/listo"));
  const draft = await prisma.taskDraft.findFirst({ where: { status: "pending" } });
  if (!draft) {
    throw new Error("No se creó el borrador");
  }
  return draft.id;
}

describe("TelegramService", () => {
  it("registra un contacto desconocido sin persistir ni llamar a la IA", async () => {
    await service.handleUpdate(messageUpdate(1, 1, "Hola", 999999));

    expect(await prisma.message.count()).toBe(0);
    expect(summarizer.calls).toHaveLength(0);
    expect(inbox.registerContact).toHaveBeenCalledWith(
      expect.objectContaining({ telegramChatId: "999999", message: "Hola" }),
    );
    expect(messenger.sent[0]?.text).toContain("solicitud");
  });

  it("vuelve a pedir autorización si el cliente está eliminado", async () => {
    await prisma.client.update({
      where: { id: "cli_bot_test" },
      data: { deletedAt: new Date(), active: false },
    });
    await prisma.telegramChat.updateMany({
      where: { clientId: "cli_bot_test" },
      data: { active: false },
    });

    await service.handleUpdate(messageUpdate(1, 1, "Hola de nuevo", CHAT_ID));

    expect(inbox.registerContact).toHaveBeenCalledWith(
      expect.objectContaining({ telegramChatId: String(CHAT_ID) }),
    );
    expect(messenger.sent[0]?.text).toContain("pendiente de revisión");
  });

  it("pregunta la empresa al primer contacto", async () => {
    inbox.registerContact.mockResolvedValue("company_requested");

    await service.handleUpdate(messageUpdate(1, 1, "Hola", 999999));

    expect(messenger.sent[0]?.text).toContain("¿De qué empresa eres?");
  });

  it("persiste el mensaje, el autor y acusa recibo", async () => {
    await service.handleUpdate(messageUpdate(1, 10, "Quiero cambiar el banner"));

    const stored = await prisma.message.findFirst();
    expect(stored?.content).toBe("Quiero cambiar el banner");
    expect(stored?.authorName).toBe("Ana");
    expect(stored?.authorTelegramId).toBe("7001");
    expect(stored?.chatId).toBe("chat_bot_ana");
    expect(messenger.sent.at(-1)?.text).toContain("Anotado");

    const conversation = await prisma.conversation.findFirst();
    expect(conversation?.status).toBe("open");
    expect(conversation?.chatId).toBe("chat_bot_ana");
  });

  it("soporta dos chats privados del mismo cliente sin mezclar conversaciones", async () => {
    await service.handleUpdate(messageUpdate(1, 10, "Soy Ana", CHAT_ID));
    await service.handleUpdate(
      messageUpdate(2, 10, "Soy Luis", 100000004, {
        id: 7002,
        first_name: "Luis",
      }),
    );

    const messages = await prisma.message.findMany({
      orderBy: { createdAt: "asc" },
    });
    expect(messages).toHaveLength(2);
    expect(messages.map((message) => message.authorName)).toEqual([
      "Ana",
      "Luis",
    ]);
    expect(new Set(messages.map((message) => message.chatId)).size).toBe(2);
    expect(await prisma.conversation.count()).toBe(2);

    await service.handleUpdate(messageUpdate(3, 11, "/listo", CHAT_ID));

    const draft = await prisma.taskDraft.findFirst();
    const anaConversation = await prisma.conversation.findFirst({
      where: { chatId: "chat_bot_ana" },
    });
    expect(draft?.conversationId).toBe(anaConversation?.id);

    const luisConversation = await prisma.conversation.findFirst({
      where: { chatId: "chat_bot_luis" },
    });
    expect(luisConversation?.status).toBe("open");
  });

  it("genera el resumen y lo envía a la bandeja del administrador", async () => {
    const draftId = await createDraft();

    const conversation = await prisma.conversation.findFirst();
    expect(conversation?.status).toBe("awaiting_review");
    expect(inbox.notifyDrafts).toHaveBeenCalledTimes(1);
    expect(inbox.notifyDrafts.mock.calls[0]?.[0]?.[0]?.id).toBe(draftId);

    const clientMessage = messenger.sent.at(-1);
    expect(clientMessage?.text).toContain("He pasado tu petición al equipo");
    expect(clientMessage?.options?.reply_markup).toBeUndefined();
    expect(await prisma.task.count()).toBe(0);
  });

  it("procesa una sola vez el mismo update_id", async () => {
    const update = messageUpdate(1, 10, "Quiero cambiar el banner");
    await service.handleUpdate(update);
    await service.handleUpdate(update);

    expect(await prisma.message.count()).toBe(1);

    const listo = messageUpdate(2, 11, "/listo");
    await service.handleUpdate(listo);
    await service.handleUpdate(listo);

    expect(await prisma.taskDraft.count()).toBe(1);
    expect(summarizer.calls).toHaveLength(1);
  });

  it("genera un resumen por petición independiente", async () => {
    summarizer.summaries = [
      summary,
      { ...summary, title: "Aviso por email en el formulario" },
    ];

    await service.handleUpdate(messageUpdate(1, 1, "Dos cosas distintas"));
    await service.handleUpdate(messageUpdate(2, 2, "/listo"));

    expect(await prisma.taskDraft.count({ where: { status: "pending" } })).toBe(2);
    expect(inbox.notifyDrafts.mock.calls[0]?.[0]).toHaveLength(2);
  });

  it("mantiene las dudas de la IA para que las revise el administrador", async () => {
    summarizer.summaries = [
      { ...summary, missingInfo: ["¿Qué imagen quieres usar?"] },
    ];

    await service.handleUpdate(messageUpdate(1, 1, "Quiero cambiar el banner"));
    await service.handleUpdate(messageUpdate(2, 2, "/listo"));

    const draft = await prisma.taskDraft.findFirst();
    expect(draft).not.toBeNull();
    expect(JSON.parse(draft?.payload ?? "{}").missingInfo).toEqual([
      "¿Qué imagen quieres usar?",
    ]);
    expect(messenger.sent.at(-1)?.text).not.toContain("¿Qué imagen");
    expect(await prisma.conversation.findFirst()).toMatchObject({
      status: "awaiting_review",
    });
  });

  it("trunca mensajes largos y avisa", async () => {
    await service.handleUpdate(messageUpdate(1, 1, "x".repeat(4_100)));

    const stored = await prisma.message.findFirst();
    expect(stored?.content).toHaveLength(4_000);
    expect(
      messenger.sent.some((message) => message.text.includes("muy largo")),
    ).toBe(true);
  });

  it("rechaza contenido que no es texto", async () => {
    await service.handleUpdate(messageUpdate(1, 1));

    expect(await prisma.message.count()).toBe(0);
    expect(messenger.sent[0]?.text).toContain("solo puedo procesar mensajes de texto");
  });

  it("deja la conversación en la bandeja si falla la IA", async () => {
    summarizer.fail = true;

    await service.handleUpdate(messageUpdate(1, 1, "Quiero cambiar el banner"));
    await service.handleUpdate(messageUpdate(2, 2, "/listo"));

    expect(await prisma.taskDraft.count()).toBe(1);
    const draft = await prisma.taskDraft.findFirst();
    expect(draft?.status).toBe("pending");
    expect(JSON.parse(draft?.payload ?? "{}").title).toContain("Revisión manual");

    const conversation = await prisma.conversation.findFirst();
    expect(conversation?.status).toBe("awaiting_review");
    expect(messenger.sent.at(-1)?.text).toBe(
      "He recibido tu petición. La revisaremos en las próximas horas y te enviaremos la tarea para que la aceptes o rechaces.",
    );
    expect(
      messenger.sent.some(
        (message) =>
          message.text.includes("Espera") ||
          message.text.includes("vuelve a enviar") ||
          message.text.includes("saturados"),
      ),
    ).toBe(false);
  });

  it("no duplica el borrador manual al repetir /listo", async () => {
    summarizer.fail = true;

    await service.handleUpdate(messageUpdate(1, 1, "Quiero cambiar el banner"));
    await service.handleUpdate(messageUpdate(2, 2, "/listo"));
    messenger.sent.length = 0;

    await service.handleUpdate(messageUpdate(3, 3, "/listo"));

    expect(await prisma.taskDraft.count()).toBe(1);
    expect(messenger.sent).toHaveLength(0);
  });

  it("avisa cuando /listo no tiene mensajes", async () => {
    await service.handleUpdate(messageUpdate(1, 1, "/listo"));

    expect(messenger.sent[0]?.text).toContain("No hay nada que procesar");
  });

  it("delega los botones del administrador en la bandeja", async () => {
    inbox.handleAdminCallback.mockResolvedValue(true);

    await service.handleUpdate(callbackUpdate(1, "a:draft-1:c"));

    expect(inbox.handleAdminCallback).toHaveBeenCalledTimes(1);
  });

  it("delega el botón de completar del cliente en la bandeja", async () => {
    inbox.handleClientCallback.mockResolvedValue(true);

    await service.handleUpdate(callbackUpdate(1, "t:task-1:d"));

    expect(inbox.handleClientCallback).toHaveBeenCalledTimes(1);
  });

  it("responde acción no válida a callbacks de cliente", async () => {
    await service.handleUpdate(callbackUpdate(1, "d:draft-1:c"));

    expect(messenger.answers.at(-1)?.text).toContain("Acción no válida");
  });
});

describe("TelegramService · modos del administrador", () => {
  const adminMessage = (updateId: number, text: string) =>
    messageUpdate(updateId, updateId, text, ADMIN_CHAT_ID);

  it("activa el modo demo con un cliente sandbox aislado", async () => {
    await adminService.handleUpdate(adminMessage(1, "/modo demo"));

    const demo = await prisma.client.findFirst({ where: { isDemo: true } });
    const chat = await prisma.telegramChat.findUnique({
      where: { telegramChatId: String(ADMIN_CHAT_ID) },
    });

    expect(demo?.name).toBe("Cliente demo");
    expect(chat?.clientId).toBe(demo?.id);
    expect(messenger.sent.at(-1)?.text).toContain("Modo demo activado");
  });

  it("procesa los mensajes del demo como los de un cliente", async () => {
    await adminService.handleUpdate(adminMessage(1, "/modo demo"));
    await adminService.handleUpdate(adminMessage(2, "Quiero cambiar el banner"));
    await adminService.handleUpdate(adminMessage(3, "/listo"));

    const demo = await prisma.client.findFirst({ where: { isDemo: true } });
    const message = await prisma.message.findFirst();
    const draft = await prisma.taskDraft.findFirst();

    expect(message?.content).toBe("Quiero cambiar el banner");
    expect(draft?.clientId).toBe(demo?.id);
    expect(summarizer.calls).toHaveLength(1);
    expect(inbox.notifyDrafts).toHaveBeenCalledWith(
      [expect.objectContaining({ id: draft?.id })],
      { ai: { name: "Groq", model: "llama-3.3-70b-versatile" } },
    );
  });

  it("reinicia la conversación demo al volver a entrar", async () => {
    await adminService.handleUpdate(adminMessage(1, "/modo demo"));
    await adminService.handleUpdate(adminMessage(2, "Quiero cambiar el banner"));
    await adminService.handleUpdate(adminMessage(3, "/listo"));

    await adminService.handleUpdate(adminMessage(4, "/modo demo"));

    expect(await prisma.taskDraft.findFirst()).toMatchObject({
      status: "discarded",
    });
    expect(await prisma.conversation.findFirst()).toMatchObject({
      status: "closed",
    });
  });

  it("vuelve al modo main y deja de tratar los mensajes como peticiones", async () => {
    await adminService.handleUpdate(adminMessage(1, "/modo demo"));
    await adminService.handleUpdate(adminMessage(2, "/modo main"));
    await adminService.handleUpdate(adminMessage(3, "Hola"));

    expect(await prisma.message.count()).toBe(0);
    expect(messenger.sent.at(-1)?.text).toContain("Comandos disponibles");
  });

  it("informa de la IA configurada y de la última usada", async () => {
    summarizer.lastUsed = {
      name: "Gemini",
      model: "gemini-3.5-flash",
      at: new Date(),
    };

    await adminService.handleUpdate(adminMessage(1, "/ia"));

    const text = messenger.sent.at(-1)?.text;
    expect(text).toContain("Groq · llama-3.3-70b-versatile → Gemini · gemini-3.5-flash");
    expect(text).toContain("Último uso: Gemini · gemini-3.5-flash");
  });

  it("responde con ayuda ante un comando desconocido", async () => {
    await adminService.handleUpdate(adminMessage(1, "/desconocido"));

    expect(messenger.sent.at(-1)?.text).toContain("Comandos disponibles");
  });
});
