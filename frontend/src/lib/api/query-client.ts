import { QueryClient } from "@tanstack/react-query";
import { ApiError } from "./client";

/** Erros 4xx são definitivos (dado inválido, sem sessão); repetir só atrasa a mensagem. */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) return false;
  return failureCount < 2;
}

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: shouldRetry, refetchOnWindowFocus: false },
      mutations: { retry: false },
    },
  });
}
