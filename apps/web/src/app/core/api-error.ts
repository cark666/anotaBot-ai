import { HttpErrorResponse } from "@angular/common/http";

interface ApiErrorBody {
  error?: {
    message?: string;
    details?: Array<{ path: string; message: string }>;
  };
}

export function errorMessage(error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    const body = error.error as ApiErrorBody | null;
    const detail = body?.error?.details?.[0];

    if (detail) {
      return detail.path ? `${detail.path}: ${detail.message}` : detail.message;
    }

    if (body?.error?.message) {
      return body.error.message;
    }

    if (error.status === 429) {
      return "Demasiados intentos. Espera unos minutos.";
    }

    return "No se pudo completar la operación.";
  }

  return "Error inesperado. Inténtalo de nuevo.";
}
