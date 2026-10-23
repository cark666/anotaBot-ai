import type { Prisma, PrismaClient } from "@prisma/client";

export const clientInclude = {
  chats: {
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
  },
} satisfies Prisma.ClientInclude;

export type ClientWithChats = Prisma.ClientGetPayload<{
  include: typeof clientInclude;
}>;

export class ClientRepository {
  constructor(private readonly prisma: PrismaClient) {}

  findAll(): Promise<ClientWithChats[]> {
    return this.prisma.client.findMany({
      where: { isDemo: false },
      include: clientInclude,
      orderBy: { name: "asc" },
    });
  }

  findById(id: string): Promise<ClientWithChats | null> {
    return this.prisma.client.findUnique({
      where: { id },
      include: clientInclude,
    });
  }

  findByChatId(telegramChatId: string) {
    return this.prisma.telegramChat.findUnique({
      where: { telegramChatId },
    });
  }

  findChatById(clientId: string, chatId: string) {
    return this.prisma.telegramChat.findFirst({
      where: { id: chatId, clientId },
    });
  }

  async createWithChat(
    clientData: Prisma.ClientUncheckedCreateInput,
    chatData: Prisma.TelegramChatUncheckedCreateInput,
  ): Promise<ClientWithChats> {
    return this.prisma.$transaction(async (tx) => {
      await tx.client.create({ data: clientData });
      await tx.telegramChat.create({ data: chatData });

      return tx.client.findUniqueOrThrow({
        where: { id: clientData.id },
        include: clientInclude,
      });
    });
  }

  update(id: string, data: Prisma.ClientUpdateInput): Promise<ClientWithChats> {
    return this.prisma.client.update({
      where: { id },
      data,
      include: clientInclude,
    });
  }

  async addChat(
    clientId: string,
    chatData: Prisma.TelegramChatUncheckedCreateInput,
    makePrimary: boolean,
  ): Promise<ClientWithChats> {
    return this.prisma.$transaction(async (tx) => {
      if (makePrimary) {
        await tx.telegramChat.updateMany({
          where: { clientId },
          data: { isPrimary: false },
        });
      }

      await tx.telegramChat.create({ data: chatData });

      return tx.client.findUniqueOrThrow({
        where: { id: clientId },
        include: clientInclude,
      });
    });
  }

  async updateChat(
    clientId: string,
    chatId: string,
    data: Prisma.TelegramChatUpdateInput,
    makePrimary: boolean,
  ): Promise<ClientWithChats> {
    return this.prisma.$transaction(async (tx) => {
      if (makePrimary) {
        await tx.telegramChat.updateMany({
          where: { clientId },
          data: { isPrimary: false },
        });
      }

      const chat = await tx.telegramChat.update({
        where: { id: chatId },
        data,
      });

      if (!chat.isPrimary && chat.active) {
        const hasPrimary = await tx.telegramChat.count({
          where: { clientId, isPrimary: true, active: true },
        });

        if (hasPrimary === 0) {
          await tx.telegramChat.update({
            where: { id: chat.id },
            data: { isPrimary: true },
          });
        }
      }

      return tx.client.findUniqueOrThrow({
        where: { id: clientId },
        include: clientInclude,
      });
    });
  }

  async softDelete(id: string): Promise<ClientWithChats> {
    return this.prisma.$transaction(async (tx) => {
      await tx.client.update({
        where: { id },
        data: {
          deletedAt: new Date(),
          active: false,
          notificationsEnabled: false,
        },
      });

      await tx.telegramChat.updateMany({
        where: { clientId: id },
        data: { active: false },
      });

      await tx.conversation.updateMany({
        where: {
          clientId: id,
          status: {
            in: [
              "open",
              "awaiting_info",
              "awaiting_correction",
              "awaiting_review",
              "awaiting_client_answer",
              "awaiting_confirmation",
            ],
          },
        },
        data: { status: "closed", closedAt: new Date() },
      });

      return tx.client.findUniqueOrThrow({
        where: { id },
        include: clientInclude,
      });
    });
  }

  async restore(id: string): Promise<ClientWithChats> {
    return this.prisma.$transaction(async (tx) => {
      await tx.client.update({
        where: { id },
        data: { deletedAt: null, active: true },
      });

      await tx.telegramChat.updateMany({
        where: { clientId: id },
        data: { active: true },
      });

      return tx.client.findUniqueOrThrow({
        where: { id },
        include: clientInclude,
      });
    });
  }
}
