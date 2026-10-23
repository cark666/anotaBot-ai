import type { PrismaClient } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { AdminModeStore } from "./admin-mode";
import { AdminMirrorMessenger } from "./mirror";

const ADMIN_CHAT_ID = "900";
const CLIENT_CHAT_ID = "500";

function createMessenger(chat: unknown) {
  const inner = {
    sendMessage: vi.fn(async () => undefined),
    answerCallbackQuery: vi.fn(async () => undefined),
  };
  const prisma = {
    telegramChat: { findUnique: vi.fn(async () => chat) },
  };
  const modes = new AdminModeStore(ADMIN_CHAT_ID);
  const messenger = new AdminMirrorMessenger(inner, {
    prisma: prisma as unknown as PrismaClient,
    adminChatId: ADMIN_CHAT_ID,
    modes,
    logger: { info: vi.fn(), error: vi.fn() },
  });

  return { inner, modes, messenger };
}

describe("AdminMirrorMessenger", () => {
  it("notifica al administrador lo enviado a un cliente real en modo main", async () => {
    const { inner, messenger } = createMessenger({
      label: "Ana",
      client: { name: "Acme", isDemo: false },
    });

    await messenger.sendMessage(CLIENT_CHAT_ID, "Hola cliente");

    expect(inner.sendMessage).toHaveBeenNthCalledWith(
      1,
      CLIENT_CHAT_ID,
      "Hola cliente",
      undefined,
    );
    expect(inner.sendMessage).toHaveBeenNthCalledWith(
      2,
      ADMIN_CHAT_ID,
      expect.stringContaining("Enviado a Acme (Ana)"),
    );
  });

  it("no duplica los mensajes dirigidos al administrador", async () => {
    const { inner, messenger } = createMessenger(null);

    await messenger.sendMessage(ADMIN_CHAT_ID, "aviso");

    expect(inner.sendMessage).toHaveBeenCalledTimes(1);
  });

  it("no notifica en modo demo", async () => {
    const { inner, modes, messenger } = createMessenger({
      label: "Ana",
      client: { name: "Acme", isDemo: false },
    });
    modes.set("demo");

    await messenger.sendMessage(CLIENT_CHAT_ID, "hola");

    expect(inner.sendMessage).toHaveBeenCalledTimes(1);
  });

  it("no notifica mensajes enviados al cliente demo", async () => {
    const { inner, messenger } = createMessenger({
      label: "Modo demo",
      client: { name: "Cliente demo", isDemo: true },
    });

    await messenger.sendMessage(CLIENT_CHAT_ID, "hola");

    expect(inner.sendMessage).toHaveBeenCalledTimes(1);
  });

  it("completa el envío aunque falle la notificación", async () => {
    const inner = {
      sendMessage: vi
        .fn()
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(new Error("caído")),
      answerCallbackQuery: vi.fn(async () => undefined),
    };
    const prisma = {
      telegramChat: {
        findUnique: vi.fn(async () => ({
          label: null,
          client: { name: "Acme", isDemo: false },
        })),
      },
    };
    const messenger = new AdminMirrorMessenger(inner, {
      prisma: prisma as unknown as PrismaClient,
      adminChatId: ADMIN_CHAT_ID,
      modes: new AdminModeStore(ADMIN_CHAT_ID),
      logger: { info: vi.fn(), error: vi.fn() },
    });

    await expect(
      messenger.sendMessage(CLIENT_CHAT_ID, "hola"),
    ).resolves.toBeUndefined();

    expect(inner.sendMessage).toHaveBeenCalledTimes(2);
  });
});
