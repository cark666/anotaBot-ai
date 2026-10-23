import {
  aiSummarySchema,
  taskPrioritySchema,
  type AiSummary,
} from "@anotabot/shared";
import { z } from "zod";
import { AiError } from "./errors";
import {
  SYSTEM_PROMPT,
  buildRepairPrompt,
  buildUserPrompt,
} from "./prompt";

const MAX_INPUT_CHARS = 12_000;
const REQUEST_TIMEOUT_MS = 20_000;

const rawSummarySchema = z.object({
  title: z.string().trim().min(1).max(80),
  summary: z.string().trim().min(1).max(500),
  criteria: z.array(z.string().trim().min(1).max(300)).min(1).max(3),
  priority: taskPrioritySchema.optional(),
  category: z.string().trim().min(1).max(40).optional(),
  missingInfo: z.array(z.string().trim().min(1).max(200)).max(2).optional(),
});

const rawResponseSchema = z.object({
  requests: z.array(rawSummarySchema).min(1).max(5),
});

type RawResponse = z.infer<typeof rawResponseSchema>;

interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

interface ChatCompletionResponse {
  choices?: Array<{ message?: { content?: string } }>;
}

export interface SummarizerProviderInfo {
  name: string;
  model: string;
}

export interface SummarizerStatus {
  providers: SummarizerProviderInfo[];
  lastUsed: (SummarizerProviderInfo & { at: Date }) | null;
}

export interface RequestSummarizer {
  summarize(text: string): Promise<AiSummary[]>;
  status?(): SummarizerStatus;
}

export interface SummarizerOptions {
  apiKey: string;
  model: string;
  baseUrl: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  extraHeaders?: Record<string, string>;
  jsonMode?: boolean;
}

export class OpenAiCompatibleSummarizer implements RequestSummarizer {
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(private readonly options: SummarizerOptions) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;
  }

  async summarize(text: string): Promise<AiSummary[]> {
    const conversation = text.slice(-MAX_INPUT_CHARS);
    const messages: ChatMessage[] = [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: buildUserPrompt(conversation) },
    ];

    const first = await this.request(messages);

    try {
      return this.parse(first);
    } catch (error) {
      if (!(error instanceof AiError) || error.code !== "INVALID_OUTPUT") {
        throw error;
      }

      const repaired = await this.request([
        ...messages,
        { role: "assistant", content: first },
        { role: "user", content: buildRepairPrompt(error.message) },
      ]);

      try {
        return this.parse(repaired);
      } catch (repairError) {
        throw new AiError(
          "INVALID_OUTPUT",
          "La IA no devolvió un resumen válido tras el reintento",
          repairError,
        );
      }
    }
  }

  private async request(messages: ChatMessage[]): Promise<string> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await this.fetchImpl(
        `${this.options.baseUrl.replace(/\/$/, "")}/chat/completions`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${this.options.apiKey}`,
            ...this.options.extraHeaders,
          },
          body: JSON.stringify({
            model: this.options.model,
            temperature: 0.2,
            ...(this.options.jsonMode === false
              ? {}
              : { response_format: { type: "json_object" } }),
            messages,
          }),
          signal: controller.signal,
        },
      );

      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          throw new AiError("UNAUTHORIZED", "El proveedor rechazó la clave de IA");
        }
        if (response.status === 429) {
          throw new AiError("RATE_LIMIT", "El proveedor limitó la frecuencia");
        }
        throw new AiError(
          "HTTP_ERROR",
          `El proveedor respondió con estado ${response.status}`,
        );
      }

      const data = (await response.json()) as ChatCompletionResponse;
      const content = data.choices?.[0]?.message?.content?.trim();

      if (!content) {
        throw new AiError("EMPTY_RESPONSE", "El proveedor devolvió una respuesta vacía");
      }

      return content;
    } catch (error) {
      if (error instanceof AiError) {
        throw error;
      }
      if (error instanceof Error && error.name === "AbortError") {
        throw new AiError("TIMEOUT", "El proveedor superó el tiempo máximo");
      }
      throw new AiError("HTTP_ERROR", "No se pudo contactar con el proveedor", error);
    } finally {
      clearTimeout(timeout);
    }
  }

  private parse(content: string): AiSummary[] {
    const normalized = content
      .replace(/^```(?:json)?/i, "")
      .replace(/```$/, "")
      .trim();
    const start = normalized.indexOf("{");
    const end = normalized.lastIndexOf("}");

    if (start === -1 || end === -1 || end <= start) {
      throw new AiError("INVALID_OUTPUT", "La respuesta no contiene JSON");
    }

    let raw: RawResponse;
    try {
      raw = rawResponseSchema.parse(JSON.parse(normalized.slice(start, end + 1)));
    } catch (error) {
      throw new AiError("INVALID_OUTPUT", describeInvalid(error), error);
    }

    return raw.requests.map((item) => {
      const missingInfo = [...(item.missingInfo ?? [])];

      if (!item.priority) {
        missingInfo.push("¿Qué prioridad tiene esta petición?");
      }
      if (!item.category) {
        missingInfo.push("¿En qué categoría la clasificamos?");
      }

      return aiSummarySchema.parse({
        title: item.title,
        summary: item.summary,
        criteria: item.criteria,
        priority: item.priority ?? "medium",
        category: item.category ?? "other",
        missingInfo: missingInfo.slice(0, 2),
      });
    });
  }
}

function describeInvalid(error: unknown): string {
  if (error instanceof z.ZodError) {
    return error.issues
      .map((issue) => `${issue.path.join(".") || "respuesta"}: ${issue.message}`)
      .join("; ");
  }
  return "JSON inválido";
}
