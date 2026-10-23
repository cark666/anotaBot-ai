import { parseEnv } from "../config/env";
import { HttpTelegramApi } from "./api";

const env = parseEnv();

if (!env.TELEGRAM_BOT_TOKEN) {
  throw new Error("Falta TELEGRAM_BOT_TOKEN");
}
if (!env.PUBLIC_API_URL) {
  throw new Error("Falta PUBLIC_API_URL");
}
if (!env.TELEGRAM_WEBHOOK_SECRET) {
  throw new Error("Falta TELEGRAM_WEBHOOK_SECRET");
}

const url = `${env.PUBLIC_API_URL.replace(/\/$/, "")}/api/telegram/webhook`;

await new HttpTelegramApi(env.TELEGRAM_BOT_TOKEN).setWebhook(
  url,
  env.TELEGRAM_WEBHOOK_SECRET,
);

console.info(`Webhook registrado en ${url}`);
