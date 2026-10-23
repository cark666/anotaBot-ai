import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { join } from "node:path";
import type { AiSummary } from "@anotabot/shared";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Env } from "../config/env";
import type { SendMessageOptions, TelegramMessenger } from "../telegram/api";
import { InboxService } from "./service";

const dbFile = `test-inbox-${randomUUID()}.db`;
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
  ADMIN_TELEGRAM_CHAT_ID: "900",
};

const summary: AiSummary = {
  title: "Cambiar el banner",
  summary: "Sustituir la imagen actual.",
  criteria: ["Se ve bien en móvil"],
  priority: "high",
  category: "contenido",
  missingInfo: [],
};

class FakeMessenger implements TelegramMessenger {
  readonly sent: Array<{ chatId: string; text: string; options?: SendMessageOptions }> = [];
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
}

let prisma: PrismaClient;
let messenger: FakeMessenger;
let service: InboxService;

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy", {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: dbUrl },
    stdio: "pipe",
  });

  prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
  messenger = new FakeMessenger();
  service = new InboxService({ prisma, env, messenger });
});

afterAll(async () => {
  await prisma.$disconnect();
  for (const suffix of ["", "-journal", "-wal", "-shm"]) {
    rmSync(`${dbPath}${suffix}`, { force: true });
  }
});

beforeEach(async () => {
  await prisma.contactRequest.deleteMany();
  await prisma.taskEvent.deleteMany();
  await prisma.taskDraft.deleteMany();
  await prisma.task.deleteMany();
  await prisma.message.deleteMany();
  await prisma.conversation.deleteMany();
  await prisma.telegramChat.deleteMany();
  await prisma.client.deleteMany();

  messenger.sent.length = 0;
  messenger.answers.length = 0;

  await prisma.client.create({
    data: { id: "cli_inbox", name: "Acme", company: "Acme S.L." },
  });

  await prisma.telegramChat.create({
    data: {
      id: "chat_inbox",
      clientId: "cli_inbox",
      telegramChatId: "500",
      label: "Ana",
      isPrimary: true,
    },
  });

  await prisma.conversation.create({
    data: {
      id: "cnv_inbox",
      clientId: "cli_inbox",
      chatId: "chat_inbox",
      status: "awaiting_review",
    },
  });

  await prisma.message.create({
    data: {
      id: "msg_inbox",
      conversationId: "cnv_inbox",
      chatId: "chat_inbox",
      authorName: "Ana",
      direction: "inbound",
      content: "Quiero cambiar el banner",
    },
  });

  await prisma.taskDraft.create({
    data: {
      id: "drf_inbox",
      conversationId: "cnv_inbox",
      clientId: "cli_inbox",
      payload: JSON.stringify(summary),
      status: "pending",
    },
  });
});

