import { API_URL } from "./config";
import { getToken } from "./session";

/** Status usado quando não houve resposta HTTP (backend desligado, rede fora, CORS). */
export const NETWORK_ERROR_STATUS = 0;

/** Erro único da camada de API: a interface só precisa tratar este formato. */
export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = "ApiError";
  }

  /** 401: sessão ausente, expirada ou inválida. */
  get isUnauthorized() {
    return this.status === 401;
  }

  /** Falha de conexão, sem resposta do servidor. */
  get isNetworkError() {
    return this.status === NETWORK_ERROR_STATUS;
  }
}

const FALLBACK_MESSAGES: Record<number, string> = {
  400: "Requisição inválida.",
  401: "Sua sessão expirou. Entre novamente.",
  403: "Acesso negado.",
  404: "Recurso não encontrado.",
  409: "A operação não pôde ser concluída.",
  429: "Muitas requisições. Tente novamente em instantes.",
};

/** Mensagem segura para mostrar na tela, para qualquer erro lançado. */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return "Algo deu errado. Tente novamente.";
}

type RequestOptions = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** Objeto enviado como JSON no corpo. */
  body?: unknown;
  signal?: AbortSignal;
};

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const data: unknown = await response.json();
    if (data && typeof data === "object" && "error" in data) {
      const message = (data as { error: unknown }).error;
      if (typeof message === "string" && message.trim()) return message;
    }
  } catch {
    // Corpo vazio ou não-JSON: usa a mensagem padrão do status.
  }
  return (
    FALLBACK_MESSAGES[response.status] ??
    (response.status >= 500
      ? "O servidor está com problemas. Tente novamente."
      : "Erro inesperado.")
  );
}

/**
 * Único ponto do frontend que chama `fetch` para o backend.
 * Monta a URL, envia JSON e o token da sessão e transforma qualquer falha em `ApiError`.
 */
export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = "GET", body, signal } = options;
  const headers: Record<string, string> = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const token = getToken();
  if (token) headers["Authorization"] = `Bearer ${token}`;

  const url = `${API_URL}${path.startsWith("/") ? path : `/${path}`}`;
  const init: RequestInit = { method, headers };
  if (body !== undefined) init.body = JSON.stringify(body);
  if (signal) init.signal = signal;

  let response: Response;
  try {
    response = await fetch(url, init);
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError(
      NETWORK_ERROR_STATUS,
      "Não foi possível conectar ao servidor. Verifique se o backend está rodando.",
    );
  }

  if (!response.ok) throw new ApiError(response.status, await readErrorMessage(response));
  if (response.status === 204) return undefined as T;

  try {
    return (await response.json()) as T;
  } catch {
    throw new ApiError(response.status, "O servidor retornou uma resposta inválida.");
  }
}
