import {
  clientCreateSchema,
  clientUpdateSchema,
  idSchema,
  telegramChatCreateSchema,
  telegramChatUpdateSchema,
} from "@anotabot/shared";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import type { AuthGuard } from "../auth/guard";
import { requireRole } from "../auth/guard";
import type { ClientService } from "../services/client.service";

interface ClientRoutesOptions {
  clientService: ClientService;
  authGuard: AuthGuard;
}

const clientParamsSchema = z.object({ id: idSchema });
const chatParamsSchema = z.object({ id: idSchema, chatId: idSchema });

export const clientRoutes: FastifyPluginAsync<ClientRoutesOptions> = async (
  app,
  options,
) => {
  app.addHook("preHandler", options.authGuard);

  app.get("/clients", async () => ({
    items: await options.clientService.list(),
  }));

  app.post(
    "/clients",
    { preHandler: requireRole("admin") },
    async (request, reply) => {
      const input = clientCreateSchema.parse(request.body);
      const client = await options.clientService.create(input);
      return reply.status(201).send(client);
    },
  );

  app.patch(
    "/clients/:id",
    { preHandler: requireRole("admin") },
    async (request) => {
      const { id } = clientParamsSchema.parse(request.params);
      const input = clientUpdateSchema.parse(request.body);
      return options.clientService.update(id, input);
    },
  );

  app.post(
    "/clients/:id/chats",
    { preHandler: requireRole("admin") },
    async (request, reply) => {
      const { id } = clientParamsSchema.parse(request.params);
      const input = telegramChatCreateSchema.parse(request.body);
      const client = await options.clientService.addChat(id, input);
      return reply.status(201).send(client);
    },
  );

  app.patch(
    "/clients/:id/chats/:chatId",
    { preHandler: requireRole("admin") },
    async (request) => {
      const { id, chatId } = chatParamsSchema.parse(request.params);
      const input = telegramChatUpdateSchema.parse(request.body);
      return options.clientService.updateChat(id, chatId, input);
    },
  );

  app.delete(
    "/clients/:id",
    { preHandler: requireRole("admin") },
    async (request) => {
      const { id } = clientParamsSchema.parse(request.params);
      return options.clientService.remove(id);
    },
  );

  app.post(
    "/clients/:id/restore",
    { preHandler: requireRole("admin") },
    async (request) => {
      const { id } = clientParamsSchema.parse(request.params);
      return options.clientService.restore(id);
    },
  );
};
