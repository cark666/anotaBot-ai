import type { AiSummary } from "@anotabot/shared";
import {
  aiSummarySchema,
  type InboxConfirmInput,
} from "@anotabot/shared";
import type { Prisma, PrismaClient, TaskDraft } from "@prisma/client";
import { randomUUID } from "node:crypto";
import type { Env } from "../config/env";
import type { SummarizerProviderInfo } from "../ai/summarizer";
import { conflict, notFound } from "../lib/errors";
import type { TelegramMessenger } from "../telegram/api";
import type { BotLogger } from "../telegram/service";
import type { TelegramCallbackQuery } from "../telegram/types";

const PRIORITY_LABELS = {
  low: "Baja",
  medium: "Media",
  high: "Alta",
  urgent: "Urgente",
} as const;

export interface ContactIntake {
  telegramChatId: string;
  authorTelegramId?: string;
  authorName?: string;
  authorUsername?: string;
  message: string;
}

export interface ApproveContactInput {
  clientId?: string;
  newClientName?: string;
}

export type ContactRegistration = "company_requested" | "pending";

export interface InboxServiceOptions {
  prisma: PrismaClient;
  env: Env;
  messenger: TelegramMessenger;
  logger?: BotLogger;
}

const defaultLogger: BotLogger = {
  info: (message) => console.info(message),
  error: (message, error) => console.error(message, error),
};

export class InboxService {
  private readonly logger: BotLogger;

  constructor(private readonly options: InboxServiceOptions) {
    this.logger = options.logger ?? defaultLogger;
  }

  async listDrafts() {
    const drafts = await this.options.prisma.taskDraft.findMany({
      where: {
        status: { in: ["pending", "needs_info"] },
        client: { isDemo: false },
      },
      orderBy: { createdAt: "desc" },
      include: {
        client: { select: { id: true, name: true, company: true } },
        conversation: {
          include: {
            messages: { orderBy: { createdAt: "asc" } },
          },
        },
      },
    });

    return drafts.map((draft) => ({
      ...draft,
      payload: this.parsePayload(draft.payload),
    }));
  }

  async notifyDrafts(
    drafts: TaskDraft[],
    context?: { ai?: SummarizerProviderInfo },
  ): Promise<void> {
    for (const draft of drafts) {
      await this.notifyDraft(draft.id, context);
    }
  }

  async notifyDraft(
    draftId: string,
    context?: { ai?: SummarizerProviderInfo },
  ): Promise<void> {
    const draft = await this.options.prisma.taskDraft.findUnique({
      where: { id: draftId },
      include: {
        client: true,
        conversation: { select: { chatId: true } },
      },
    });

    if (!draft) {
      return;
    }

    const summary = this.parsePayload(draft.payload);
    if (!summary) {
      return;
    }

    const chat = draft.conversation.chatId
      ? await this.options.prisma.telegramChat.findUnique({
          where: { id: draft.conversation.chatId },
        })
      : null;

    const heading = draft.client.isDemo
      ? `🧪 DEMO · Nueva petición de ${draft.client.name}`
      : `📥 Nueva petición de ${draft.client.name}${chat?.label ? ` (${chat.label})` : ""}`;
    const lines = [
      heading,
      "",
      summary.title,
      summary.summary,
      "",
      `Prioridad: ${PRIORITY_LABELS[summary.priority]} · Categoría: ${summary.category}`,
      "",
      "Criterios:",
      ...summary.criteria.map((criterion, index) => `${index + 1}. ${criterion}`),
    ];

    if (summary.missingInfo.length > 0) {
      lines.push(
        "",
        "Faltan datos:",
        ...summary.missingInfo.map((question) => `• ${question}`),
      );
    }

    if (context?.ai) {
      lines.push("", `🤖 ${context.ai.name} · ${context.ai.model}`);
    }

    await this.sendAdmin(lines.join("\n"), {
      reply_markup: {
        inline_keyboard: [
          [
            { text: "✅ Crear tarea", callback_data: `a:${draft.id}:c` },
            { text: "🗑 Descartar", callback_data: `a:${draft.id}:x` },
          ],
        ],
      },
    });
  }

