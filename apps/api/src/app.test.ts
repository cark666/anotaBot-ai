import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { PrismaClient } from "@prisma/client";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildApp } from "./app";
import { hashPassword } from "./auth/password";
import type { Env } from "./config/env";

const dbFile = `test-${randomUUID()}.db`;
const dbUrl = `file:./${dbFile}`;
const dbPath = join(process.cwd(), "prisma", dbFile);

const env: Env = {
  NODE_ENV: "test",
  PORT: 3000,
  DATABASE_URL: dbUrl,
  JWT_SECRET: "t".repeat(32),
  TELEGRAM_MODE: "polling",
  AI_PROVIDER: "deepseek",
  AI_MODEL: "deepseek-chat",
};

const ADMIN_PASSWORD = "admin-password-123";
const MEMBER_PASSWORD = "member-password-123";

let app: FastifyInstance;
let prisma: PrismaClient;
let adminCookie: string;
let memberCookie: string;
const notifier = { notifyStatusChange: vi.fn() };

function cookieFrom(response: { headers: Record<string, unknown> }): string {
  const header = response.headers["set-cookie"];
  const value = Array.isArray(header) ? header[0] : header;
  if (typeof value !== "string") {
    throw new Error("La respuesta no incluye cookie");
  }
  return value.split(";")[0] ?? "";
}

async function login(
  email: string,
  password: string,
  remoteAddress = "127.0.0.1",
) {
  return app.inject({
    method: "POST",
    url: "/api/auth/login",
    payload: { email, password },
    remoteAddress,
  });
}

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy", {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: dbUrl },
    stdio: "pipe",
  });

  prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
  app = await buildApp({ env, prisma, statusNotifier: notifier });

  const [adminHash, memberHash] = await Promise.all([
    hashPassword(ADMIN_PASSWORD),
    hashPassword(MEMBER_PASSWORD),
  ]);

  await prisma.user.createMany({
    data: [
      {
        id: "usr_admin_test",
        email: "admin@test.dev",
        passwordHash: adminHash,
        role: "admin",
      },
      {
        id: "usr_member_test",
        email: "member@test.dev",
        passwordHash: memberHash,
        role: "member",
      },
    ],
  });

  await prisma.client.createMany({
    data: [
      {
        id: "cli_acme_test",
        name: "Acme Test",
      },
      {
        id: "cli_norte_test",
        name: "Norte Test",
        notificationsEnabled: false,
      },
    ],
  });

  await prisma.telegramChat.createMany({
    data: [
      {
        id: "chat_acme_test",
        clientId: "cli_acme_test",
        telegramChatId: "111111111",
        label: "Ana",
        isPrimary: true,
      },
      {
        id: "chat_norte_test",
        clientId: "cli_norte_test",
        telegramChatId: "222222222",
        label: "Norte",
        isPrimary: true,
      },
    ],
  });

  await prisma.task.create({
    data: {
      id: "tsk_seed_test",
      clientId: "cli_acme_test",
      title: "Tarea de ejemplo",
      summary: "Resumen de ejemplo",
      criteria: JSON.stringify(["Criterio uno"]),
      status: "backlog",
      priority: "medium",
      category: "contenido",
      source: "telegram",
    },
  });

  await prisma.conversation.create({
    data: {
      id: "cnv_test",
      clientId: "cli_acme_test",
      chatId: "chat_acme_test",
      status: "awaiting_confirmation",
      messages: {
        create: {
          id: "msg_test",
          direction: "inbound",
          content: "Quiero cambiar el banner",
        },
      },
    },
  });

  await prisma.taskDraft.create({
    data: {
      id: "drf_test",
      conversationId: "cnv_test",
      clientId: "cli_acme_test",
      payload: JSON.stringify({
        title: "Tarea de ejemplo",
        summary: "Resumen de ejemplo",
        criteria: ["Criterio uno"],
        priority: "medium",
        category: "contenido",
        missingInfo: [],
      }),
      status: "confirmed",
      taskId: "tsk_seed_test",
    },
  });

  const [adminLogin, memberLogin] = await Promise.all([
    login("admin@test.dev", ADMIN_PASSWORD),
    login("member@test.dev", MEMBER_PASSWORD),
  ]);

  adminCookie = cookieFrom(adminLogin);
  memberCookie = cookieFrom(memberLogin);
});

afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
  for (const suffix of ["", "-journal", "-wal", "-shm"]) {
    rmSync(`${dbPath}${suffix}`, { force: true });
  }
});

