import { z } from "zod";

const optionalString = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.string().min(1).optional(),
);

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32, "JWT_SECRET debe tener al menos 32 caracteres"),
  ADMIN_EMAIL: optionalString,
  ADMIN_PASSWORD: optionalString,
  MEMBER_EMAIL: optionalString,
  MEMBER_PASSWORD: optionalString,
  TELEGRAM_MODE: z.enum(["polling", "webhook"]).default("polling"),
  TELEGRAM_BOT_TOKEN: optionalString,
  TELEGRAM_WEBHOOK_SECRET: optionalString,
  AI_PROVIDER: z.enum(["deepseek", "openai", "gemini"]).default("deepseek"),
  AI_PROVIDER_ORDER: optionalString,
  AI_API_KEY: optionalString,
  AI_MODEL: optionalString,
  AI_BASE_URL: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().url().optional(),
  ),
  GROQ_API_KEY: optionalString,
  GROQ_MODEL: optionalString,
  GROQ_BASE_URL: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().url().optional(),
  ),
  OPENROUTER_API_KEY: optionalString,
  OPENROUTER_MODEL: optionalString,
  OPENROUTER_BASE_URL: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().url().optional(),
  ),
  GEMINI_API_KEY: optionalString,
  GEMINI_MODEL: optionalString,
  GEMINI_BASE_URL: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().url().optional(),
  ),
  ADMIN_TELEGRAM_CHAT_ID: optionalString,
  PUBLIC_API_URL: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().url().optional(),
  ),
  WEB_DIST_PATH: optionalString,
  PUBLIC_WEB_URL: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().url().optional(),
  ),
});

type EnvInput = z.infer<typeof envSchema>;

function requireInProduction(
  env: EnvInput,
  key: keyof EnvInput,
  context: z.RefinementCtx,
): void {
  if (!env[key]) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: [key],
      message: `${String(key)} es obligatorio en producción`,
    });
  }
}

export const parsedEnvSchema = envSchema.superRefine((env, context) => {
  if (env.NODE_ENV !== "production") {
    return;
  }
  requireInProduction(env, "TELEGRAM_BOT_TOKEN", context);
  const hasAiKey = Boolean(
    env.AI_API_KEY ||
      env.GROQ_API_KEY ||
      env.OPENROUTER_API_KEY ||
      env.GEMINI_API_KEY,
  );
  if (!hasAiKey) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["AI_API_KEY"],
      message: "Configura al menos una clave de IA (AI_API_KEY, GROQ_API_KEY, OPENROUTER_API_KEY o GEMINI_API_KEY)",
    });
  }
  if (env.TELEGRAM_MODE === "webhook") {
    requireInProduction(env, "TELEGRAM_WEBHOOK_SECRET", context);
  }
});

export type Env = z.infer<typeof envSchema>;

export function parseEnv(source: NodeJS.ProcessEnv = process.env): Env {
  return parsedEnvSchema.parse(source);
}
