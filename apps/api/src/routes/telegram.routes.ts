import type { FastifyPluginAsync } from "fastify";
import { unauthorized } from "../lib/errors";
import type { TelegramService } from "../telegram/service";
import { telegramUpdateSchema } from "../telegram/types";

interface TelegramRoutesOptions {
  telegramService: TelegramService;
  webhookSecret: string;
}

export const telegramRoutes: FastifyPluginAsync<TelegramRoutesOptions> = async (
  app,
  options,
) => {
  app.post("/telegram/webhook", async (request, reply) => {
    const secret = request.headers["x-telegram-bot-api-secret-token"];

    if (secret !== options.webhookSecret) {
      throw unauthorized("Webhook no autorizado");
    }

    const update = telegramUpdateSchema.parse(request.body);
    await options.telegramService.handleUpdate(update);

    return reply.status(200).send({ ok: true });
  });
};
