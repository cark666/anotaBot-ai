import type { AiSummary } from "@anotabot/shared";
import type {
  Client,
  Conversation,
  PrismaClient,
  TaskDraft,
  TelegramChat,
} from "@prisma/client";
import { randomUUID } from "node:crypto";
import type { Env } from "../config/env";
import type {
  RequestSummarizer,
  SummarizerProviderInfo,
} from "../ai/summarizer";
import { AdminModeStore } from "./admin-mode";
import { TelegramApiError, type TelegramMessenger } from "./api";
import type {
  TelegramCallbackQuery,
  TelegramMessage,
  TelegramUpdate,
  TelegramUser,
} from "./types";

const MAX_MESSAGE_CHARS = 4_000;
const MAX_AI_INPUT_CHARS = 12_000;
const ACTIVE_STATUSES = [
  "open",
  "awaiting_info",
  "awaiting_correction",
  "awaiting_review",
  "awaiting_client_answer",
] as const;

export interface BotLogger {
  info(message: string): void;
  error(message: string, error?: unknown): void;
}

export interface TelegramInbox {
  registerContact(input: {
    telegramChatId: string;
    authorTelegramId?: string;
    authorName?: string;
    authorUsername?: string;
    message: string;
  }): Promise<"company_requested" | "pending">;
  notifyDrafts(
    drafts: TaskDraft[],
    context?: { ai?: SummarizerProviderInfo },
  ): Promise<void>;
  handleAdminCallback(query: TelegramCallbackQuery): Promise<boolean>;
  handleClientCallback(query: TelegramCallbackQuery): Promise<boolean>;
}

const defaultLogger: BotLogger = {
  info: (message) => console.info(message),
  error: (message, error) => console.error(message, error),
};

export interface TelegramServiceOptions {
  prisma: PrismaClient;
  env: Env;
  messenger: TelegramMessenger;
  summarizer: RequestSummarizer;
  inbox: TelegramInbox;
  logger?: BotLogger;
  autoFlush?: boolean;
  groupingWindowMs?: number;
  clock?: () => Date;
  adminModes?: AdminModeStore;
}

type ChatWithClient = TelegramChat & { client: Client };

export class TelegramService {
  private readonly logger: BotLogger;
  private readonly autoFlush: boolean;
  private readonly groupingWindowMs: number;
  private readonly clock: () => Date;
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private readonly processing = new Set<string>();
  private readonly adminModes: AdminModeStore;
  private sweeper?: NodeJS.Timeout;

  constructor(private readonly options: TelegramServiceOptions) {
    this.logger = options.logger ?? defaultLogger;
    this.autoFlush = options.autoFlush ?? true;
    this.groupingWindowMs = options.groupingWindowMs ?? 90_000;
    this.clock = options.clock ?? (() => new Date());
    this.adminModes =
      options.adminModes ??
      new AdminModeStore(options.env.ADMIN_TELEGRAM_CHAT_ID);

    if (this.autoFlush) {
      this.sweeper = setInterval(() => {
        void this.sweepInactive().catch((error: unknown) => {
          this.logger.error("Error en el barrido de conversaciones", error);
        });
      }, 60_000);
      this.sweeper.unref();
    }
  }

  async handleUpdate(update: TelegramUpdate): Promise<void> {
    const updateId = String(update.update_id);
    const alreadyProcessed = await this.options.prisma.processedUpdate.findUnique({
      where: { updateId },
    });

    if (alreadyProcessed) {
      return;
    }

    if (update.message) {
      await this.handleMessage(update.message);
    } else if (update.callback_query) {
      await this.handleCallback(update.callback_query);
    }

    try {
      await this.options.prisma.processedUpdate.create({ data: { updateId } });
    } catch (error) {
      if (!isUniqueConstraint(error)) {
        throw error;
      }
    }
  }

