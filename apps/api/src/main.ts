import { createSummarizer } from "./ai/factory";
import { buildApp } from "./app";
import { parseEnv } from "./config/env";
import { prisma } from "./db/prisma";
import { InboxService } from "./inbox/service";
import { NotificationService } from "./notifications/service";
import { AdminModeStore } from "./telegram/admin-mode";
import { HttpTelegramApi, type TelegramMessenger } from "./telegram/api";
import { AdminMirrorMessenger } from "./telegram/mirror";
import { TelegramPoller } from "./telegram/poller";
import { TelegramService, type BotLogger } from "./telegram/service";

const env = parseEnv();
const logger: BotLogger = {
  info: (message) => console.info(message),
  error: (message, error) => console.error(message, error),
};

let telegramService: TelegramService | undefined;
let telegramApi: HttpTelegramApi | undefined;
let botMessenger: TelegramMessenger | undefined;
let poller: TelegramPoller | undefined;
let notificationService: NotificationService | undefined;
let inboxService: InboxService | undefined;

const adminModes = new AdminModeStore(env.ADMIN_TELEGRAM_CHAT_ID);

if (env.TELEGRAM_BOT_TOKEN) {
  telegramApi = new HttpTelegramApi(env.TELEGRAM_BOT_TOKEN);
  botMessenger = env.ADMIN_TELEGRAM_CHAT_ID
    ? new AdminMirrorMessenger(telegramApi, {
        prisma,
        adminChatId: env.ADMIN_TELEGRAM_CHAT_ID,
        modes: adminModes,
        logger,
      })
    : telegramApi;

  notificationService = new NotificationService({
    prisma,
    env,
    messenger: botMessenger,
    logger,
  });
  inboxService = new InboxService({
    prisma,
    env,
    messenger: botMessenger,
    logger,
  });
}

const hasAiKey = Boolean(
  env.AI_API_KEY ||
    env.GROQ_API_KEY ||
    env.OPENROUTER_API_KEY ||
    env.GEMINI_API_KEY,
);

if (
  env.TELEGRAM_BOT_TOKEN &&
  hasAiKey &&
  telegramApi &&
  botMessenger &&
  inboxService
) {
  telegramService = new TelegramService({
    prisma,
    env,
    messenger: botMessenger,
    summarizer: createSummarizer(env, { logger }),
    inbox: inboxService,
    autoFlush: false,
    logger,
    adminModes,
  });

  if (env.TELEGRAM_MODE === "polling") {
    const service = telegramService;
    poller = new TelegramPoller(
      telegramApi,
      (update) => service.handleUpdate(update),
      logger,
    );
  }
} else if (env.TELEGRAM_BOT_TOKEN) {
  logger.error("Bot deshabilitado: falta al menos una clave de IA");
}

const app = await buildApp({
  env,
  telegramService,
  statusNotifier: notificationService,
  inboxService,
});

async function shutdown(signal: string): Promise<void> {
  app.log.info({ signal }, "Cerrando API");
  poller?.stop();
  telegramService?.stop();
  await notificationService?.flushAll();
  notificationService?.stop();
  await app.close();
  await prisma.$disconnect();
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

try {
  await app.listen({ port: env.PORT, host: "0.0.0.0" });

  if (poller) {
    if (telegramApi) {
      await telegramApi
        .deleteWebhook()
        .catch((error: unknown) =>
          logger.error("No se pudo eliminar el webhook previo", error),
        );
    }
    logger.info(
      `Bot de Telegram iniciado en modo ${env.TELEGRAM_MODE} (polling)`,
    );
    void poller.start();
  }
} catch (error) {
  app.log.error(error);
  await prisma.$disconnect();
  process.exit(1);
}