describe("auth", () => {
  it("AC-1/AC-3: inicia sesión, devuelve cookie httpOnly y permite consultar /me", async () => {
    const response = await login("admin@test.dev", ADMIN_PASSWORD);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ role: "admin" });
    expect(response.headers["set-cookie"]).toContain("HttpOnly");
    expect(response.headers["set-cookie"]).toContain("SameSite=Strict");

    const me = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: { cookie: cookieFrom(response) },
    });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({ email: "admin@test.dev", role: "admin" });
  });

  it("AC-2/CE-1: rechaza credenciales inválidas y datos incompletos", async () => {
    const invalid = await login("admin@test.dev", "incorrecta");
    expect(invalid.statusCode).toBe(401);
    expect(invalid.headers["set-cookie"]).toBeUndefined();

    const missing = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "admin@test.dev" },
    });
    expect(missing.statusCode).toBe(400);
    expect(missing.json().error.code).toBe("VALIDATION_ERROR");
  });

  it("AC-4: el logout elimina la cookie", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/auth/logout",
      headers: { cookie: adminCookie },
    });
    expect(response.statusCode).toBe(204);
    expect(response.headers["set-cookie"]).toContain("Max-Age=0");
  });

  it("AC-5/CE-3: bloquea tras cinco fallos para el mismo email e IP", async () => {
    const ip = "10.10.10.10";
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await login("rate-limit@test.dev", "incorrecta", ip);
      expect(response.statusCode).toBe(401);
    }

    const blocked = await login("rate-limit@test.dev", "incorrecta", ip);
    expect(blocked.statusCode).toBe(429);
    expect(blocked.headers["retry-after"]).toBeDefined();
    expect(blocked.json().error.code).toBe("TOO_MANY_ATTEMPTS");
  });

  it("AC-6: un member puede consultar clientes pero no crearlos", async () => {
    const list = await app.inject({
      method: "GET",
      url: "/api/clients",
      headers: { cookie: memberCookie },
    });
    expect(list.statusCode).toBe(200);

    const create = await app.inject({
      method: "POST",
      url: "/api/clients",
      headers: { cookie: memberCookie },
      payload: { name: "No permitido", telegramChatId: "444444444" },
    });
    expect(create.statusCode).toBe(403);
  });

  it("AC-8/CE-4: rechaza una cookie manipulada", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: { cookie: "session=token.invalido.falso" },
    });
    expect(response.statusCode).toBe(401);
    expect(response.json().error.code).toBe("UNAUTHORIZED");
  });

  it("CE-2: un usuario desactivado no puede iniciar sesión", async () => {
    await prisma.user.update({
      where: { id: "usr_member_test" },
      data: { active: false },
    });

    const response = await login("member@test.dev", MEMBER_PASSWORD);
    expect(response.statusCode).toBe(401);

    await prisma.user.update({
      where: { id: "usr_member_test" },
      data: { active: true },
    });
  });
});

describe("tasks", () => {
  it("AC-1: exige sesión salvo en endpoints públicos", async () => {
    const response = await app.inject({ method: "GET", url: "/api/tasks" });
    expect(response.statusCode).toBe(401);
  });

  it("AC-2: lista con filtros y paginación", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/tasks?status=backlog&pageSize=10",
      headers: { cookie: adminCookie },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ page: 1, pageSize: 10 });
    expect(response.json().items.length).toBeGreaterThan(0);
    expect(response.json().items[0]).toHaveProperty("client.name");
  });

  it("AC-3: crea una tarea manual y registra el evento", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/tasks",
      headers: { cookie: adminCookie },
      payload: {
        clientId: "cli_acme_test",
        title: "Nueva tarea manual",
        summary: "Creada desde el panel",
        criteria: ["Queda visible en el listado"],
        priority: "high",
      },
    });

    expect(response.statusCode).toBe(201);
    const body = response.json();
    expect(body.source).toBe("manual");
    expect(body.criteria).toEqual(["Queda visible en el listado"]);
    expect(notifier.notifyStatusChange).toHaveBeenCalledWith(body.id);

    const events = await prisma.taskEvent.findMany({
      where: { taskId: body.id },
    });
    expect(events).toHaveLength(1);
    expect(events[0]?.type).toBe("created");
  });

  it("AC-4: el detalle incluye criterios, mensajes de origen y auditoría", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/tasks/tsk_seed_test",
      headers: { cookie: adminCookie },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.criteria).toEqual(["Criterio uno"]);
    expect(body.draft.conversation.messages).toHaveLength(1);
    expect(body.events).toEqual([]);
  });

  it("AC-5/CE-3: aplica transiciones válidas y rechaza las inválidas", async () => {
    const invalid = await app.inject({
      method: "PATCH",
      url: "/api/tasks/tsk_seed_test",
      headers: { cookie: adminCookie },
      payload: { status: "done" },
    });
    expect(invalid.statusCode).toBe(409);

    const valid = await app.inject({
      method: "PATCH",
      url: "/api/tasks/tsk_seed_test",
      headers: { cookie: adminCookie },
      payload: { status: "todo" },
    });
    expect(valid.statusCode).toBe(200);
    expect(valid.json().status).toBe("todo");
    expect(notifier.notifyStatusChange).toHaveBeenCalledWith("tsk_seed_test");

    const events = await prisma.taskEvent.findMany({
      where: { taskId: "tsk_seed_test" },
    });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: "status_changed",
      fromValue: "backlog",
      toValue: "todo",
    });
  });

  it("FEAT-004 AC-3: editar sin cambiar el estado no notifica", async () => {
    notifier.notifyStatusChange.mockClear();

    const response = await app.inject({
      method: "PATCH",
      url: "/api/tasks/tsk_seed_test",
      headers: { cookie: adminCookie },
      payload: { title: "Tarea editada sin cambiar estado" },
    });

    expect(response.statusCode).toBe(200);
    expect(notifier.notifyStatusChange).not.toHaveBeenCalled();
  });

  it("CE-2: devuelve 404 con forma de error estable", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/api/tasks/no-existe",
      headers: { cookie: adminCookie },
    });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({
      error: { code: "NOT_FOUND", message: "Tarea no encontrada" },
    });
  });

  it("AC-9: rechaza cuerpos mayores de 32 KB", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/tasks",
      headers: { cookie: adminCookie },
      payload: { title: "x".repeat(40_000) },
    });
    expect(response.statusCode).toBe(413);
    expect(response.json().error.code).toBe("PAYLOAD_TOO_LARGE");
  });
});