  async sweepInactive(now = this.clock()): Promise<void> {
    const cutoff = new Date(now.getTime() - this.groupingWindowMs);
    const conversations = await this.options.prisma.conversation.findMany({
      where: {
        status: "open",
        lastMessageAt: { lt: cutoff },
      },
      orderBy: { lastMessageAt: "asc" },
      take: 20,
    });

    for (const conversation of conversations) {
      if (!conversation.chatId) {
        continue;
      }

      const chat = await this.options.prisma.telegramChat.findUnique({
        where: { id: conversation.chatId },
        include: { client: true },
      });

      if (chat?.active && chat.client.active) {
        await this.processConversation(chat, conversation.id);
      }
    }
  }

  stop(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();

    if (this.sweeper) {
      clearInterval(this.sweeper);
      this.sweeper = undefined;
    }
  }

  private async handleMessage(message: TelegramMessage): Promise<void> {
    const chatId = String(message.chat.id);

    if (this.isAdminChat(chatId)) {
      await this.handleAdminMessage(chatId, message);
      return;
    }

    const chat = await this.options.prisma.telegramChat.findUnique({
      where: { telegramChatId: chatId },
      include: { client: true },
    });

    if (!chat || !chat.active || !chat.client.active || chat.client.deletedAt) {
      await this.requestAccess(chatId, message);
      return;
    }

    await this.handleClientMessage(chat, message);
  }

  private async requestAccess(
    chatId: string,
    message: TelegramMessage,
  ): Promise<void> {
    const text = message.text?.trim();

    const registration = await this.options.inbox.registerContact({
      telegramChatId: chatId,
      authorTelegramId: message.from ? String(message.from.id) : undefined,
      authorName: resolveAuthorName(message.from) ?? undefined,
      authorUsername: message.from?.username,
      message: text && text !== "/start" ? text : "Solicitud de contacto",
    });

    await this.send(
      chatId,
      registration === "company_requested"
        ? "Gracias. ¿De qué empresa eres? Así podré vincular tu solicitud."
        : "Gracias. Tu solicitud está pendiente de revisión por el equipo. Te avisaré por aquí cuando esté autorizada.",
    );
  }

  private async handleClientMessage(
    chat: ChatWithClient,
    message: TelegramMessage,
  ): Promise<void> {
    const chatId = chat.telegramChatId;
    const rawText = message.text?.trim();

    if (!rawText) {
      await this.send(chatId, "Por ahora solo puedo procesar mensajes de texto.");
      return;
    }

    if (rawText === "/start") {
      const greeting = chat.label ? `Hola, ${chat.label}.` : "Hola.";
      await this.send(
        chatId,
        `${greeting} Cuéntame qué necesitas y, cuando termines, envía /listo para preparar el resumen.`,
      );
      return;
    }

    if (rawText === "/listo") {
      await this.handleListo(chat);
      return;
    }

    if (rawText.startsWith("/")) {
      await this.send(chatId, "Comando no reconocido. Usa /listo para cerrar la petición.");
      return;
    }

    const text =
      rawText.length > MAX_MESSAGE_CHARS
        ? rawText.slice(0, MAX_MESSAGE_CHARS)
        : rawText;
    const conversation = await this.findOrCreateConversation(
      chat.clientId,
      chat.id,
    );
    const duplicate = await this.persistInbound(
      chat,
      conversation.id,
      message,
      text,
    );

    if (duplicate) {
      return;
    }

    if (rawText.length > MAX_MESSAGE_CHARS) {
      await this.send(
        chatId,
        "Tu mensaje era muy largo y he guardado el inicio. Si falta algo, resúmelo en otro mensaje.",
      );
    }

    await this.send(chatId, "Anotado. Envía /listo cuando hayas terminado.");

    if (
      conversation.status === "awaiting_info" ||
      conversation.status === "awaiting_correction"
    ) {
      await this.processConversation(chat, conversation.id);
      return;
    }

    this.scheduleFlush(chat, conversation.id);
  }

