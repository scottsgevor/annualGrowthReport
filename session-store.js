const { Store } = require('express-session');

const DEFAULT_TTL = 1000 * 60 * 60 * 24 * 7;
const HOUR = 1000 * 60 * 60;
const DAY = HOUR * 24;

class SQLiteSessionStore extends Store {
  constructor(db, options = {}) {
    super();
    this.ttl = options.ttl || DEFAULT_TTL;
    // 绝对过期：滑动续期只能延长 expire，不能突破 created_at + absolute
    this.absolute = { admin: 12 * HOUR, student: 7 * DAY, ...(options.absolute || {}) };
    this.getStmt = db.prepare('SELECT sess, expire, created_at FROM sessions WHERE sid = ?');
    this.saveStmt = db.prepare(`
      INSERT INTO sessions (sid, sess, expire, created_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(sid) DO UPDATE SET sess = excluded.sess, expire = excluded.expire
    `);
    this.touchStmt = db.prepare('UPDATE sessions SET expire = MIN(?, COALESCE(created_at, ?) + ?) WHERE sid = ?');
    this.backfillStmt = db.prepare('UPDATE sessions SET created_at = ? WHERE sid = ? AND created_at IS NULL');
    this.destroyStmt = db.prepare('DELETE FROM sessions WHERE sid = ?');
    this.cleanupStmt = db.prepare('DELETE FROM sessions WHERE expire < ?');

    this.timer = setInterval(() => this.cleanup(), 1000 * 60 * 30);
    this.timer.unref();
  }

  maxAgeOf(sess) {
    const maxAge = sess && sess.cookie && sess.cookie.maxAge;
    return typeof maxAge === 'number' ? maxAge : this.ttl;
  }

  absoluteFor(sess) {
    if (sess && sess.admin) return this.absolute.admin;
    return this.absolute.student;
  }

  expiryOf(sess, createdAt = Date.now()) {
    const now = Date.now();
    return Math.min(now + this.maxAgeOf(sess), createdAt + this.absoluteFor(sess));
  }

  get(sid, callback) {
    try {
      const row = this.getStmt.get(sid);
      if (!row) return callback(null, null);
      const now = Date.now();
      let sess;
      try {
        sess = JSON.parse(row.sess);
      } catch {
        this.destroyStmt.run(sid);
        return callback(null, null);
      }
      let createdAt = row.created_at;
      if (!createdAt) {
        // 老库没有创建时间：从本次访问起算，避免把仍在使用的会话误判为过期
        createdAt = now;
        this.backfillStmt.run(createdAt, sid);
      }
      if (now - createdAt > this.absoluteFor(sess) || row.expire < now) {
        this.destroyStmt.run(sid);
        return callback(null, null);
      }
      callback(null, sess);
    } catch (err) {
      callback(err);
    }
  }

  set(sid, sess, callback) {
    try {
      const now = Date.now();
      this.saveStmt.run(sid, JSON.stringify(sess), this.expiryOf(sess, now), now);
      callback(null);
    } catch (err) {
      callback(err);
    }
  }

  touch(sid, sess, callback) {
    try {
      const now = Date.now();
      // 用 SQL 里的 created_at 计算绝对上限；UPSERT 保留首次创建时间
      this.touchStmt.run(now + this.maxAgeOf(sess), now, this.absoluteFor(sess), sid);
      callback(null);
    } catch (err) {
      callback(err);
    }
  }

  destroy(sid, callback) {
    try {
      this.destroyStmt.run(sid);
      callback(null);
    } catch (err) {
      callback(err);
    }
  }

  cleanup() {
    this.cleanupStmt.run(Date.now());
  }
}

module.exports = SQLiteSessionStore;
