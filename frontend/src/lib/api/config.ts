/** Endereço usado quando frontend/.env não define VITE_API_URL (backend local padrão). */
export const DEFAULT_API_URL = "http://127.0.0.1:3000";

/** Remove espaços e barras finais para que `${base}/rota` nunca gere `//rota`. */
export function normalizeBaseUrl(value: string | undefined): string {
  const trimmed = value?.trim() ?? "";
  return (trimmed || DEFAULT_API_URL).replace(/\/+$/, "");
}

/** Única leitura da URL da API no frontend; o resto do código importa esta constante. */
export const API_URL = normalizeBaseUrl(import.meta.env.VITE_API_URL);
