/**
 * Reporta erros de renderização capturados pelo error boundary da raiz.
 * Dentro do editor da Lovable a página roda num iframe; nesse caso o erro é
 * enviado ao editor via postMessage. Fora dele, só registra no console.
 */
type ErrorContext = Record<string, unknown>;

function serialize(error: unknown) {
  if (error instanceof Error) {
    return { name: error.name, message: error.message, stack: error.stack };
  }
  return { name: "UnknownError", message: String(error) };
}

export function reportLovableError(error: unknown, context: ErrorContext = {}): void {
  if (typeof window === "undefined") return;

  const payload = { type: "lovable:runtime-error", error: serialize(error), context };

  try {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage(payload, "*");
    }
  } catch {
    // Nunca deixar o reporte de erro quebrar a interface.
  }

  if (import.meta.env.DEV) {
    console.error("[error-boundary]", payload);
  }
}