  async confirm(
    draftId: string,
    actor: { id?: string; type: "user" | "bot" },
    overrides: InboxConfirmInput = {},
  ): Promise<string | null> {
    const draft = await this.options.prisma.taskDraft.findUnique({
      where: { id: draftId },
      include: { conversation: { select: { chatId: true } } },
    });

    if (!draft) {
      throw notFound("Resumen no encontrado");
    }
    if (draft.status === "confirmed" || draft.status === "discarded") {
      throw conflict("Este resumen ya está resuelto");
    }

    const summary = this.parsePayload(draft.payload);
    if (!summary) {
      throw conflict("El resumen no es válido");
    }

    const finalSummary: AiSummary = {
      ...summary,
      ...overrides,
      missingInfo: summary.missingInfo,
    };

    const task = await this.options.prisma.$transaction(async (tx) => {
      const created = await tx.task.create({
        data: {
          id: randomUUID(),
          clientId: draft.clientId,
          title: finalSummary.title,
          summary: finalSummary.summary,
          criteria: JSON.stringify(finalSummary.criteria),
          status: "backlog",
          priority: finalSummary.priority,
          category: finalSummary.category,
          source: "telegram",
        },
      });

      await tx.taskEvent.create({
        data: {
          id: randomUUID(),
          taskId: created.id,
          type: "created",
          actorType: actor.type,
          actorId: actor.id ?? null,
          toValue: "backlog",
        },
      });

      await tx.taskDraft.update({
        where: { id: draft.id },
        data: { status: "confirmed", taskId: created.id },
      });

      await this.closeConversationIfResolved(tx, draft.conversationId, "closed");

      return created;
    });

    const chatId = draft.conversation.chatId;
    const chat = chatId
      ? await this.options.prisma.telegramChat.findUnique({
          where: { id: chatId },
        })
      : null;

    if (chat) {
      try {
        await this.options.messenger.sendMessage(
          chat.telegramChatId,
          [
            `📋 Tarea: "${finalSummary.title}"`,
            "",
            finalSummary.summary,
            "",
            `Prioridad: ${PRIORITY_LABELS[finalSummary.priority]} · Pendiente de tu aceptación`,
            "",
            "Criterios:",
            ...finalSummary.criteria.map(
              (criterion, index) => `${index + 1}. ${criterion}`,
            ),
          ].join("\n"),
          {
            reply_markup: {
              inline_keyboard: [
                [
                  {
                    text: "✅ Aceptar",
                    callback_data: `t:${task.id}:a`,
                  },
                  {
                    text: "❌ Rechazar",
                    callback_data: `t:${task.id}:r`,
                  },
                ],
              ],
            },
          },
        );
      } catch (error) {
        this.logger.error("No se pudo avisar al cliente de la tarea creada", error);
      }
    }

    return task.id;
  }

  async discard(draftId: string): Promise<void> {
    const draft = await this.options.prisma.taskDraft.findUnique({
      where: { id: draftId },
    });

    if (!draft) {
      throw notFound("Resumen no encontrado");
    }
    if (draft.status === "confirmed" || draft.status === "discarded") {
      throw conflict("Este resumen ya está resuelto");
    }

    await this.options.prisma.$transaction(async (tx) => {
      await tx.taskDraft.update({
        where: { id: draft.id },
        data: { status: "discarded" },
      });
      await this.closeConversationIfResolved(tx, draft.conversationId, "discarded");
    });
  }

  async ask(draftId: string, question: string): Promise<void> {
    const draft = await this.options.prisma.taskDraft.findUnique({
      where: { id: draftId },
      include: {
        client: true,
        conversation: { include: { messages: true } },
      },
    });

    if (!draft) {
      throw notFound("Resumen no encontrado");
    }

    const chatId = draft.conversation.chatId;
    const chat = chatId
      ? await this.options.prisma.telegramChat.findUnique({ where: { id: chatId } })
      : null;

    if (!chat || !chat.active) {
      throw conflict("El cliente no tiene un chat activo");
    }

    const summary = this.parsePayload(draft.payload);

    try {
      await this.options.messenger.sendMessage(
        chat.telegramChatId,
        `Pregunta del equipo sobre "${summary?.title ?? "tu petición"}":\n\n${question}`,
      );
    } catch (error) {
      this.logger.error("No se pudo enviar la pregunta al cliente", error);
      throw conflict("No se pudo enviar la pregunta al cliente");
    }

    await this.options.prisma.$transaction([
      this.options.prisma.message.create({
        data: {
          id: randomUUID(),
          conversationId: draft.conversationId,
          chatId: chat.id,
          direction: "outbound",
          authorName: "Equipo",
          content: question,
        },
      }),
      this.options.prisma.taskDraft.update({
        where: { id: draft.id },
        data: { status: "needs_info" },
      }),
      this.options.prisma.conversation.update({
        where: { id: draft.conversationId },
        data: { status: "awaiting_client_answer", lastMessageAt: new Date() },
      }),
    ]);

    await this.sendAdmin(
      `Pregunta enviada a ${draft.client.name}. Cuando responda, te llegará un resumen actualizado.`,
    );
  }

