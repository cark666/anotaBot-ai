import type { AiSummary } from "@anotabot/shared";
import { describe, expect, it, vi } from "vitest";
import { AiError } from "./errors";
import { FallbackSummarizer } from "./fallback";
import type { RequestSummarizer } from "./summarizer";

const summary: AiSummary = {
  title: "Cambiar el banner",
  summary: "Sustituir la imagen actual.",
  criteria: ["Se ve bien en móvil"],
  priority: "medium",
  category: "contenido",
  missingInfo: [],
};

function provider(name: string, implementation: RequestSummarizer["summarize"]) {
  return {
    name,
    model: "model-test",
    summarizer: { summarize: vi.fn(implementation) },
  };
}

describe("FallbackSummarizer", () => {
  it("usa el primer proveedor si responde", async () => {
    const first = provider("Groq", async () => [summary]);
    const second = provider("Gemini", async () => [summary]);
    const fallback = new FallbackSummarizer([first, second]);

    await expect(fallback.summarize("texto")).resolves.toEqual([summary]);
    expect(first.summarizer.summarize).toHaveBeenCalledTimes(1);
    expect(second.summarizer.summarize).not.toHaveBeenCalled();
  });

  it("pasa al siguiente proveedor ante un rate limit", async () => {
    const first = provider("Groq", async () => {
      throw new AiError("RATE_LIMIT", "límite");
    });
    const second = provider("OpenRouter", async () => [summary]);
    const fallback = new FallbackSummarizer([first, second]);

    await expect(fallback.summarize("texto")).resolves.toEqual([summary]);
    expect(first.summarizer.summarize).toHaveBeenCalledTimes(1);
    expect(second.summarizer.summarize).toHaveBeenCalledTimes(1);
  });

  it("pasa al siguiente ante timeout o salida inválida", async () => {
    const first = provider("Groq", async () => {
      throw new AiError("TIMEOUT", "timeout");
    });
    const second = provider("OpenRouter", async () => {
      throw new AiError("INVALID_OUTPUT", "json");
    });
    const third = provider("Gemini", async () => [summary]);
    const fallback = new FallbackSummarizer([first, second, third]);

    await expect(fallback.summarize("texto")).resolves.toEqual([summary]);
    expect(third.summarizer.summarize).toHaveBeenCalledTimes(1);
  });

  it("falla si todos los proveedores fallan", async () => {
    const fallback = new FallbackSummarizer([
      provider("Groq", async () => {
        throw new AiError("RATE_LIMIT", "límite");
      }),
      provider("Gemini", async () => {
        throw new AiError("UNAUTHORIZED", "clave");
      }),
    ]);

    await expect(fallback.summarize("texto")).rejects.toMatchObject({
      code: "ALL_PROVIDERS_FAILED",
    });
  });

  it("falla si no hay proveedores configurados", async () => {
    await expect(new FallbackSummarizer([]).summarize("texto")).rejects.toMatchObject({
      code: "MISSING_API_KEY",
    });
  });

  it("expone la cadena configurada y el último proveedor usado", async () => {
    const first = provider("Groq", async () => {
      throw new AiError("RATE_LIMIT", "límite");
    });
    const second = provider("Gemini", async () => [summary]);
    const fallback = new FallbackSummarizer([first, second]);

    expect(fallback.status().lastUsed).toBeNull();

    await fallback.summarize("texto");

    expect(fallback.status()).toMatchObject({
      providers: [
        { name: "Groq", model: "model-test" },
        { name: "Gemini", model: "model-test" },
      ],
      lastUsed: { name: "Gemini", model: "model-test" },
    });
  });
});
