import { DatabaseSync } from 'node:sqlite'
export function openStationDatabase(path) {
  const db = new DatabaseSync(path)
  try {
    db.exec(`
    PRAGMA busy_timeout = 3000;
    PRAGMA foreign_keys = ON;
    PRAGMA secure_delete = ON;
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    CREATE TABLE IF NOT EXISTS cloud_users (
      id TEXT PRIMARY KEY, account TEXT NOT NULL UNIQUE, display TEXT NOT NULL,
      salt TEXT NOT NULL, verifier TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS cloud_sessions (
      hashed TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES cloud_users(id), expires INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS cloud_expiry ON cloud_sessions(expires);
    CREATE INDEX IF NOT EXISTS cloud_owner ON cloud_sessions(owner);
    CREATE TABLE IF NOT EXISTS cloud_snapshots (
      owner TEXT NOT NULL REFERENCES cloud_users(id), id TEXT NOT NULL, name TEXT NOT NULL,
      version INTEGER NOT NULL, updated INTEGER NOT NULL, bytes INTEGER NOT NULL,
      raw TEXT NOT NULL, PRIMARY KEY(owner, id)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS cloud_identity ON cloud_snapshots(id);
    CREATE INDEX IF NOT EXISTS cloud_updated ON cloud_snapshots(owner,updated);
    CREATE TABLE IF NOT EXISTS cloud_devices (
      hashed TEXT PRIMARY KEY REFERENCES cloud_sessions(hashed) ON DELETE CASCADE,
      handle TEXT NOT NULL UNIQUE, device TEXT
    );
    INSERT OR IGNORE INTO cloud_devices(hashed,handle)
      SELECT hashed,lower(hex(randomblob(16))) FROM cloud_sessions;
    CREATE TABLE IF NOT EXISTS cloud_writers (
      id TEXT PRIMARY KEY REFERENCES cloud_snapshots(id) ON DELETE CASCADE, device TEXT
    );
    CREATE TABLE IF NOT EXISTS cloud_history (
      owner TEXT NOT NULL, id TEXT NOT NULL, version INTEGER NOT NULL, device TEXT,
      name TEXT NOT NULL, updated INTEGER NOT NULL, bytes INTEGER NOT NULL, raw TEXT NOT NULL,
      PRIMARY KEY(owner,id,version),
      FOREIGN KEY (owner,id) REFERENCES cloud_snapshots(owner,id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS cloud_history_owner ON cloud_history(owner);
    CREATE TABLE IF NOT EXISTS cloud_attempts (
      account TEXT NOT NULL, at INTEGER NOT NULL
    );`)

    return db
  } catch (error) {
    db.close()
    throw error
  }
}
