import type { Client, PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import type { Env } from "../config/env";
import {
  TelegramApiError,
  type SendMessageOptions,
  type TelegramMessenger,
} from "../telegram/api";
import type { BotLogger } from "../telegram/service";

const STATUS_LABELS = {
  backlog: "Pendiente",
  todo: "Por hacer",
  in_progress: "En progreso",
  client_review: "Revisión cliente",
  done: "Hecha",
  cancelled: "Cancelada",
} as const;

const DEFAULT_WINDOW_MS = 60_000;
const DEFAULT_RETRY_DELAY_MS = 30_000;

interface PendingChange {
  taskId: string;
  title: string;
  status: keyof typeof STATUS_LABELS;
}

interface PendingGroup {
  client: Client;
  changes: Map<string, PendingChange>;
  timer: NodeJS.Timeout;
}

export interface StatusNotifier {
  notifyStatusChange(taskId: string): void;
}

export interface NotificationServiceOptions {
  prisma: PrismaClient;
  env: Env;
  messenger: TelegramMessenger;
  logger?: BotLogger;
  windowMs?: number;
  retryDelayMs?: number;
  clock?: () => Date;
  sleep?: (ms: number) => Promise<void>;
}

const defaultLogger: BotLogger = {
  info: (message) => console.info(message),
  error: (message, error) => console.error(message, error),
};

export class NotificationService implements StatusNotifier {
  private readonly pending = new Map<string, PendingGroup>();
  private readonly lastSentAt = new Map<string, number>();
  private readonly logger: BotLogger;
  private readonly windowMs: number;
  private readonly retryDelayMs: number;
  private readonly clock: () => Date;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly options: NotificationServiceOptions) {
    this.logger = options.logger ?? defaultLogger;
    this.windowMs = options.windowMs ?? DEFAULT_WINDOW_MS;
    this.retryDelayMs = options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
    this.clock = options.clock ?? (() => new Date());
    this.sleep =
      options.sleep ??
      ((ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  }

  notifyStatusChange(taskId: string): void {
    void this.enqueue(taskId).catch((error: unknown) => {
      this.logger.error("No se pudo preparar la notificación", error);
    });
  }

  stop(): void {
    for (const group of this.pending.values()) {
      clearTimeout(group.timer);
    }
    this.pending.clear();
  }

  async flushAll(): Promise<void> {
    await Promise.all(
      [...this.pending.keys()].map((clientId) => this.flush(clientId)),
    );
  }

  hasPending(clientId: string): boolean {
    return this.pending.has(clientId);
  }

  pendingCount(clientId: string): number {
    return this.pending.get(clientId)?.changes.size ?? 0;
  }

  private async enqueue(taskId: string): Promise<void> {
    const task = await this.options.prisma.task.findUnique({
      where: { id: taskId },
      include: { client: true },
    });

    if (!task || !task.client.active || !task.client.notificationsEnabled) {
      return;
    }

    const change: PendingChange = {
      taskId: task.id,
      title: task.title,
      status: task.status as PendingChange["status"],
    };
    const now = this.clock().getTime();
    const existing = this.pending.get(task.clientId);

    if (existing) {
      existing.changes.set(task.id, change);
      return;
    }

    const elapsed = now - (this.lastSentAt.get(task.clientId) ?? 0);
    if (elapsed >= this.windowMs) {
      this.lastSentAt.set(task.clientId, now);
      await this.send(task.client, [change]);
      return;
    }

    const timer = setTimeout(() => {
      void this.flush(task.clientId);
    }, Math.max(0, this.windowMs - elapsed));
    timer.unref();

    this.pending.set(task.clientId, {
      client: task.client,
      changes: new Map([[task.id, change]]),
      timer,
    });
  }

  private async flush(clientId: string): Promise<void> {
    const group = this.pending.get(clientId);
    if (!group) {
      return;
    }

    this.pending.delete(clientId);

    const client = await this.options.prisma.client.findUnique({
      where: { id: clientId },
    });

    if (!client || !client.active || !client.notificationsEnabled) {
      return;
    }

    this.lastSentAt.set(clientId, this.clock().getTime());
    await this.send(client, [...group.changes.values()]);
  }

  private async send(client: Client, changes: PendingChange[]): Promise<void> {
    const chat = await this.options.prisma.telegramChat.findFirst({
      where: { clientId: client.id, active: true },
      orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
    });

    if (!chat) {
      this.logger.error(`El cliente ${client.id} no tiene un chat activo`);
      await this.record(changes, "notification_failed");
      return;
    }

    const text = this.buildMessage(changes);
    const sendOptions = this.buildSendOptions(changes);
    let lastError: unknown;

    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        await this.options.messenger.sendMessage(
          chat.telegramChatId,
          text,
          sendOptions,
        );
        await this.record(changes, "notification_sent");
        return;
      } catch (error) {
        lastError = error;

        if (error instanceof TelegramApiError && error.status === 403) {
          break;
        }

        if (attempt === 1) {
          const retryAfterMs =
            error instanceof TelegramApiError && error.retryAfter
              ? error.retryAfter * 1000
              : this.retryDelayMs;
          await this.sleep(retryAfterMs);
        }
      }
    }

    await this.record(changes, "notification_failed");
    this.logger.error(
      `No se pudo notificar al cliente ${client.id}`,
      lastError,
    );

    if (lastError instanceof TelegramApiError && lastError.status === 403) {
      await this.options.prisma.client.update({
        where: { id: client.id },
        data: { notificationsEnabled: false },
      });
      await this.notifyAdmin(
        `El cliente ${client.name} ha bloqueado el bot; notificaciones desactivadas.`,
      );
    }
  }

  private buildMessage(changes: PendingChange[]): string {
    if (changes.length === 1) {
      const change = changes[0];
      if (!change) {
        return "";
      }
      if (change.status === "client_review") {
        return `🔎 La tarea "${change.title}" está lista para tu revisión. Si ya está completada, confírmalo con el botón.`;
      }
      return `🔔 Tu petición "${change.title}" está ahora en estado: ${STATUS_LABELS[change.status]}.`;
    }

    return [
      "🔔 Resumen de cambios en tus peticiones:",
      ...changes.map(
        (change) =>
          `• "${change.title}": ${STATUS_LABELS[change.status]}`,
      ),
    ].join("\n");
  }

  private buildSendOptions(
    changes: PendingChange[],
  ): SendMessageOptions | undefined {
    const reviews = changes.filter((change) => change.status === "client_review");
    if (reviews.length === 0) {
      return undefined;
    }

    return {
      reply_markup: {
        inline_keyboard: reviews.map((change) => [
          {
            text: "✅ Marcar como completada",
            callback_data: `t:${change.taskId}:d`,
          },
        ]),
      },
    };
  }

  private async record(
    changes: PendingChange[],
    type: "notification_sent" | "notification_failed",
  ): Promise<void> {
    for (const change of changes) {
      await this.options.prisma.taskEvent.create({
        data: {
          id: randomUUID(),
          taskId: change.taskId,
          type,
          toValue: change.status,
          actorType: "system",
        },
      });
    }
  }

  private async notifyAdmin(text: string): Promise<void> {
    const adminChatId = this.options.env.ADMIN_TELEGRAM_CHAT_ID;
    if (!adminChatId) {
      return;
    }

    try {
      await this.options.messenger.sendMessage(adminChatId, text);
    } catch (error) {
      this.logger.error("No se pudo avisar al administrador", error);
    }
  }
}
