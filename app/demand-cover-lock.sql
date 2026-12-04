BEGIN;
-- Demands covered by a stock reading (without the estimated production) and the convoys on their way: they stay
-- locked until closed, even when a later reading shows the stock spent (normally on the demand's own work).
-- The lock no longer holds once the remainder goes above the one recorded here, a convoy of the demand is cancelled
-- or the demand is validated again (script-convoy-stock.php).
CREATE TABLE IF NOT EXISTS demandes_verrous (
 iddemande bigint PRIMARY KEY REFERENCES demandes_convois(id) ON DELETE CASCADE,
 depuis timestamptz NOT NULL DEFAULT now(),
 pommes_restant bigint NOT NULL CHECK(pommes_restant>=0),
 materiaux_restant bigint NOT NULL CHECK(materiaux_restant>=0)
);
COMMIT;
