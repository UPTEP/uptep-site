BEGIN;
-- Constructions and research running in the game, read by UPTEP+ on Construction.php / Laboratoire.php.
CREATE TABLE IF NOT EXISTS game_works (
 player_id bigint NOT NULL CHECK(player_id>0),
 grp text NOT NULL CHECK(grp IN ('buildings','research')),
 work_key text NOT NULL CHECK(length(work_key) BETWEEN 1 AND 40),
 level integer NOT NULL CHECK(level BETWEEN 1 AND 999),
 ends_at timestamptz NOT NULL,
 user_id bigint REFERENCES users(id) ON DELETE SET NULL,
 seen_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(player_id,grp,work_key,level)
);
CREATE INDEX IF NOT EXISTS game_works_latest ON game_works(player_id,ends_at DESC);
ALTER TABLE game_works OWNER TO uptep;
COMMIT;