  private isAdminChat(chatId: string): boolean {
    return this.options.env.ADMIN_TELEGRAM_CHAT_ID === chatId;
  }

  private async handleAdminMessage(
    chatId: string,
    message: TelegramMessage,
  ): Promise<void> {
    const rawText = message.text?.trim();

    if (!rawText) {
      await this.send(chatId, "Solo puedo procesar mensajes de texto.");
      return;
    }

    const { command } = parseCommand(rawText);
    const demoCommands = ["/listo", "/start"];

    if (
      this.adminModes.get() === "demo" &&
      demoCommands.includes(command)
    ) {
      const demoChat = await this.ensureDemoChat(chatId);
      if (demoChat) {
        await this.handleClientMessage(demoChat, message);
        return;
      }
    }

    if (rawText.startsWith("/")) {
      await this.handleAdminCommand(chatId, command, rawText);
      return;
    }

    if (this.adminModes.get() !== "demo") {
      await this.send(chatId, this.adminHelpText());
      return;
    }

    const demoChat = await this.ensureDemoChat(chatId);

    if (!demoChat) {
      await this.send(
        chatId,
        "Este chat está vinculado a un cliente real; no puedo usarlo como demo.",
      );
      return;
    }

    await this.handleClientMessage(demoChat, message);
  }

  private async handleAdminCommand(
    chatId: string,
    command: string,
    rawText: string,
  ): Promise<void> {
    const { args } = parseCommand(rawText);

    if (command === "/modo" || command === "/demo" || command === "/main") {
      const target =
        command === "/demo"
          ? "demo"
          : command === "/main"
            ? "main"
            : args[0]?.toLowerCase();

      if (target === "demo") {
        await this.enterDemoMode(chatId);
        return;
      }

      if (target === "main") {
        await this.enterMainMode(chatId);
        return;
      }

      await this.send(chatId, "Uso: /modo demo o /modo main.");
      return;
    }

    if (command === "/ia") {
      await this.sendAiStatus(chatId);
      return;
    }

    await this.send(chatId, this.adminHelpText());
  }

  private async enterDemoMode(chatId: string): Promise<void> {
    const demoChat = await this.ensureDemoChat(chatId);

    if (!demoChat) {
      await this.send(
        chatId,
        "Este chat está vinculado a un cliente real; no puedo usarlo como demo.",
      );
      return;
    }

    await this.resetDemoConversations(demoChat);
    this.adminModes.set("demo");

    await this.send(
      chatId,
      [
        "🧪 Modo demo activado.",
        "Escribe como si fueras un cliente de prueba.",
        "Usa /listo para generar el resumen y /modo main para volver.",
      ].join("\n"),
    );
  }

  private async enterMainMode(chatId: string): Promise<void> {
    this.adminModes.set("main");
    await this.send(
      chatId,
      "✅ Modo main activado. Recibirás aquí las notificaciones reales y lo que se envíe a los clientes.",
    );
  }

  private adminHelpText(): string {
    return [
      "Comandos disponibles:",
      "/modo demo · simula a un cliente de prueba",
      "/modo main · vuelve a las notificaciones reales",
      "/ia · muestra la IA configurada y la última usada",
    ].join("\n");
  }

  private async sendAiStatus(chatId: string): Promise<void> {
    const status = this.options.summarizer.status?.();

    if (!status || status.providers.length === 0) {
      await this.send(
        chatId,
        "No puedo consultar la información de IA en este momento.",
      );
      return;
    }

    const chain = status.providers
      .map((provider) => `${provider.name} · ${provider.model}`)
      .join(" → ");
    const lastUsed = status.lastUsed
      ? `${status.lastUsed.name} · ${status.lastUsed.model} (${formatRelativeTime(status.lastUsed.at, this.clock())})`
      : "Todavía no se ha ejecutado ningún resumen";

    await this.send(
      chatId,
      [
        "🤖 IA configurada",
        `Cadena: ${chain}`,
        `Último uso: ${lastUsed}`,
      ].join("\n"),
    );
  }

