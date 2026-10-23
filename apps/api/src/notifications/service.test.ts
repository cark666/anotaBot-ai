import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Env } from "../config/env";
import {
  TelegramApiError,
  type SendMessageOptions,
  type TelegramMessenger,
} from "../telegram/api";
import { NotificationService } from "./service";

const dbFile = `test-notifications-${randomUUID()}.db`;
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
  ADMIN_TELEGRAM_CHAT_ID: "999",
};

class FakeMessenger implements TelegramMessenger {
  readonly sent: Array<{
    chatId: string;
    text: string;
    options?: SendMessageOptions;
  }> = [];
  readonly failures: unknown[] = [];
  attempts = 0;

  async sendMessage(
    chatId: string,
    text: string,
    options?: SendMessageOptions,
  ): Promise<void> {
    this.attempts += 1;
    const failure = this.failures.shift();
    if (failure) {
      throw failure;
    }
    this.sent.push({ chatId, text, options });
  }

  async answerCallbackQuery(): Promise<void> {}
}

let prisma: PrismaClient;
let messenger: FakeMessenger;
let service: NotificationService;

const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

async function waitFor(
  predicate: () => boolean | Promise<boolean>,
  timeoutMs = 8_000,
): Promise<void> {
  const startedAt = Date.now();

  while (!(await predicate())) {
    if (Date.now() - startedAt > timeoutMs) {
      throw new Error("Timeout esperando la condición");
    }
    await wait(100);
  }
}

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy", {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: dbUrl },
    stdio: "pipe",
  });

  prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
  messenger = new FakeMessenger();
});

afterAll(async () => {
  service?.stop();
  await prisma.$disconnect();
  for (const suffix of ["", "-journal", "-wal", "-shm"]) {
    rmSync(`${dbPath}${suffix}`, { force: true });
  }
});

beforeEach(async () => {
  service?.stop();
  service = new NotificationService({
    prisma,
    env,
    messenger,
    windowMs: 10_000,
    retryDelayMs: 20,
  });

  await prisma.taskEvent.deleteMany();
  await prisma.taskDraft.deleteMany();
  await prisma.task.deleteMany();
  await prisma.message.deleteMany();
  await prisma.conversation.deleteMany();
  await prisma.client.deleteMany();

  await prisma.client.create({
    data: {
      id: "cli_notify",
      name: "Cliente Notificado",
    },
  });

  await prisma.telegramChat.create({
    data: {
      id: "chat_notify",
      clientId: "cli_notify",
      telegramChatId: "500",
      label: "Ana",
      isPrimary: true,
    },
  });

  await prisma.telegramChat.create({
    data: {
      id: "chat_notify_2",
      clientId: "cli_notify",
      telegramChatId: "501",
      label: "Luis",
      isPrimary: false,
    },
  });

  await prisma.task.create({
    data: {
      id: "tsk_notify",
      clientId: "cli_notify",
      title: "Cambiar el banner",
      summary: "Resumen",
      criteria: JSON.stringify(["Criterio"]),
      status: "done",
      priority: "medium",
      category: "contenido",
      source: "telegram",
    },
  });

  messenger.sent.length = 0;
  messenger.failures.length = 0;
  messenger.attempts = 0;
});

describe("NotificationService", () => {
  it("AC-1: notifica un cambio de estado y lo audita", async () => {
    service.notifyStatusChange("tsk_notify");
    await wait(600);

    expect(messenger.sent).toHaveLength(1);
    expect(messenger.sent[0]?.chatId).toBe("500");
    expect(messenger.sent[0]?.text).toContain("Cambiar el banner");
    expect(messenger.sent[0]?.text).toContain("Hecha");
    expect(messenger.sent[0]?.text).not.toContain("/tasks/");

    const events = await prisma.taskEvent.findMany({
      where: { taskId: "tsk_notify" },
    });
    expect(events.some((event) => event.type === "notification_sent")).toBe(true);
  });

  it("envía el botón de completar al pasar a revisión cliente", async () => {
    await prisma.task.update({
      where: { id: "tsk_notify" },
      data: { status: "client_review" },
    });

    service.notifyStatusChange("tsk_notify");
    await wait(600);

    const message = messenger.sent.at(-1);
    expect(message?.text).toContain("lista para tu revisión");
    expect(
      message?.options?.reply_markup?.inline_keyboard[0]?.[0]?.callback_data,
    ).toBe("t:tsk_notify:d");
  });

  it("AC-2: no notifica si el cliente las tiene desactivadas", async () => {
    await prisma.client.update({
      where: { id: "cli_notify" },
      data: { notificationsEnabled: false },
    });

    service.notifyStatusChange("tsk_notify");
    await wait(500);

    expect(messenger.sent).toHaveLength(0);
  });

  it("AC-5: reintenta una vez un fallo transitorio", async () => {
    messenger.failures.push(new Error("network"));

    service.notifyStatusChange("tsk_notify");
    await wait(700);

    expect(messenger.attempts).toBe(2);
    expect(messenger.sent).toHaveLength(1);
  });

  it("AC-6: desactiva notificaciones y avisa al admin si el cliente bloqueó el bot", async () => {
    messenger.failures.push(new TelegramApiError("Forbidden", 403));

    service.notifyStatusChange("tsk_notify");
    await waitFor(async () => {
      const current = await prisma.client.findUnique({
        where: { id: "cli_notify" },
      });
      return (
        current?.notificationsEnabled === false &&
        messenger.sent.some((message) => message.chatId === "999")
      );
    });

    const client = await prisma.client.findUnique({ where: { id: "cli_notify" } });
    expect(client?.notificationsEnabled).toBe(false);
    expect(
      messenger.sent.some((message) => message.chatId === "999"),
    ).toBe(true);

    const events = await prisma.taskEvent.findMany({
      where: { taskId: "tsk_notify" },
    });
    expect(events.some((event) => event.type === "notification_failed")).toBe(true);
  });

  it("CE-1: respeta retry_after de un 429", async () => {
    messenger.failures.push(new TelegramApiError("Too Many Requests", 429, 0.01));

    service.notifyStatusChange("tsk_notify");
    await wait(700);

    expect(messenger.attempts).toBe(2);
    expect(messenger.sent).toHaveLength(1);
  });

  it("AC-7: agrupa varios cambios en un único mensaje resumen", async () => {
    const secondTask = await prisma.task.create({
      data: {
        id: "tsk_notify_2",
        clientId: "cli_notify",
        title: "Corregir el footer",
        summary: "Resumen",
        criteria: JSON.stringify(["Criterio"]),
        status: "in_progress",
        priority: "low",
        category: "contenido",
        source: "telegram",
      },
    });

    const thirdTask = await prisma.task.create({
      data: {
        id: "tsk_notify_3",
        clientId: "cli_notify",
        title: "Ajustar el formulario",
        summary: "Resumen",
        criteria: JSON.stringify(["Criterio"]),
        status: "todo",
        priority: "medium",
        category: "funcionalidad",
        source: "manual",
      },
    });

    service.notifyStatusChange("tsk_notify");
    await waitFor(() => messenger.sent.length === 1);
    service.notifyStatusChange(secondTask.id);
    service.notifyStatusChange(thirdTask.id);
    await waitFor(() => service.pendingCount("cli_notify") === 2);
    await service.flushAll();

    expect(messenger.sent).toHaveLength(2);
    expect(messenger.sent[1]?.text).toContain("Resumen de cambios");
    expect(messenger.sent[1]?.text).toContain("Corregir el footer");
    expect(messenger.sent[1]?.text).toContain("Ajustar el formulario");
  });
});
