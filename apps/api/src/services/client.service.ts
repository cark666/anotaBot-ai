import type {
  ClientCreateInput,
  ClientUpdateInput,
  TelegramChatCreateInput,
  TelegramChatUpdateInput,
} from "@anotabot/shared";
import { conflict, notFound } from "../lib/errors";
import type { ClientRepository } from "../repositories/client.repository";
import { withDbRetry } from "../lib/db-retry";
import { randomUUID } from "node:crypto";

export class ClientService {
  constructor(private readonly clients: ClientRepository) {}

  list() {
    return this.clients.findAll();
  }

  async create(input: ClientCreateInput) {
    const existing = await this.clients.findByChatId(input.telegramChatId);
    if (existing) {
      throw conflict("Ya existe un cliente con ese chat de Telegram");
    }

    const clientId = randomUUID();

    return withDbRetry(() =>
      this.clients.createWithChat(
        {
          id: clientId,
          name: input.name,
          company: input.company ?? null,
          timezone: input.timezone,
          notificationsEnabled: input.notificationsEnabled,
        },
        {
          id: randomUUID(),
          clientId,
          telegramChatId: input.telegramChatId,
          label: input.chatLabel ?? input.name,
          isPrimary: true,
        },
      ),
    );
  }

  async update(id: string, input: ClientUpdateInput) {
    const client = await this.clients.findById(id);
    if (!client) {
      throw notFound("Cliente no encontrado");
    }

    return withDbRetry(() => this.clients.update(id, input));
  }

  async addChat(clientId: string, input: TelegramChatCreateInput) {
    const client = await this.clients.findById(clientId);
    if (!client) {
      throw notFound("Cliente no encontrado");
    }

    const existing = await this.clients.findByChatId(input.telegramChatId);
    if (existing) {
      throw conflict("Ese chat ya está vinculado a un cliente");
    }

    const makePrimary =
      input.isPrimary || client.chats.filter((chat) => chat.active).length === 0;

    return withDbRetry(() =>
      this.clients.addChat(
        clientId,
        {
          id: randomUUID(),
          clientId,
          telegramChatId: input.telegramChatId,
          label: input.label ?? null,
          isPrimary: makePrimary,
        },
        makePrimary,
      ),
    );
  }

  async updateChat(
    clientId: string,
    chatId: string,
    input: TelegramChatUpdateInput,
  ) {
    const chat = await this.clients.findChatById(clientId, chatId);
    if (!chat) {
      throw notFound("Chat no encontrado");
    }

    return withDbRetry(() =>
      this.clients.updateChat(clientId, chatId, input, input.isPrimary === true),
    );
  }

  async remove(clientId: string) {
    const client = await this.clients.findById(clientId);
    if (!client || client.deletedAt) {
      throw notFound("Cliente no encontrado");
    }

    return withDbRetry(() => this.clients.softDelete(clientId));
  }

  async restore(clientId: string) {
    const client = await this.clients.findById(clientId);
    if (!client || !client.deletedAt) {
      throw notFound("Cliente no encontrado");
    }

    return withDbRetry(() => this.clients.restore(clientId));
  }
}
