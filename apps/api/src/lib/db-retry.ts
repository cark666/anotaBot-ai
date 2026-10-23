import { Prisma } from "@prisma/client";

const DEFAULT_ATTEMPTS = 3;

export function isDatabaseBusy(error: unknown): boolean {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2034"
  ) {
    return true;
  }

  const message = error instanceof Error ? error.message : "";
  return /database is locked|SQLITE_BUSY/i.test(message);
}

export async function withDbRetry<T>(
  operation: () => Promise<T>,
  attempts = DEFAULT_ATTEMPTS,
  sleep: (ms: number) => Promise<void> = (ms) =>
    new Promise<void>((resolve) => setTimeout(resolve, ms)),
): Promise<T> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;

      if (!isDatabaseBusy(error) || attempt === attempts) {
        throw error;
      }

      await sleep(50 * attempt);
    }
  }

  throw lastError;
}