describe("clients", () => {
  it("AC-6/CE-4: crea, lista, actualiza y rechaza chats duplicados", async () => {
    const created = await app.inject({
      method: "POST",
      url: "/api/clients",
      headers: { cookie: adminCookie },
      payload: { name: "Cliente Nuevo", telegramChatId: "333333333" },
    });
    expect(created.statusCode).toBe(201);
    const clientId = created.json().id;
    expect(created.json().chats).toHaveLength(1);
    expect(created.json().chats[0]).toMatchObject({ isPrimary: true });

    const duplicate = await app.inject({
      method: "POST",
      url: "/api/clients",
      headers: { cookie: adminCookie },
      payload: { name: "Duplicado", telegramChatId: "333333333" },
    });
    expect(duplicate.statusCode).toBe(409);

    const updated = await app.inject({
      method: "PATCH",
      url: `/api/clients/${clientId}`,
      headers: { cookie: adminCookie },
      payload: { notificationsEnabled: false },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().notificationsEnabled).toBe(false);

    const list = await app.inject({
      method: "GET",
      url: "/api/clients",
      headers: { cookie: adminCookie },
    });
    expect(list.statusCode).toBe(200);
    expect(list.json().items.length).toBeGreaterThanOrEqual(3);
  });

  it("soporta varios chats privados por cliente", async () => {
    const created = await app.inject({
      method: "POST",
      url: "/api/clients",
      headers: { cookie: adminCookie },
      payload: { name: "Multi Chat", telegramChatId: "555555555" },
    });
    const clientId = created.json().id;

    const added = await app.inject({
      method: "POST",
      url: `/api/clients/${clientId}/chats`,
      headers: { cookie: adminCookie },
      payload: { telegramChatId: "666666666", label: "Segunda persona" },
    });
    expect(added.statusCode).toBe(201);
    expect(added.json().chats).toHaveLength(2);

    const duplicate = await app.inject({
      method: "POST",
      url: `/api/clients/${clientId}/chats`,
      headers: { cookie: adminCookie },
      payload: { telegramChatId: "666666666" },
    });
    expect(duplicate.statusCode).toBe(409);

    const secondChat = added
      .json()
      .chats.find((chat: { telegramChatId: string }) => chat.telegramChatId === "666666666");

    const promoted = await app.inject({
      method: "PATCH",
      url: `/api/clients/${clientId}/chats/${secondChat.id}`,
      headers: { cookie: adminCookie },
      payload: { isPrimary: true, label: "Principal" },
    });
    expect(promoted.statusCode).toBe(200);
    const chats = promoted.json().chats as Array<{
      telegramChatId: string;
      isPrimary: boolean;
      label: string | null;
    }>;
    expect(
      chats.find((chat) => chat.telegramChatId === "666666666"),
    ).toMatchObject({ isPrimary: true, label: "Principal" });
    expect(
      chats.filter((chat) => chat.isPrimary),
    ).toHaveLength(1);
  });

  it("elimina y restaura un cliente conservando sus tareas", async () => {
    const tasksBefore = await prisma.task.count({
      where: { clientId: "cli_acme_test" },
    });

    const removed = await app.inject({
      method: "DELETE",
      url: "/api/clients/cli_acme_test",
      headers: { cookie: adminCookie },
    });
    expect(removed.statusCode).toBe(200);
    expect(removed.json().deletedAt).not.toBeNull();
    expect(removed.json().chats.every((chat: { active: boolean }) => !chat.active)).toBe(
      true,
    );

    expect(
      await prisma.task.count({ where: { clientId: "cli_acme_test" } }),
    ).toBe(tasksBefore);

    const restored = await app.inject({
      method: "POST",
      url: "/api/clients/cli_acme_test/restore",
      headers: { cookie: adminCookie },
    });
    expect(restored.statusCode).toBe(200);
    expect(restored.json().deletedAt).toBeNull();
    expect(restored.json().chats.every((chat: { active: boolean }) => chat.active)).toBe(
      true,
    );
  });
});
