import type { Env } from "../config/env";
import { AiError } from "./errors";
import {
  FallbackSummarizer,
  type FallbackLogger,
  type SummarizerProvider,
} from "./fallback";
import {
  OpenAiCompatibleSummarizer,
  type RequestSummarizer,
} from "./summarizer";

const GROQ_BASE_URL = "https://api.groq.com/openai/v1";
const GROQ_MODEL = "llama-3.3-70b-versatile";

const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";
const OPENROUTER_MODEL = "meta-llama/llama-3.3-70b-instruct:free";

const GEMINI_BASE_URL =
  "https://generativelanguage.googleapis.com/v1beta/openai";
const GEMINI_MODEL = "gemini-3.5-flash";

const LEGACY_BASE_URLS: Record<Env["AI_PROVIDER"], string> = {
  deepseek: "https://api.deepseek.com/v1",
  openai: "https://api.openai.com/v1",
  gemini: GEMINI_BASE_URL,
};

const LEGACY_MODELS: Record<Env["AI_PROVIDER"], string> = {
  deepseek: "deepseek-chat",
  openai: "gpt-4o-mini",
  gemini: GEMINI_MODEL,
};

const SUPPORTED_PROVIDERS = [
  "groq",
  "openrouter",
  "gemini",
  "deepseek",
  "openai",
] as const;

type ProviderName = (typeof SUPPORTED_PROVIDERS)[number];

export interface SummarizerFactoryOptions {
  fetchImpl?: typeof fetch;
  logger?: FallbackLogger;
}

export function createSummarizer(
  env: Env,
  options: SummarizerFactoryOptions = {},
): RequestSummarizer {
  const order = resolveOrder(env);
  const providers: SummarizerProvider[] = [];

  for (const name of order) {
    const provider = buildProvider(name, env, options);
    if (provider) {
      providers.push(provider);
    }
  }

  if (providers.length === 0) {
    throw new AiError(
      "MISSING_API_KEY",
      "No hay claves de IA configuradas para los proveedores indicados",
    );
  }

  return new FallbackSummarizer(providers, { logger: options.logger });
}

function resolveOrder(env: Env): ProviderName[] {
  const configured = env.AI_PROVIDER_ORDER?.split(",")
    .map((name) => name.trim().toLowerCase())
    .filter(Boolean);

  if (!configured || configured.length === 0) {
    return [env.AI_PROVIDER];
  }

  const known: ProviderName[] = [];
  for (const name of configured) {
    if (isProviderName(name)) {
      known.push(name);
    }
  }

  return known.length > 0 ? known : [env.AI_PROVIDER];
}

function buildProvider(
  name: ProviderName,
  env: Env,
  options: SummarizerFactoryOptions,
): SummarizerProvider | null {
  if (name === "groq") {
    if (!env.GROQ_API_KEY) {
      return null;
    }
    return createOpenAiProvider(
      "Groq",
      env.GROQ_API_KEY,
      env.GROQ_MODEL ?? GROQ_MODEL,
      env.GROQ_BASE_URL ?? GROQ_BASE_URL,
      options,
    );
  }

  if (name === "openrouter") {
    if (!env.OPENROUTER_API_KEY) {
      return null;
    }
    return createOpenAiProvider(
      "OpenRouter",
      env.OPENROUTER_API_KEY,
      env.OPENROUTER_MODEL ?? OPENROUTER_MODEL,
      env.OPENROUTER_BASE_URL ?? OPENROUTER_BASE_URL,
      options,
      {
        "HTTP-Referer": env.PUBLIC_WEB_URL ?? "http://localhost:3000",
        "X-Title": "AnotaBot IA",
      },
      false,
    );
  }

  if (name === "gemini") {
    const apiKey = env.GEMINI_API_KEY ?? env.AI_API_KEY;
    if (!apiKey) {
      return null;
    }
    const model =
      env.GEMINI_MODEL ??
      (env.AI_PROVIDER === "gemini" ? env.AI_MODEL : undefined) ??
      GEMINI_MODEL;
    return createOpenAiProvider(
      "Gemini",
      apiKey,
      model,
      env.GEMINI_BASE_URL ?? GEMINI_BASE_URL,
      options,
    );
  }

  if (!env.AI_API_KEY) {
    return null;
  }

  return createOpenAiProvider(
    name === "deepseek" ? "DeepSeek" : "OpenAI",
    env.AI_API_KEY,
    env.AI_MODEL ?? LEGACY_MODELS[name],
    env.AI_BASE_URL ?? LEGACY_BASE_URLS[name],
    options,
  );
}

function createOpenAiProvider(
  name: string,
  apiKey: string,
  model: string,
  baseUrl: string,
  options: SummarizerFactoryOptions,
  extraHeaders?: Record<string, string>,
  jsonMode = true,
): SummarizerProvider {
  return {
    name,
    model,
    summarizer: new OpenAiCompatibleSummarizer({
      apiKey,
      model,
      baseUrl,
      fetchImpl: options.fetchImpl,
      extraHeaders,
      jsonMode,
    }),
  };
}

function isProviderName(value: string): value is ProviderName {
  return (SUPPORTED_PROVIDERS as readonly string[]).includes(value);
}