  async listContactRequests() {
    return this.options.prisma.contactRequest.findMany({
      where: { status: { in: ["pending", "awaiting_company"] } },
      orderBy: { createdAt: "desc" },
    });
  }

  async registerContact(input: ContactIntake): Promise<ContactRegistration> {
    const existing = await this.options.prisma.contactRequest.findUnique({
      where: { telegramChatId: input.telegramChatId },
    });
    const text = input.message.trim();

    if (existing?.status === "awaiting_company") {
      if (!text || text.startsWith("/")) {
        return "company_requested";
      }

      const request = await this.options.prisma.contactRequest.update({
        where: { id: existing.id },
        data: {
          company: text.slice(0, 120),
          authorTelegramId: input.authorTelegramId ?? existing.authorTelegramId,
          authorName: input.authorName ?? existing.authorName,
          authorUsername: input.authorUsername ?? existing.authorUsername,
          status: "pending",
          updatedAt: new Date(),
        },
      });

      await this.notifyContactRequest(request);
      return "pending";
    }

    if (existing?.status === "pending") {
      await this.options.prisma.contactRequest.update({
        where: { id: existing.id },
        data: {
          message: text,
          authorTelegramId: input.authorTelegramId ?? existing.authorTelegramId,
          authorName: input.authorName ?? existing.authorName,
          authorUsername: input.authorUsername ?? existing.authorUsername,
        },
      });
      return "pending";
    }

    const request = await this.options.prisma.contactRequest.upsert({
      where: { telegramChatId: input.telegramChatId },
      update: {
        authorTelegramId: input.authorTelegramId ?? null,
        authorName: input.authorName ?? null,
        authorUsername: input.authorUsername ?? null,
        company: null,
        message: text || "Solicitud de contacto",
        status: "awaiting_company",
        resolvedAt: null,
      },
      create: {
        id: randomUUID(),
        telegramChatId: input.telegramChatId,
        authorTelegramId: input.authorTelegramId ?? null,
        authorName: input.authorName ?? null,
        authorUsername: input.authorUsername ?? null,
        message: text || "Solicitud de contacto",
        status: "awaiting_company",
      },
    });

    await this.notifyContactRequest(request);
    return "company_requested";
  }

  private async notifyContactRequest(request: {
    authorName: string | null;
    authorUsername: string | null;
    telegramChatId: string;
    company: string | null;
    message: string;
  }): Promise<void> {
    const lines = [
      "🔐 Nueva solicitud de acceso",
      "",
      `Nombre: ${request.authorName ?? "Sin nombre"}`,
      `Usuario: ${request.authorUsername ? `@${request.authorUsername}` : "—"}`,
      `Empresa: ${request.company ?? "pendiente"}`,
      `Chat ID: ${request.telegramChatId}`,
      "",
      `Mensaje: ${request.message}`,
    ];

    await this.sendAdmin(lines.join("\n"));
  }

