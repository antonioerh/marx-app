const express = require("express");
const { createApp } = require("./server");
const { openTurso, assertDatabaseMode } = require("./db/turso");
const { pitchQuotes } = require("./pitch");
const { ensureInvestmentSchema } = require("./db/migrate");

let api;
const app = express();
app.use((req, res) => {
  if (!api) {
    let db;
    try {
      const pitch = process.env.MARX_PITCH_DEMO === "1";
      db = openTurso();
      assertDatabaseMode(db, pitch);
      ensureInvestmentSchema(db);
      api = createApp({
        database: db,
        allowLocalCors: false,
        allowRegistration: !pitch,
        allowDeletion: !pitch,
        exposePitchCatalog: pitch,
        ...(pitch ? { fetchImpl: pitchQuotes, token: "", baseUrl: "https://brapi.dev/api/" } : {}),
      });
    } catch {
      db?.close();
      res.statusCode = 503;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ error: "Banco Turso indisponível. Confira a configuração do backend." }));
      return;
    }
  }
  return api(req, res);
});
module.exports = app;
