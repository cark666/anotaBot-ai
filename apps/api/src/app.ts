import cookie from "@fastify/cookie";
import fastifyStatic from "@fastify/static";
import { Prisma, type PrismaClient } from "@prisma/client";
import Fastify from "fastify";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { ZodError } from "zod";
import { createAuthGuard } from "./auth/guard";
import type { Env } from "./config/env";
import { parseEnv } from "./config/env";
import { prisma as defaultPrisma } from "./db/prisma";
import { isDatabaseBusy } from "./lib/db-retry";
import { HttpError } from "./lib/errors";
import { ClientRepository } from "./repositories/client.repository";
import { TaskRepository } from "./repositories/task.repository";
import { UserRepository } from "./repositories/user.repository";
import { authRoutes } from "./routes/auth.routes";
import { clientRoutes } from "./routes/client.routes";
import { inboxRoutes } from "./routes/inbox.routes";
import { taskRoutes } from "./routes/task.routes";
import { telegramRoutes } from "./routes/telegram.routes";
import { AuthService } from "./services/auth.service";
import { ClientService } from "./services/client.service";
import { TaskService } from "./services/task.service";
import { LoginLimiter } from "./auth/login-limiter";
import type { TelegramService } from "./telegram/service";
import type { StatusNotifier } from "./notifications/service";
import type { InboxService } from "./inbox/service";

export interface BuildAppOptions {
  env?: Env;
  prisma?: PrismaClient;
  telegramService?: TelegramService;
  statusNotifier?: StatusNotifier;
  inboxService?: InboxService;
}

export async function buildApp(options: BuildAppOptions = {}) {
  const env = options.env ?? parseEnv();
  const prisma = options.prisma ?? defaultPrisma;

  const app = Fastify({
    logger: env.NODE_ENV !== "test",
    bodyLimit: 32 * 1024,
    trustProxy: env.NODE_ENV === "production",
  });

  await app.register(cookie);
  app.decorateRequest("user", null);

  const users = new UserRepository(prisma);
  const clients = new ClientRepository(prisma);
  const tasks = new TaskRepository(prisma);

  const authService = new AuthService(users, new LoginLimiter(), env);
  const clientService = new ClientService(clients);
  const taskService = new TaskService(tasks, clients, options.statusNotifier);
  const authGuard = createAuthGuard(env, users);

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof HttpError) {
      if (error.headers) {
        reply.headers(error.headers);
      }
      return reply.status(error.statusCode).send({
        error: {
          code: error.code,
          message: error.message,
          ...(error.details === undefined ? {} : { details: error.details }),
        },
      });
    }

    if (error instanceof ZodError) {
      return reply.status(400).send({
        error: {
          code: "VALIDATION_ERROR",
          message: "Datos inválidos",
          details: error.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
        },
      });
    }

    if (isDatabaseBusy(error)) {
      return reply.status(503).send({
        error: {
          code: "DATABASE_BUSY",
          message: "La base de datos está ocupada. Reinténtalo en unos segundos.",
        },
      });
    }

    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2025") {
        return reply.status(404).send({
          error: { code: "NOT_FOUND", message: "Recurso no encontrado" },
        });
      }
      if (error.code === "P2002" || error.code === "P2003") {
        return reply.status(409).send({
          error: {
            code: "CONFLICT",
            message: "La operación entra en conflicto con datos existentes",
          },
        });
      }
    }

    const statusCode = (error as { statusCode?: number }).statusCode;

    if (statusCode === 413) {
      return reply.status(413).send({
        error: {
          code: "PAYLOAD_TOO_LARGE",
          message: "El cuerpo de la petición es demasiado grande",
        },
      });
    }

    request.log.error(error);
    return reply.status(500).send({
      error: { code: "INTERNAL_ERROR", message: "Error interno del servidor" },
    });
  });

  app.get("/health", async () => ({ status: "ok" }));

  await app.register(authRoutes, {
    prefix: "/api/auth",
    authService,
    authGuard,
    env,
  });

  await app.register(taskRoutes, {
    prefix: "/api",
    taskService,
    authGuard,
  });

  await app.register(clientRoutes, {
    prefix: "/api",
    clientService,
    authGuard,
  });

  if (options.telegramService && env.TELEGRAM_WEBHOOK_SECRET) {
    await app.register(telegramRoutes, {
      prefix: "/api",
      telegramService: options.telegramService,
      webhookSecret: env.TELEGRAM_WEBHOOK_SECRET,
    });
  }

  if (options.inboxService) {
    await app.register(inboxRoutes, {
      prefix: "/api",
      inboxService: options.inboxService,
      authGuard,
    });
  }

  const webDistPath = env.WEB_DIST_PATH ? resolve(env.WEB_DIST_PATH) : null;
  const serveWeb = webDistPath !== null && existsSync(webDistPath);

  if (webDistPath && serveWeb) {
    await app.register(fastifyStatic, { root: webDistPath, prefix: "/" });
  }

  app.setNotFoundHandler((request, reply) => {
    if (serveWeb && request.method === "GET" && !request.url.startsWith("/api")) {
      return reply.sendFile("index.html");
    }

    return reply.status(404).send({
      error: { code: "NOT_FOUND", message: "Ruta no encontrada" },
    });
  });

  return app;
}