  async approveContact(
    requestId: string,
    input: ApproveContactInput,
  ): Promise<void> {
    const request = await this.options.prisma.contactRequest.findUnique({
      where: { id: requestId },
    });

    if (!request || (request.status !== "pending" && request.status !== "awaiting_company")) {
      throw notFound("Solicitud no encontrada o ya resuelta");
    }

    const newClientName =
      input.newClientName ??
      (input.clientId ? undefined : request.company ?? undefined);

    if (!input.clientId && !newClientName) {
      throw conflict("Indica un cliente existente o el nombre de la empresa");
    }

    const clientId = input.clientId ?? randomUUID();

    if (!input.clientId) {
      await this.options.prisma.client.create({
        data: {
          id: clientId,
          name: newClientName!,
        },
      });
    } else {
      const client = await this.options.prisma.client.findUnique({
        where: { id: clientId },
      });
      if (!client || client.deletedAt) {
        throw notFound("Cliente no encontrado");
      }
    }

    const existingChat = await this.options.prisma.telegramChat.findUnique({
      where: { telegramChatId: request.telegramChatId },
    });
    if (existingChat?.active) {
      throw conflict("Ese chat ya está autorizado");
    }

    const chatId = existingChat?.id ?? randomUUID();
    const activeChats = await this.options.prisma.telegramChat.count({
      where: { clientId, active: true, id: { not: chatId } },
    });
    const makePrimary =
      activeChats === 0 ||
      (existingChat?.clientId === clientId && existingChat.isPrimary);
    const conversationId = randomUUID();

    await this.options.prisma.$transaction(async (tx) => {
      if (makePrimary) {
        await tx.telegramChat.updateMany({
          where: { clientId },
          data: { isPrimary: false },
        });
      }

      if (existingChat) {
        await tx.telegramChat.update({
          where: { id: chatId },
          data: {
            clientId,
            label: request.authorName,
            active: true,
            isPrimary: makePrimary,
          },
        });
      } else {
        await tx.telegramChat.create({
          data: {
            id: chatId,
            clientId,
            telegramChatId: request.telegramChatId,
            label: request.authorName,
            isPrimary: makePrimary,
          },
        });
      }

      await tx.conversation.create({
        data: {
          id: conversationId,
          clientId,
          chatId,
          status: "open",
        },
      });

      await tx.message.create({
        data: {
          id: randomUUID(),
          conversationId,
          chatId,
          authorTelegramId: request.authorTelegramId,
          authorName: request.authorName,
          authorUsername: request.authorUsername,
          direction: "inbound",
          content: request.message,
        },
      });

      await tx.contactRequest.update({
        where: { id: request.id },
        data: {
          status: "approved",
          clientId,
          chatId,
          resolvedAt: new Date(),
        },
      });
    });

    try {
      await this.options.messenger.sendMessage(
        request.telegramChatId,
        "✅ Acceso autorizado. Ya puedes escribirnos cuando quieras.",
      );
    } catch (error) {
      this.logger.error("No se pudo avisar al contacto autorizado", error);
    }
  }

  async rejectContact(requestId: string): Promise<void> {
    const request = await this.options.prisma.contactRequest.findUnique({
      where: { id: requestId },
    });

    if (!request || (request.status !== "pending" && request.status !== "awaiting_company")) {
      throw notFound("Solicitud no encontrada o ya resuelta");
    }

    await this.options.prisma.contactRequest.update({
      where: { id: request.id },
      data: { status: "rejected", resolvedAt: new Date() },
    });

    try {
      await this.options.messenger.sendMessage(
        request.telegramChatId,
        "No hemos podido autorizar este chat. Contacta con el equipo por otra vía.",
      );
    } catch (error) {
      this.logger.error("No se pudo avisar al contacto rechazado", error);
    }
  }

  async handleAdminCallback(query: TelegramCallbackQuery): Promise<boolean> {
    const adminChatId = this.options.env.ADMIN_TELEGRAM_CHAT_ID;
    const chatId = query.message ? String(query.message.chat.id) : null;

    if (!adminChatId || chatId !== adminChatId) {
      return false;
    }

    const [prefix, draftId, action] = (query.data ?? "").split(":");
    if (prefix !== "a" || !draftId || (action !== "c" && action !== "x")) {
      await this.answerCallback(query.id, "Acción no válida");
      return true;
    }

    try {
      if (action === "c") {
        await this.confirm(draftId, { type: "bot" });
        await this.answerCallback(query.id, "Tarea creada");
      } else {
        await this.discard(draftId);
        await this.answerCallback(query.id, "Resumen descartado");
      }
    } catch (error) {
      await this.answerCallback(
        query.id,
        error instanceof Error ? error.message : "No se pudo completar la acción",
      );
    }

    return true;
  }

