import Fastify from "fastify";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { TelegramService } from "../telegram/service";
import { telegramRoutes } from "./telegram.routes";

const service = {
  handleUpdate: vi.fn(async () => undefined),
} as unknown as TelegramService;

const app = Fastify();
await app.register(telegramRoutes, {
  prefix: "/api",
  telegramService: service,
  webhookSecret: "webhook-secret",
});

afterAll(async () => {
  await app.close();
});

describe("telegram webhook", () => {
  it("CE-5: rechaza un webhook sin secreto válido", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/telegram/webhook",
      payload: { update_id: 1 },
    });

    expect(response.statusCode).toBe(401);
    expect(service.handleUpdate).not.toHaveBeenCalled();
  });

  it("AC-7: acepta el update y lo delega al servicio", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/telegram/webhook",
      headers: { "x-telegram-bot-api-secret-token": "webhook-secret" },
      payload: {
        update_id: 10,
        message: { message_id: 1, chat: { id: 100 }, text: "hola" },
      },
    });

    expect(response.statusCode).toBe(200);
    expect(service.handleUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ update_id: 10 }),
    );
  });
});