  private async ensureDemoChat(chatId: string): Promise<ChatWithClient | null> {
    const existing = await this.options.prisma.telegramChat.findUnique({
      where: { telegramChatId: chatId },
      include: { client: true },
    });

    if (existing) {
      return existing.client.isDemo ? existing : null;
    }

    let client = await this.options.prisma.client.findFirst({
      where: { isDemo: true },
      orderBy: { createdAt: "asc" },
    });

    if (!client) {
      client = await this.options.prisma.client.create({
        data: {
          id: randomUUID(),
          name: "Cliente demo",
          company: "Demo interno",
          isDemo: true,
        },
      });
    }

    try {
      return await this.options.prisma.telegramChat.create({
        data: {
          id: randomUUID(),
          clientId: client.id,
          telegramChatId: chatId,
          label: "Modo demo",
          isPrimary: true,
        },
        include: { client: true },
      });
    } catch (error) {
      if (!isUniqueConstraint(error)) {
        throw error;
      }

      return this.options.prisma.telegramChat.findUnique({
        where: { telegramChatId: chatId },
        include: { client: true },
      });
    }
  }

  private async resetDemoConversations(chat: ChatWithClient): Promise<void> {
    const conversations = await this.options.prisma.conversation.findMany({
      where: {
        clientId: chat.clientId,
        chatId: chat.id,
        status: { in: [...ACTIVE_STATUSES] },
      },
      select: { id: true },
    });

    if (conversations.length === 0) {
      return;
    }

    const ids = conversations.map((conversation) => conversation.id);

    await this.options.prisma.$transaction([
      this.options.prisma.taskDraft.updateMany({
        where: {
          conversationId: { in: ids },
          status: { in: ["pending", "needs_info"] },
        },
        data: { status: "discarded" },
      }),
      this.options.prisma.conversation.updateMany({
        where: { id: { in: ids } },
        data: { status: "closed", closedAt: this.clock() },
      }),
    ]);
  }

  private async handleListo(chat: ChatWithClient): Promise<void> {
    const chatId = chat.telegramChatId;
    const conversation = await this.findActiveConversation(chat.clientId, chat.id);

    if (!conversation) {
      await this.send(chatId, "No hay nada que procesar todavía.");
      return;
    }

    const messageCount = await this.options.prisma.message.count({
      where: { conversationId: conversation.id, direction: "inbound" },
    });

    if (messageCount === 0) {
      await this.send(chatId, "No hay nada que procesar todavía.");
      return;
    }

    if (conversation.status === "awaiting_review") {
      const pendingDrafts = await this.options.prisma.taskDraft.count({
        where: {
          conversationId: conversation.id,
          status: { in: ["pending", "needs_info"] },
        },
      });

      if (pendingDrafts > 0) {
        return;
      }
    }

    await this.processConversation(chat, conversation.id);
  }

