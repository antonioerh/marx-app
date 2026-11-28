/**
 * Guarda o token da sessão. Fica no localStorage para sobreviver a recarregar a página;
 * todo acesso é protegido porque o armazenamento pode estar bloqueado (aba anônima, SSR).
 */
const STORAGE_KEY = "marx.session";
const listeners = new Set<() => void>();

let memoryToken: string | null = null;

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function getToken(): string | null {
  if (memoryToken) return memoryToken;
  try {
    memoryToken = storage()?.getItem(STORAGE_KEY) ?? null;
  } catch {
    memoryToken = null;
  }
  return memoryToken;
}

export function setToken(token: string | null): void {
  memoryToken = token;
  try {
    if (token) storage()?.setItem(STORAGE_KEY, token);
    else storage()?.removeItem(STORAGE_KEY);
  } catch {
    // Sem armazenamento: a sessão dura só enquanto a aba estiver aberta.
  }
  listeners.forEach((listener) => listener());
}

/** Avisa quando o token muda (login, logout, sessão expirada). */
export function subscribeToken(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
