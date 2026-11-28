import { request } from "./client";

export type Health = { status: "ok" };

/** GET /health: confirma que o backend está no ar. */
export function getHealth(signal?: AbortSignal) {
  return request<Health>("/health", signal ? { signal } : {});
}
