export const KHOJI_DATABASE_HOST = "khoji-db.internal";

const EXPORT_SQLITE = `
import json, select, sqlite3, sys

with sqlite3.connect('file:/tmp/khoji/downloads/bot_database.db?mode=rw', uri=True, timeout=2) as db:
    # Keep other writers out until the Durable Object commits and stops this instance.
    db.execute('BEGIN IMMEDIATE')
    rows = db.execute('SELECT user_id, username, joined_at, downloads_count FROM users ORDER BY user_id')
    print(json.dumps(rows.fetchall(), separators=(',', ':')), flush=True)
    if select.select([sys.stdin], [], [], 35)[0]:
        sys.stdin.read(1)
`;

export function initializeKhojiStorage(sql) {
  sql.exec(`CREATE TABLE IF NOT EXISTS khoji_users (
    user_id INTEGER PRIMARY KEY, username TEXT, joined_at TEXT, downloads_count INTEGER DEFAULT 0
  )`);
  sql.exec(`CREATE TABLE IF NOT EXISTS khoji_storage_state (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1), stage TEXT NOT NULL
  )`);
}

export function khojiStorageStage(sql) {
  return sql.exec("SELECT stage FROM khoji_storage_state WHERE singleton = 1").toArray()[0]?.stage;
}

export function setKhojiStorageStage(sql, stage) {
  sql.exec("INSERT OR REPLACE INTO khoji_storage_state (singleton, stage) VALUES (1, ?)", stage);
}

async function readExport(stdout) {
  const reader = stdout.pipeThrough(new TextDecoderStream()).getReader();
  let line = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) throw new Error("Khoji SQLite export ended before a snapshot was received");
      line += value;
      if (line.length > 4 * 1024 * 1024) throw new Error("Khoji SQLite export exceeds the migration limit");
      const end = line.indexOf("\n");
      if (end >= 0) return JSON.parse(line.slice(0, end));
    }
  } finally {
    reader.releaseLock();
  }
}

export async function migrateKhojiStorage(container, storage) {
  const signal = AbortSignal.timeout(24_000);
  const process = await container.exec(["python", "-u", "-c", EXPORT_SQLITE], {
    stdin: "pipe", stderr: "ignore", signal,
  });
  let stopped = false;
  try {
    const rows = await readExport(process.stdout);
    if (!Array.isArray(rows) || rows.some(row => !Array.isArray(row) || row.length !== 4 ||
      !Number.isSafeInteger(row[0]) || (row[3] !== null && !Number.isSafeInteger(row[3])))) {
      throw new Error("Invalid Khoji SQLite export");
    }
    const sql = storage.sql;
    storage.transactionSync(() => {
      sql.exec("DELETE FROM khoji_users");
      for (const [id, username, joinedAt, count] of rows) {
        sql.exec("INSERT INTO khoji_users VALUES (?, ?, ?, ?)", id, username, joinedAt, count);
      }
      setKhojiStorageStage(sql, "copied");
    });
    await storage.sync();
    signal.throwIfAborted();
    const stats = khojiStats(sql);
    console.log(`Khoji database saved before stopping the old container: ${stats.total_users} users, ${stats.total_downloads} downloads`);
    // If destruction fails, the next attempt will copy the live database again.
    await container.destroy();
    stopped = true;
  } finally {
    if (!stopped) process.kill();
  }
}

export function khojiStats(sql, { user_id, today } = {}) {
  if (today !== undefined) {
    return sql.exec(`SELECT COUNT(*) AS total_users, COALESCE(SUM(downloads_count), 0) AS total_downloads,
      COUNT(CASE WHEN joined_at = ? THEN 1 END) AS today_users FROM khoji_users`, today).one();
  }
  const totals = sql.exec(`SELECT COUNT(*) AS total_users,
    COALESCE(SUM(downloads_count), 0) AS total_downloads FROM khoji_users`).one();
  if (user_id === undefined) return totals;
  const user = sql.exec("SELECT downloads_count FROM khoji_users WHERE user_id = ?", user_id).toArray()[0];
  return { ...totals, user_downloads: user?.downloads_count ?? 0 };
}

export function handleKhojiDatabase(sql, operation, { user_id, username, today } = {}) {
  if (khojiStorageStage(sql) !== "ready") return { status: 503 };
  const hasUser = Number.isSafeInteger(user_id) && user_id !== 0;
  switch (operation) {
    case "/ready": return { status: 200 };
    case "/add-user":
      if (!hasUser || !/^\d{4}-\d{2}-\d{2}$/.test(today) ||
        (username !== null && typeof username !== "string")) return { status: 400 };
      sql.exec(`INSERT INTO khoji_users VALUES (?, ?, ?, 0) ON CONFLICT(user_id) DO UPDATE
        SET username = COALESCE(excluded.username, khoji_users.username)`, user_id, username, today);
      return { status: 200 };
    case "/increment-download":
      if (!hasUser) return { status: 400 };
      sql.exec("UPDATE khoji_users SET downloads_count = downloads_count + 1 WHERE user_id = ?", user_id);
      return { status: 200 };
    case "/user-stats":
      if (!hasUser) return { status: 400 };
      return { status: 200, result: khojiStats(sql, { user_id }) };
    case "/stats":
      if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) return { status: 400 };
      return { status: 200, result: khojiStats(sql, { today }) };
    default: return { status: 404 };
  }
}
