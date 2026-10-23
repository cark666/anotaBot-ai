import { describe, expect, it } from "vitest";
import { parseEnv } from "./env";

const baseEnv = {
  DATABASE_URL: "file:./dev.db",
  JWT_SECRET: "a".repeat(32),
};

const productionEnv = {
  NODE_ENV: "production",
  DATABASE_URL: "file:./prod.db",
  JWT_SECRET: "b".repeat(32),
  TELEGRAM_BOT_TOKEN: "123:token",
  AI_API_KEY: "sk-test",
  AI_MODEL: "deepseek-chat",
};

describe("parseEnv", () => {
  it("aplica valores por defecto en desarrollo", () => {
    const env = parseEnv(baseEnv as NodeJS.ProcessEnv);
    expect(env).toMatchObject({
      NODE_ENV: "development",
      PORT: 3000,
      TELEGRAM_MODE: "polling",
      AI_PROVIDER: "deepseek",
    });
  });

  it("rechaza un secreto JWT demasiado corto", () => {
    expect(() =>
      parseEnv({ ...baseEnv, JWT_SECRET: "short" } as NodeJS.ProcessEnv),
    ).toThrow(/JWT_SECRET/);
  });

  it("exige token de Telegram y clave de IA en producción", () => {
    expect(() =>
      parseEnv({
        ...productionEnv,
        TELEGRAM_BOT_TOKEN: "",
      } as NodeJS.ProcessEnv),
    ).toThrow(/TELEGRAM_BOT_TOKEN/);

    expect(() =>
      parseEnv({
        ...productionEnv,
        AI_API_KEY: "",
      } as NodeJS.ProcessEnv),
    ).toThrow(/AI_API_KEY/);
  });

  it("exige secreto de webhook si el modo es webhook en producción", () => {
    expect(() =>
      parseEnv({
        ...productionEnv,
        TELEGRAM_MODE: "webhook",
      } as NodeJS.ProcessEnv),
    ).toThrow(/TELEGRAM_WEBHOOK_SECRET/);
  });

  it("acepta una configuración de producción completa", () => {
    const env = parseEnv({
      ...productionEnv,
      TELEGRAM_MODE: "webhook",
      TELEGRAM_WEBHOOK_SECRET: "webhook-secret",
    } as NodeJS.ProcessEnv);
    expect(env.NODE_ENV).toBe("production");
  });
});
