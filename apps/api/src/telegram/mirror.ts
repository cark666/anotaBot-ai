import type { PrismaClient } from "@prisma/client";
import type {
  SendMessageOptions,
  TelegramMessenger,
} from "./api";
import type { AdminModeStore } from "./admin-mode";
import type { BotLogger } from "./service";

const MAX_MIRROR_CHARS = 1_000;

export interface MirrorMessengerOptions {
  prisma: PrismaClient;
  adminChatId?: string;
  modes: AdminModeStore;
  logger?: BotLogger;
}

const defaultLogger: BotLogger = {
  info: (message) => console.info(message),
  error: (message, error) => console.error(message, error),
};

export class AdminMirrorMessenger implements TelegramMessenger {
  private readonly logger: BotLogger;

  constructor(
    private readonly inner: TelegramMessenger,
    private readonly options: MirrorMessengerOptions,
  ) {
    this.logger = options.logger ?? defaultLogger;
  }

  async sendMessage(
    chatId: string,
    text: string,
    options?: SendMessageOptions,
  ): Promise<void> {
    await this.inner.sendMessage(chatId, text, options);
    await this.mirror(chatId, text);
  }

  answerCallbackQuery(callbackId: string, text?: string): Promise<void> {
    return this.inner.answerCallbackQuery(callbackId, text);
  }

  private async mirror(chatId: string, text: string): Promise<void> {
    const adminChatId = this.options.adminChatId;

    if (
      !adminChatId ||
      chatId === adminChatId ||
      this.options.modes.get() !== "main"
    ) {
      return;
    }

    try {
      const chat = await this.options.prisma.telegramChat.findUnique({
        where: { telegramChatId: chatId },
        select: {
          label: true,
          client: { select: { name: true, isDemo: true } },
        },
      });

      if (!chat || chat.client.isDemo) {
        return;
      }

      const target = chat.label
        ? `${chat.client.name} (${chat.label})`
        : chat.client.name;
      const body =
        text.length > MAX_MIRROR_CHARS
          ? `${text.slice(0, MAX_MIRROR_CHARS)}…`
          : text;

      await this.inner.sendMessage(
        adminChatId,
        `📤 Enviado a ${target}:\n\n${body}`,
      );
    } catch (error) {
      this.logger.error("No se pudo notificar el mensaje enviado", error);
    }
  }
}
