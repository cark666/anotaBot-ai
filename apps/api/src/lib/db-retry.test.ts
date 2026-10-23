import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { isDatabaseBusy, withDbRetry } from "./db-retry";

describe("withDbRetry", () => {
  it("reintenta hasta tres veces si SQLite está bloqueada", async () => {
    const operation = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error("database is locked"))
      .mockRejectedValueOnce(new Error("database is locked"))
      .mockResolvedValue("ok");

    const result = await withDbRetry(operation, 3, async () => undefined);

    expect(result).toBe("ok");
    expect(operation).toHaveBeenCalledTimes(3);
  });

  it("propaga el error si no es de bloqueo", async () => {
    const operation = vi.fn(async () => {
      throw new Error("otra cosa");
    });

    await expect(withDbRetry(operation)).rejects.toThrow("otra cosa");
    expect(operation).toHaveBeenCalledTimes(1);
  });

  it("se rinde tras agotar los intentos", async () => {
    const operation = vi.fn(async () => {
      throw new Error("SQLITE_BUSY");
    });

    await expect(withDbRetry(operation, 2, async () => undefined)).rejects.toThrow(
      "SQLITE_BUSY",
    );
    expect(operation).toHaveBeenCalledTimes(2);
  });

  it("reconoce el código P2034 de Prisma", () => {
    const error = new Prisma.PrismaClientKnownRequestError("write conflict", {
      code: "P2034",
      clientVersion: "6.19.3",
    });
    expect(isDatabaseBusy(error)).toBe(true);
    expect(isDatabaseBusy(new Error("database is locked"))).toBe(true);
    expect(isDatabaseBusy(new Error("otra cosa"))).toBe(false);
  });
});
