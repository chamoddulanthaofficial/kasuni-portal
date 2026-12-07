CREATE TABLE devices (
  id TEXT PRIMARY KEY,
  endpoint TEXT NOT NULL UNIQUE,
  subscription TEXT NOT NULL,
  weekday INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  time TEXT NOT NULL,
  timezone TEXT NOT NULL,
  last_test INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE deliveries (
  device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  occurrence TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (device_id, occurrence)
);
