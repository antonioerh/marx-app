const demoAssets = Object.freeze({
  DEMOALTA1: { name: "Exemplo em alta", buyPriceCents: 2_000, priceCents: 2_500, dailyPercent: 2 },
  DEMOBAIXA1: { name: "Exemplo em baixa", buyPriceCents: 2_400, priceCents: 2_000, dailyPercent: -1.5 },
  DEMOCDB1: { name: "CDB didático (sem juros)", priceCents: 100, dailyPercent: null },
});

async function pitchQuotes(url) {
  return Response.json({
    results: (url.searchParams.get("symbols") || "").split(",").flatMap((symbol) => {
      if (!Object.hasOwn(demoAssets, symbol)) return [];
      const asset = demoAssets[symbol];
      return [{ symbol, data: {
        shortName: asset.name,
        regularMarketPrice: asset.priceCents / 100,
        regularMarketChangePercent: asset.dailyPercent,
      } }];
    }),
  });
}

function installPitchAssets(db) {
  const add = db.prepare("INSERT OR IGNORE INTO assets (ticker, name, reference_price_cents) VALUES (?, ?, ?)");
  for (const [ticker, asset] of Object.entries(demoAssets)) add.run(ticker, asset.name, asset.priceCents);
}

module.exports = { demoAssets, pitchQuotes, installPitchAssets };
