/**
 * Instituições onde o usuário distribui o saldo da carteira simulada.
 * O código curto é o que fica gravado no banco e trafega na API.
 */
const INSTITUTIONS = Object.freeze([
  Object.freeze({ code: "XP", name: "XP Investimentos" }),
  Object.freeze({ code: "NU", name: "Nubank" }),
  Object.freeze({ code: "MP", name: "Mercado Pago" }),
]);

const DEFAULT_INSTITUTION = "XP";
const CODES = new Set(INSTITUTIONS.map((item) => item.code));

function institutionError(message) {
  return Object.assign(new Error(message), { status: 400 });
}

/** Lê o código da instituição; ausente vira a instituição padrão (compatibilidade). */
function readInstitution(value) {
  if (value === undefined || value === null) return DEFAULT_INSTITUTION;
  const code = typeof value === "string" ? value.trim().toUpperCase() : "";
  if (!CODES.has(code)) {
    throw institutionError(`institution deve ser uma destas: ${[...CODES].join(", ")}.`);
  }
  return code;
}

function institutionName(code) {
  return INSTITUTIONS.find((item) => item.code === code)?.name ?? code;
}

module.exports = { DEFAULT_INSTITUTION, INSTITUTIONS, institutionName, readInstitution };
