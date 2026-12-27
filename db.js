const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const session = require('express-session');

const DATA_DIR = path.join(__dirname, '..', 'data');
const PHOTO_DIR = path.join(DATA_DIR, 'photos');
const PASS_DIR = path.join(DATA_DIR, 'passes');
for (const dir of [DATA_DIR, PHOTO_DIR, PASS_DIR]) fs.mkdirSync(dir, { recursive: true });

const db = new Database(path.join(DATA_DIR, 'registrations.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS registrations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  serial TEXT UNIQUE,
  token TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  mobile TEXT NOT NULL UNIQUE,
  city TEXT NOT NULL,
  photo_file TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_registrations_created ON registrations(created_at);

CREATE TABLE IF NOT EXISTS sessions (
  sid TEXT PRIMARY KEY,
  sess TEXT NOT NULL,
  expires INTEGER NOT NULL
);
`);

const formatSerial = (n) => `PW-${String(n).padStart(4, '0')}`;

const stmts = {
  insert: db.prepare(`INSERT INTO registrations (token, full_name, mobile, city, photo_file)
                      VALUES (@token, @full_name, @mobile, @city, @photo_file)`),
  setSerial: db.prepare(`UPDATE registrations SET serial = ? WHERE id = ?`),
  byId: db.prepare(`SELECT * FROM registrations WHERE id = ?`),
  byToken: db.prepare(`SELECT * FROM registrations WHERE token = ?`),
  byMobile: db.prepare(`SELECT id FROM registrations WHERE mobile = ?`),
  bySerial: db.prepare(`SELECT * FROM registrations WHERE serial = ?`),
  setStatus: db.prepare(`UPDATE registrations SET status = ? WHERE id = ?`),
  stats: db.prepare(`
    SELECT COUNT(*) AS total,
           COALESCE(SUM(status = 'active'), 0) AS active,
           COALESCE(SUM(status = 'revoked'), 0) AS revoked,
           COALESCE(SUM(date(created_at) = date('now')), 0) AS today
    FROM registrations`),
  exportAll: db.prepare(`SELECT serial, full_name, mobile, city, status, created_at
                         FROM registrations ORDER BY id`),
};

// Inserting and assigning the serial happen in one transaction, so serials stay
// sequential and unique even under concurrent registrations.
const createRegistration = db.transaction((data) => {
  const { lastInsertRowid } = stmts.insert.run(data);
  stmts.setSerial.run(formatSerial(lastInsertRowid), lastInsertRowid);
  return Number(lastInsertRowid);
});

function searchRegistrations({ q = '', limit = 25, offset = 0 }) {
  const clauses = [];
  const filterParams = {};
  const text = q.trim();

  if (text) {
    const like = `%${text.replace(/[\\%_]/g, '\\$&')}%`;
    clauses.push(`(full_name LIKE @like ESCAPE '\\' OR serial LIKE @like ESCAPE '\\' OR city LIKE @like ESCAPE '\\')`);
    filterParams.like = like;

    const digits = text.replace(/\D/g, '');
    if (digits.length >= 3) {
      const normalized = digits.startsWith('0') ? '92' + digits.slice(1) : digits;
      clauses.push(`REPLACE(mobile, '+', '') LIKE @phone`);
      filterParams.phone = `%${normalized}%`;
    }
  }

  const where = clauses.length ? `WHERE ${clauses.join(' OR ')}` : '';
  const rows = db.prepare(
    `SELECT id, serial, full_name, mobile, city, status, created_at
     FROM registrations ${where}
     ORDER BY id DESC LIMIT @limit OFFSET @offset`
  ).all({ ...filterParams, limit, offset });
  const { n } = db.prepare(`SELECT COUNT(*) AS n FROM registrations ${where}`).get(filterParams);
  return { rows, total: n };
}

class SqliteSessionStore extends session.Store {
  constructor() {
    super();
    this.getStmt = db.prepare('SELECT sess FROM sessions WHERE sid = ? AND expires > ?');
    this.setStmt = db.prepare(`INSERT INTO sessions (sid, sess, expires) VALUES (?, ?, ?)
                               ON CONFLICT(sid) DO UPDATE SET sess = excluded.sess, expires = excluded.expires`);
    this.delStmt = db.prepare('DELETE FROM sessions WHERE sid = ?');
    this.purgeStmt = db.prepare('DELETE FROM sessions WHERE expires <= ?');
  }
  get(sid, cb) {
    try {
      const row = this.getStmt.get(sid, Date.now());
      cb(null, row ? JSON.parse(row.sess) : null);
    } catch (err) { cb(err); }
  }
  set(sid, sess, cb) {
    try {
      const expires = sess.cookie && sess.cookie.expires
        ? new Date(sess.cookie.expires).getTime()
        : Date.now() + 8 * 60 * 60 * 1000;
      this.setStmt.run(sid, JSON.stringify(sess), expires);
      this.purgeStmt.run(Date.now());
      if (cb) cb(null);
    } catch (err) { if (cb) cb(err); }
  }
  destroy(sid, cb) {
    try {
      this.delStmt.run(sid);
      if (cb) cb(null);
    } catch (err) { if (cb) cb(err); }
  }
  touch(sid, sess, cb) { this.set(sid, sess, cb); }
}

module.exports = {
  db,
  DATA_DIR,
  PHOTO_DIR,
  PASS_DIR,
  formatSerial,
  createRegistration,
  searchRegistrations,
  stats: () => stmts.stats.get(),
  findById: (id) => stmts.byId.get(id),
  findByToken: (token) => stmts.byToken.get(token),
  findByMobile: (mobile) => stmts.byMobile.get(mobile),
  findBySerial: (serial) => stmts.bySerial.get(serial),
  setStatus: (id, status) => stmts.setStatus.run(status, id),
  exportAll: () => stmts.exportAll.all(),
  SqliteSessionStore,
};