  private async processConversation(
    chat: ChatWithClient,
    conversationId: string,
  ): Promise<void> {
    if (this.processing.has(conversationId)) {
      return;
    }

    this.processing.add(conversationId);
    this.clearTimer(chat.id);

    try {
      const messages = await this.options.prisma.message.findMany({
        where: { conversationId, direction: "inbound" },
        orderBy: { createdAt: "asc" },
      });

      if (messages.length === 0) {
        await this.send(chat.telegramChatId, "No hay nada que procesar todavía.");
        return;
      }

      const conversationText = messages
        .map((message) =>
          message.authorName
            ? `${message.authorName}: ${message.content}`
            : message.content,
        )
        .join("\n\n")
        .slice(-MAX_AI_INPUT_CHARS);

      let summaries: AiSummary[];
      try {
        summaries = await this.options.summarizer.summarize(conversationText);
      } catch (error) {
        this.logger.error("No se pudo resumir la conversación", error);

        const drafts = await this.createDrafts(chat.clientId, conversationId, [
          this.buildManualSummary(messages),
        ]);

        await this.options.prisma.conversation.update({
          where: { id: conversationId },
          data: { status: "awaiting_review" },
        });

        await this.notifyAdmin(
          `La IA no está disponible. La conversación de ${chat.client.name} queda en la bandeja para revisión manual.`,
          chat.telegramChatId,
        );
        await this.options.inbox.notifyDrafts(drafts);
        await this.send(
          chat.telegramChatId,
          "He recibido tu petición. La revisaremos en las próximas horas y te enviaremos la tarea para que la aceptes o rechaces.",
        );
        return;
      }

      const drafts = await this.createDrafts(
        chat.clientId,
        conversationId,
        summaries,
      );

      await this.options.prisma.conversation.update({
        where: { id: conversationId },
        data: { status: "awaiting_review" },
      });

      await this.options.inbox.notifyDrafts(drafts, this.aiContext());

      await this.send(
        chat.telegramChatId,
        "He pasado tu petición al equipo. Si necesitan más información, te escribirán por aquí.",
      );
    } finally {
      this.processing.delete(conversationId);
    }
  }

  private aiContext(): { ai?: SummarizerProviderInfo } | undefined {
    const lastUsed = this.options.summarizer.status?.().lastUsed;

    if (!lastUsed) {
      return undefined;
    }

    return { ai: { name: lastUsed.name, model: lastUsed.model } };
  }

  private buildManualSummary(
    messages: Array<{ content: string; authorName: string | null }>,
  ): AiSummary {
    const conversation = messages
      .map((message) =>
        message.authorName
          ? `${message.authorName}: ${message.content}`
          : message.content,
      )
      .join("\n\n")
      .trim();
    const firstLine =
      conversation.split("\n").find((line) => line.trim())?.trim() ??
      "Petición del cliente";

    return {
      title: `Revisión manual: ${firstLine}`.slice(0, 80),
      summary: (conversation || "Sin contenido").slice(0, 500),
      criteria: ["Revisar la conversación y concretar los criterios de aceptación"],
      priority: "medium",
      category: "other",
      missingInfo: ["Revisar la conversación y completar los datos"],
    };
  }

  private async createDrafts(
    clientId: string,
    conversationId: string,
    summaries: AiSummary[],
  ): Promise<TaskDraft[]> {
    const drafts: TaskDraft[] = [];

    await this.options.prisma.$transaction(async (tx) => {
      await tx.taskDraft.updateMany({
        where: {
          conversationId,
          status: { in: ["pending", "superseded", "needs_info"] },
        },
        data: { status: "superseded" },
      });

      for (const summary of summaries) {
        drafts.push(
          await tx.taskDraft.create({
            data: {
              id: randomUUID(),
              conversationId,
              clientId,
              payload: JSON.stringify(summary),
              status: "pending",
            },
          }),
        );
      }
    });

    return drafts;
  }

  private async handleCallback(query: TelegramCallbackQuery): Promise<void> {
    if (await this.options.inbox.handleAdminCallback(query)) {
      return;
    }

    if (await this.options.inbox.handleClientCallback(query)) {
      return;
    }

    await this.answerCallback(query.id, "Acción no válida");
  }

  private async findActiveConversation(
    clientId: string,
    chatId: string,
  ): Promise<Conversation | null> {
    return this.options.prisma.conversation.findFirst({
      where: {
        clientId,
        chatId,
        status: { in: [...ACTIVE_STATUSES] },
      },
      orderBy: { lastMessageAt: "desc" },
    });
  }

  private async findOrCreateConversation(
    clientId: string,
    chatId: string,
  ): Promise<Conversation> {
    const active = await this.findActiveConversation(clientId, chatId);

    if (active) {
      return active;
    }

    return this.options.prisma.conversation.create({
      data: { id: randomUUID(), clientId, chatId, status: "open" },
    });
  }

