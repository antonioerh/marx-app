-- Catálogo de ativos negociáveis na carteira simulada.
-- Tickers e preços são fictícios (não são cotações reais). Valores em centavos.
-- INSERT OR IGNORE: rodar de novo não altera ativos nem preços já cadastrados.
INSERT OR IGNORE INTO assets (ticker, name, reference_price_cents)
VALUES ('ATIVOA', 'Ativo A (fictício)', 2400),
       ('ATIVOB', 'Ativo B (fictício)', 3500),
       ('ATIVOC', 'Ativo C (fictício)', 1250),
       ('ATIVOD', 'Ativo D (fictício)', 5890),
       ('ATIVOE', 'Ativo E (fictício)', 875);