describe("InboxService", () => {
  it("lista los resúmenes pendientes con su payload", async () => {
    const drafts = await service.listDrafts();

    expect(drafts).toHaveLength(1);
    expect(drafts[0]?.payload).toMatchObject({ title: "Cambiar el banner" });
    expect(drafts[0]?.client.name).toBe("Acme");
  });

  it("excluye el cliente demo de la bandeja y lo marca al notificar", async () => {
    await prisma.client.create({
      data: { id: "cli_demo_inbox", name: "Cliente demo", isDemo: true },
    });
    await prisma.telegramChat.create({
      data: {
        id: "chat_demo_inbox",
        clientId: "cli_demo_inbox",
        telegramChatId: "901",
      },
    });
    await prisma.conversation.create({
      data: {
        id: "cnv_demo_inbox",
        clientId: "cli_demo_inbox",
        chatId: "chat_demo_inbox",
        status: "awaiting_review",
      },
    });
    await prisma.taskDraft.create({
      data: {
        id: "drf_demo_inbox",
        conversationId: "cnv_demo_inbox",
        clientId: "cli_demo_inbox",
        payload: JSON.stringify(summary),
      },
    });

    const drafts = await service.listDrafts();
    expect(drafts.map((draft) => draft.id)).toEqual(["drf_inbox"]);

    await service.notifyDraft("drf_demo_inbox", {
      ai: { name: "Groq", model: "llama-3.3-70b-versatile" },
    });

    const message = messenger.sent.at(-1);
    expect(message?.text).toContain("DEMO");
    expect(message?.text).toContain("🤖 Groq · llama-3.3-70b-versatile");
  });

  it("notifica el resumen al administrador con botones", async () => {
    await service.notifyDraft("drf_inbox");

    const message = messenger.sent.at(-1);
    expect(message?.chatId).toBe("900");
    expect(message?.text).toContain("Nueva petición de Acme");
    expect(message?.options?.reply_markup?.inline_keyboard[0]).toHaveLength(2);
  });

  it("convierte el resumen en tarea al confirmar", async () => {
    const taskId = await service.confirm("drf_inbox", {
      type: "user",
    });

    const task = await prisma.task.findUnique({ where: { id: taskId! } });
    expect(task).toMatchObject({ title: "Cambiar el banner", source: "telegram" });

    const draft = await prisma.taskDraft.findUnique({
      where: { id: "drf_inbox" },
    });
    expect(draft).toMatchObject({ status: "confirmed", taskId });

    const conversation = await prisma.conversation.findUnique({
      where: { id: "cnv_inbox" },
    });
    expect(conversation?.status).toBe("closed");

    const clientMessage = messenger.sent.find(
      (message) => message.chatId === "500" && message.text.includes("Tarea:"),
    );
    expect(clientMessage?.text).toContain("Pendiente de tu aceptación");
    expect(clientMessage?.options?.reply_markup?.inline_keyboard[0]).toEqual([
      { text: "✅ Aceptar", callback_data: `t:${taskId}:a` },
      { text: "❌ Rechazar", callback_data: `t:${taskId}:r` },
    ]);
  });

  it("descarta el resumen sin crear tarea", async () => {
    await service.discard("drf_inbox");

    expect(await prisma.task.count()).toBe(0);
    expect(
      (await prisma.taskDraft.findUnique({ where: { id: "drf_inbox" } }))?.status,
    ).toBe("discarded");
  });

  it("envía una pregunta al cliente y espera su respuesta", async () => {
    await service.ask("drf_inbox", "¿Qué imagen quieres usar?");

    expect(messenger.sent[0]?.chatId).toBe("500");
    expect(messenger.sent[0]?.text).toContain("¿Qué imagen quieres usar?");

    const messages = await prisma.message.findMany({
      where: { direction: "outbound" },
    });
    expect(messages).toHaveLength(1);

    const draft = await prisma.taskDraft.findUnique({
      where: { id: "drf_inbox" },
    });
    expect(draft?.status).toBe("needs_info");

    const conversation = await prisma.conversation.findUnique({
      where: { id: "cnv_inbox" },
    });
    expect(conversation?.status).toBe("awaiting_client_answer");
  });

  it("pregunta la empresa y la guarda antes de avisar al administrador", async () => {
    const first = await service.registerContact({
      telegramChatId: "777",
      authorName: "Luis",
      authorUsername: "luis_acme",
      message: "Hola, quiero trabajar con vosotros",
    });

    expect(first).toBe("company_requested");
    const awaiting = await prisma.contactRequest.findUnique({
      where: { telegramChatId: "777" },
    });
    expect(awaiting?.status).toBe("awaiting_company");
    expect(awaiting?.company).toBeNull();
    expect(messenger.sent.at(-1)?.text).toContain("Empresa: pendiente");

    const second = await service.registerContact({
      telegramChatId: "777",
      authorName: "Luis",
      message: "Acme S.L.",
    });

    expect(second).toBe("pending");
    const request = await prisma.contactRequest.findUnique({
      where: { telegramChatId: "777" },
    });
    expect(request).toMatchObject({
      status: "pending",
      company: "Acme S.L.",
    });
    expect(messenger.sent.at(-1)?.text).toContain("Empresa: Acme S.L.");
  });

  it("crea la empresa al autorizar el contacto", async () => {
    await service.registerContact({
      telegramChatId: "888",
      authorName: "Luis",
      message: "Hola",
    });
    await service.registerContact({
      telegramChatId: "888",
      authorName: "Luis",
      message: "Nueva Empresa S.L.",
    });
    const request = await prisma.contactRequest.findUniqueOrThrow({
      where: { telegramChatId: "888" },
    });

    await service.approveContact(request.id, {});

    const client = await prisma.client.findFirst({
      where: { name: "Nueva Empresa S.L." },
    });
    expect(client).not.toBeNull();

    const chat = await prisma.telegramChat.findUnique({
      where: { telegramChatId: "888" },
    });
    expect(chat?.clientId).toBe(client?.id);
  });

  it("aprueba un contacto y lo vincula a un cliente existente", async () => {
    await service.registerContact({
      telegramChatId: "777",
      authorName: "Luis",
      message: "Hola",
    });
    const request = await prisma.contactRequest.findUniqueOrThrow({
      where: { telegramChatId: "777" },
    });

    await service.approveContact(request.id, { clientId: "cli_inbox" });

    const chat = await prisma.telegramChat.findUnique({
      where: { telegramChatId: "777" },
    });
    expect(chat).toMatchObject({ clientId: "cli_inbox", label: "Luis" });

    const conversation = await prisma.conversation.findFirst({
      where: { chatId: chat?.id },
    });
    expect(conversation?.status).toBe("open");

    const approved = await prisma.contactRequest.findUnique({
      where: { id: request.id },
    });
    expect(approved?.status).toBe("approved");
    expect(messenger.sent.at(-1)?.text).toContain("Acceso autorizado");
  });

  it("reactiva un chat inactivo al aprobar la solicitud", async () => {
    await prisma.telegramChat.update({
      where: { id: "chat_inbox" },
      data: { active: false },
    });
    await prisma.contactRequest.create({
      data: {
        id: "req_reactivate",
        telegramChatId: "500",
        authorName: "Ana",
        message: "Quiero volver",
      },
    });

    await service.approveContact("req_reactivate", { clientId: "cli_inbox" });

    const chat = await prisma.telegramChat.findUnique({
      where: { id: "chat_inbox" },
    });
    expect(chat?.active).toBe(true);
    expect(
      await prisma.conversation.count({
        where: { chatId: "chat_inbox", status: "open" },
      }),
    ).toBe(1);
  });

  it("rechaza un contacto", async () => {
    await service.registerContact({
      telegramChatId: "777",
      authorName: "Luis",
      message: "Hola",
    });
    const request = await prisma.contactRequest.findUniqueOrThrow({
      where: { telegramChatId: "777" },
    });

    await service.rejectContact(request.id);

    expect(
      (await prisma.contactRequest.findUnique({ where: { id: request.id } }))
        ?.status,
    ).toBe("rejected");
    expect(messenger.sent.at(-1)?.text).toContain("No hemos podido autorizar");
  });

  it("procesa los botones del administrador y rechaza los de otros chats", async () => {
    const nonAdmin = await service.handleAdminCallback({
      id: "cb-1",
      from: { id: 1 },
      data: "a:drf_inbox:c",
      message: { message_id: 1, chat: { id: 500 } },
    });
    expect(nonAdmin).toBe(false);

    const admin = await service.handleAdminCallback({
      id: "cb-2",
      from: { id: 1 },
      data: "a:drf_inbox:c",
      message: { message_id: 2, chat: { id: 900 } },
    });
    expect(admin).toBe(true);
    expect(await prisma.task.count()).toBe(1);
  });

  it("permite al cliente aceptar y completar la tarea desde Telegram", async () => {
    const taskId = await service.confirm("drf_inbox", { type: "user" });
    messenger.sent.length = 0;

    const accepted = await service.handleClientCallback({
      id: "cb-accept",
      from: { id: 7001 },
      data: `t:${taskId}:a`,
      message: { message_id: 3, chat: { id: 500 } },
    });

    expect(accepted).toBe(true);
    expect(
      (await prisma.task.findUnique({ where: { id: taskId! } }))?.status,
    ).toBe("todo");
    const acceptedMessage = messenger.sent.find(
      (message) =>
        message.chatId === "500" && message.text.includes("aceptado la tarea"),
    );
    expect(acceptedMessage?.options?.reply_markup).toBeUndefined();
    expect(
      messenger.sent.some(
        (message) =>
          message.chatId === "900" && message.text.includes("aceptó la tarea"),
      ),
    ).toBe(true);

    await prisma.task.update({
      where: { id: taskId! },
      data: { status: "client_review" },
    });

    const completed = await service.handleClientCallback({
      id: "cb-client",
      from: { id: 7001 },
      data: `t:${taskId}:d`,
      message: { message_id: 4, chat: { id: 500 } },
    });

    expect(completed).toBe(true);
    const task = await prisma.task.findUnique({ where: { id: taskId! } });
    expect(task?.status).toBe("done");
    expect(messenger.sent.some((message) => message.chatId === "500")).toBe(true);
    expect(
      messenger.sent.some(
        (message) =>
          message.chatId === "900" && message.text.includes("completó la tarea"),
      ),
    ).toBe(true);
  });

  it("no permite completar la tarea antes de la revisión cliente", async () => {
    const taskId = await service.confirm("drf_inbox", { type: "user" });
    messenger.answers.length = 0;

    const handled = await service.handleClientCallback({
      id: "cb-too-early",
      from: { id: 7001 },
      data: `t:${taskId}:d`,
      message: { message_id: 6, chat: { id: 500 } },
    });

    expect(handled).toBe(true);
    expect(
      (await prisma.task.findUnique({ where: { id: taskId! } }))?.status,
    ).toBe("backlog");
    expect(messenger.answers.at(-1)?.text).toContain("aún no está en revisión");
  });

  it("permite al cliente rechazar la tarea desde Telegram", async () => {
    const taskId = await service.confirm("drf_inbox", { type: "user" });
    messenger.sent.length = 0;

    const rejected = await service.handleClientCallback({
      id: "cb-reject",
      from: { id: 7001 },
      data: `t:${taskId}:r`,
      message: { message_id: 5, chat: { id: 500 } },
    });

    expect(rejected).toBe(true);
    expect(
      (await prisma.task.findUnique({ where: { id: taskId! } }))?.status,
    ).toBe("cancelled");
    expect(
      messenger.sent.some(
        (message) =>
          message.chatId === "900" && message.text.includes("rechazó la tarea"),
      ),
    ).toBe(true);
  });
});
