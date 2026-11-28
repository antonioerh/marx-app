import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, errorMessage, request } from "@/lib/api/client";
import { API_URL, DEFAULT_API_URL, normalizeBaseUrl } from "@/lib/api/config";
import { shouldRetry } from "@/lib/api/query-client";
import { getToken, setToken } from "@/lib/api/session";

const fetchMock = vi.fn<typeof fetch>();

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  setToken(null);
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

describe("configuração", () => {
  it("normaliza a URL base", () => {
    expect(normalizeBaseUrl(undefined)).toBe(DEFAULT_API_URL);
    expect(normalizeBaseUrl("   ")).toBe(DEFAULT_API_URL);
    expect(normalizeBaseUrl(" http://api.local:3000/// ")).toBe("http://api.local:3000");
  });
});

describe("request", () => {
  it("monta a URL, envia JSON e devolve o corpo", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(201, { ok: true }));
    const data = await request<{ ok: boolean }>("/api/x", { method: "POST", body: { a: 1 } });
    expect(data).toEqual({ ok: true });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`${API_URL}/api/x`);
    expect(init?.method).toBe("POST");
    expect(init?.body).toBe('{"a":1}');
    expect(init?.headers).toMatchObject({ "Content-Type": "application/json" });
  });

  it("envia o token da sessão quando existe", async () => {
    setToken("abc");
    fetchMock.mockResolvedValueOnce(jsonResponse(200, {}));
    await request("/api/me");
    expect(fetchMock.mock.calls[0]![1]?.headers).toMatchObject({ Authorization: "Bearer abc" });
    expect(getToken()).toBe("abc");
  });

  it("usa a mensagem { error } do backend em respostas de erro", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(409, { error: "Saldo insuficiente." }));
    const error = await request("/api/x").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 409, message: "Saldo insuficiente." });
  });

  it("não quebra quando o corpo de erro não é JSON", async () => {
    fetchMock.mockResolvedValueOnce(new Response("<html>bad gateway</html>", { status: 502 }));
    await expect(request("/api/x")).rejects.toMatchObject({
      status: 502,
      message: "O servidor está com problemas. Tente novamente.",
    });
  });

  it("transforma falha de rede em ApiError com status 0", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const error = await request("/health").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).isNetworkError).toBe(true);
    expect(errorMessage(error)).toMatch(/conectar ao servidor/);
  });

  it("aceita 204 sem corpo", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await expect(request("/api/auth/logout", { method: "POST" })).resolves.toBeUndefined();
  });
});

describe("repetição de consultas", () => {
  it("não repete erros 4xx e repete falhas temporárias até 2 vezes", () => {
    expect(shouldRetry(0, new ApiError(401, "x"))).toBe(false);
    expect(shouldRetry(0, new ApiError(0, "x"))).toBe(true);
    expect(shouldRetry(2, new ApiError(503, "x"))).toBe(false);
  });
});