  private async persistInbound(
    chat: ChatWithClient,
    conversationId: string,
    message: TelegramMessage,
    content: string,
  ): Promise<boolean> {
    const telegramMessageId = String(message.message_id);
    const existing = await this.options.prisma.message.findFirst({
      where: { chatId: chat.id, telegramMessageId },
    });

    if (existing) {
      return true;
    }

    try {
      await this.options.prisma.$transaction([
        this.options.prisma.message.create({
          data: {
            id: randomUUID(),
            conversationId,
            chatId: chat.id,
            telegramMessageId,
            authorTelegramId: message.from ? String(message.from.id) : null,
            authorName: resolveAuthorName(message.from),
            authorUsername: message.from?.username ?? null,
            direction: "inbound",
            content,
          },
        }),
        this.options.prisma.conversation.update({
          where: { id: conversationId },
          data: { lastMessageAt: this.clock() },
        }),
      ]);
      return false;
    } catch (error) {
      if (isUniqueConstraint(error)) {
        return true;
      }
      throw error;
    }
  }

  private scheduleFlush(chat: ChatWithClient, conversationId: string): void {
    if (!this.autoFlush) {
      return;
    }

    this.clearTimer(chat.id);
    const timer = setTimeout(() => {
      void this.processConversation(chat, conversationId);
    }, this.groupingWindowMs);
    timer.unref();
    this.timers.set(chat.id, timer);
  }

  private clearTimer(chatId: string): void {
    const timer = this.timers.get(chatId);
    if (timer) {
      clearTimeout(timer);
      this.timers.delete(chatId);
    }
  }

  private async send(
    chatId: string,
    text: string,
    options?: Parameters<TelegramMessenger["sendMessage"]>[2],
  ): Promise<void> {
    let lastError: unknown;

    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        await this.options.messenger.sendMessage(chatId, text, options);
        return;
      } catch (error) {
        lastError = error;
        if (attempt === 1) {
          await new Promise((resolve) => setTimeout(resolve, 300));
        }
      }
    }

    this.logger.error(`No se pudo enviar un mensaje a ${chatId}`, lastError);

    const blocked = lastError instanceof TelegramApiError && lastError.status === 403;
    if (blocked) {
      await this.notifyAdmin(
        "El cliente ha bloqueado el bot; revisa sus notificaciones.",
        chatId,
      );
    }
  }

  private async notifyAdmin(text: string, excludeChatId?: string): Promise<void> {
    const adminChatId = this.options.env.ADMIN_TELEGRAM_CHAT_ID;

    if (!adminChatId || adminChatId === excludeChatId) {
      return;
    }

    try {
      await this.options.messenger.sendMessage(adminChatId, text);
    } catch (error) {
      this.logger.error("No se pudo avisar al administrador", error);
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
}

function resolveAuthorName(user?: TelegramUser): string | null {
  if (!user) {
    return null;
  }

  const name = [user.first_name, user.last_name]
    .filter((part): part is string => typeof part === "string" && part.length > 0)
    .join(" ")
    .trim();

  return name || user.username || String(user.id);
}

function isUniqueConstraint(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "P2002"
  );
}

function parseCommand(text: string): { command: string; args: string[] } {
  const [raw, ...args] = text.trim().split(/\s+/);
  const command = (raw ?? "").replace(/@\w+$/, "").toLowerCase();

  return { command, args };
}

function formatRelativeTime(date: Date, now: Date): string {
  const seconds = Math.max(
    0,
    Math.round((now.getTime() - date.getTime()) / 1000),
  );

  if (seconds < 60) {
    return "hace unos segundos";
  }

  const minutes = Math.round(seconds / 60);
  if (minutes < 60) {
    return `hace ${minutes} min`;
  }

  const hours = Math.round(minutes / 60);
  if (hours < 24) {
    return `hace ${hours} h`;
  }

  return date.toLocaleString("es-ES");
}
