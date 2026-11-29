import { request } from "./client";

export type User = { id: string; username: string };
export type Credentials = { username: string; password: string };
export type AuthResponse = { token: string; user: User };

/** POST /api/auth/login */
export function login(credentials: Credentials) {
  return request<AuthResponse>("/api/auth/login", { method: "POST", body: credentials });
}

/** POST /api/auth/register: cria a conta, a carteira simulada e já abre a sessão. */
export function register(credentials: Credentials) {
  return request<AuthResponse>("/api/auth/register", { method: "POST", body: credentials });
}

/** POST /api/auth/logout: invalida o token atual no servidor. */
export function logout() {
  return request<void>("/api/auth/logout", { method: "POST" });
}

/** GET /api/auth/me: confirma que o token guardado ainda é válido. */
export function getMe(signal?: AbortSignal) {
  return request<{ user: User }>("/api/auth/me", signal ? { signal } : {});
}

/** Regras iguais às do backend, para avisar antes de enviar. */
export function deleteAccount(password: string) {
  return request<void>("/api/auth/me", { method: "DELETE", body: { password } });
}

export const USERNAME_PATTERN = /^[A-Za-z0-9_.-]{3,32}$/;
export const MIN_PASSWORD_LENGTH = 8;
