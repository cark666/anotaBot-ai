import type { AiSummary } from "@anotabot/shared";
import { AiError } from "./errors";
import type {
  RequestSummarizer,
  SummarizerProviderInfo,
  SummarizerStatus,
} from "./summarizer";

export interface SummarizerProvider {
  name: string;
  model: string;
  summarizer: RequestSummarizer;
}

export interface FallbackLogger {
  info(message: string): void;
  error(message: string, error?: unknown): void;
}

export interface FallbackSummarizerOptions {
  logger?: FallbackLogger;
}

export class FallbackSummarizer implements RequestSummarizer {
  private lastUsed: (SummarizerProviderInfo & { at: Date }) | null = null;

  constructor(
    private readonly providers: SummarizerProvider[],
    private readonly options: FallbackSummarizerOptions = {},
  ) {}

  status(): SummarizerStatus {
    return {
      providers: this.providers.map(({ name, model }) => ({ name, model })),
      lastUsed: this.lastUsed ? { ...this.lastUsed } : null,
    };
  }

  async summarize(text: string): Promise<AiSummary[]> {
    if (this.providers.length === 0) {
      throw new AiError(
        "MISSING_API_KEY",
        "No hay ningún proveedor de IA configurado",
      );
    }

    const failures: string[] = [];

    for (const provider of this.providers) {
      try {
        const summaries = await provider.summarizer.summarize(text);
        this.lastUsed = {
          name: provider.name,
          model: provider.model,
          at: new Date(),
        };
        this.options.logger?.info(
          `Resumen generado con ${provider.name} (${provider.model})`,
        );
        return summaries;
      } catch (error) {
        const code = error instanceof AiError ? error.code : "UNKNOWN";
        failures.push(`${provider.name}: ${code}`);
        this.options.logger?.error(
          `El proveedor ${provider.name} falló (${code})`,
          error,
        );
      }
    }

    throw new AiError(
      "ALL_PROVIDERS_FAILED",
      `Ningún proveedor de IA pudo generar el resumen (${failures.join(", ")})`,
    );
  }
}
