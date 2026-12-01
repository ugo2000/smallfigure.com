-- 战绩表（D1 全局， Worker 与 Pages 共用同一数据库）
CREATE TABLE IF NOT EXISTS arena_stats (
  user_id       INTEGER PRIMARY KEY,
  wins          INTEGER NOT NULL DEFAULT 0,
  losses        INTEGER NOT NULL DEFAULT 0,
  rank_points   INTEGER NOT NULL DEFAULT 1000,
  matches       INTEGER NOT NULL DEFAULT 0,
  last_played_at TEXT,
  updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS arena_matches (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  room_code     TEXT,
  p1_id         INTEGER NOT NULL,
  p2_id         INTEGER NOT NULL,
  p1_char       TEXT,
  p2_char       TEXT,
  winner        INTEGER NOT NULL,
  rounds        INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_arena_matches_p1 ON arena_matches(p1_id);
CREATE INDEX IF NOT EXISTS idx_arena_matches_p2 ON arena_matches(p2_id);
