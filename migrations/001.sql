CREATE TABLE settings (
 id INTEGER PRIMARY KEY CHECK(id=1), body TEXT NOT NULL CHECK(json_valid(body)),
 password TEXT NOT NULL DEFAULT ''
);
CREATE TABLE subscriptions (
 id TEXT PRIMARY KEY, body TEXT NOT NULL CHECK(json_valid(body))
);
CREATE TABLE sessions (
 hash TEXT PRIMARY KEY, device TEXT NOT NULL, expires INTEGER NOT NULL
);
CREATE TABLE deliveries (
 event TEXT PRIMARY KEY, day TEXT NOT NULL, dismissed INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX recent_deliveries ON deliveries(day);
CREATE TABLE jobs (name TEXT PRIMARY KEY, day TEXT NOT NULL);
