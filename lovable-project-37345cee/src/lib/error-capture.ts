/**
 * Guarda o último erro não tratado do servidor para que `server.ts` consiga
 * registrar a causa real quando o h3 transforma a exceção num 500 genérico.
 * Importado por efeito colateral (`import "./lib/error-capture"`), então os
 * listeners são registrados uma única vez, ao carregar o módulo.
 */
let lastCapturedError: unknown;

function capture(error: unknown) {
  lastCapturedError = error;
}

type ProcessLike = {
  on?: (event: string, listener: (error: unknown) => void) => void;
};

const proc = (globalThis as { process?: ProcessLike }).process;
const registeredKey = Symbol.for("marx.error-capture.registered");
const registry = globalThis as Record<symbol, boolean>;

if (proc?.on && !registry[registeredKey]) {
  registry[registeredKey] = true;
  proc.on("uncaughtException", capture);
  proc.on("unhandledRejection", capture);
}

/** Retorna o último erro capturado e limpa o registro. */
export function consumeLastCapturedError(): unknown {
  const error = lastCapturedError;
  lastCapturedError = undefined;
  return error;
}