  async handleClientCallback(query: TelegramCallbackQuery): Promise<boolean> {
    const chatId = query.message ? String(query.message.chat.id) : null;
    const [prefix, taskId, action] = (query.data ?? "").split(":");

    if (
      prefix !== "t" ||
      !taskId ||
      !chatId ||
      !action ||
      !["a", "r", "d"].includes(action)
    ) {
      return false;
    }

    const task = await this.options.prisma.task.findUnique({
      where: { id: taskId },
      include: { client: true },
    });

    if (!task) {
      await this.answerCallback(query.id, "La tarea ya no existe");
      return true;
    }

    const chat = await this.options.prisma.telegramChat.findFirst({
      where: {
        telegramChatId: chatId,
        clientId: task.clientId,
        active: true,
      },
    });

    if (!chat) {
      return false;
    }

    if (action === "a") {
      if (task.status === "cancelled") {
        await this.answerCallback(query.id, "La tarea está cancelada");
        return true;
      }
      if (task.status !== "backlog") {
        await this.answerCallback(query.id, "La tarea ya está aceptada");
        return true;
      }

      await this.recordStatusChange(task, "todo");
      await this.answerCallback(query.id, "Tarea aceptada");
      await this.options.messenger.sendMessage(
        chat.telegramChatId,
        `✅ Has aceptado la tarea "${task.title}".`,
      );
      await this.sendAdmin(
        `El cliente ${task.client.name} aceptó la tarea "${task.title}".`,
      );
      return true;
    }

    if (action === "r") {
      if (task.status === "cancelled") {
        await this.answerCallback(query.id, "La tarea ya está rechazada");
        return true;
      }
      if (task.status !== "backlog") {
        await this.answerCallback(query.id, "La tarea ya está en curso");
        return true;
      }

      await this.recordStatusChange(task, "cancelled");
      await this.answerCallback(query.id, "Tarea rechazada");
      await this.options.messenger.sendMessage(
        chat.telegramChatId,
        `❌ Has rechazado la tarea "${task.title}".`,
      );
      await this.sendAdmin(
        `El cliente ${task.client.name} rechazó la tarea "${task.title}".`,
      );
      return true;
    }

    if (task.status === "done") {
      await this.answerCallback(query.id, "Ya está completada");
      return true;
    }

    if (task.status === "cancelled") {
      await this.answerCallback(query.id, "La tarea está cancelada");
      return true;
    }

    if (task.status !== "client_review") {
      await this.answerCallback(query.id, "La tarea aún no está en revisión");
      return true;
    }

    await this.recordStatusChange(task, "done");
    await this.answerCallback(query.id, "Tarea completada");
    await this.options.messenger.sendMessage(
      chat.telegramChatId,
      `✅ Has marcado la tarea "${task.title}" como completada.`,
    );
    await this.sendAdmin(
      `El cliente ${task.client.name} completó la tarea "${task.title}".`,
    );

    return true;
  }

  private async recordStatusChange(
    task: { id: string; status: string },
    status: "todo" | "cancelled" | "done",
  ): Promise<void> {
    await this.options.prisma.$transaction([
      this.options.prisma.task.update({
        where: { id: task.id },
        data: {
          status,
          closedAt: status === "cancelled" || status === "done" ? new Date() : null,
        },
      }),
      this.options.prisma.taskEvent.create({
        data: {
          id: randomUUID(),
          taskId: task.id,
          type: "status_changed",
          fromValue: task.status,
          toValue: status,
          actorType: "bot",
          metadata: JSON.stringify({ source: "client" }),
        },
      }),
    ]);
  }

  private async closeConversationIfResolved(
    tx: Prisma.TransactionClient,
    conversationId: string,
    finalStatus: "closed" | "discarded",
  ): Promise<void> {
    const openDrafts = await tx.taskDraft.count({
      where: {
        conversationId,
        status: { in: ["pending", "needs_info"] },
      },
    });

    if (openDrafts === 0) {
      await tx.conversation.update({
        where: { id: conversationId },
        data: { status: finalStatus, closedAt: new Date() },
      });
    }
  }

  private async sendAdmin(
    text: string,
    options?: Parameters<TelegramMessenger["sendMessage"]>[2],
  ): Promise<void> {
    const adminChatId = this.options.env.ADMIN_TELEGRAM_CHAT_ID;
    if (!adminChatId) {
      this.logger.info("ADMIN_TELEGRAM_CHAT_ID no configurado; resumen solo en panel");
      return;
    }

    try {
      await this.options.messenger.sendMessage(adminChatId, text, options);
    } catch (error) {
      this.logger.error("No se pudo notificar al administrador", error);
    }
  }

  private async answerCallback(
    callbackId: string,
    text?: string,
  ): Promise<void> {
    try {
      await this.options.messenger.answerCallbackQuery(callbackId, text);
    } catch (error) {
      this.logger.error("No se pudo responder al callback", error);
    }
  }

  private parsePayload(payload: string): AiSummary | null {
    try {
      const parsed = aiSummarySchema.safeParse(JSON.parse(payload));
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }
}
