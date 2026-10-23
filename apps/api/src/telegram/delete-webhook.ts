import { parseEnv } from "../config/env";
import { HttpTelegramApi } from "./api";

const env = parseEnv();

if (!env.TELEGRAM_BOT_TOKEN) {
  throw new Error("Falta TELEGRAM_BOT_TOKEN");
}

await new HttpTelegramApi(env.TELEGRAM_BOT_TOKEN).deleteWebhook();
console.info("Webhook eliminado.");
