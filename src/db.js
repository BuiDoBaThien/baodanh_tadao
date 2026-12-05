import { DatabaseSync } from 'node:sqlite';
import { STATUS } from './core/status.js';

const DEFAULT_SETTINGS = { tz: 'Asia/Ho_Chi_Minh', channelId: null, managerRoles: [], everyoneCreates: false, reminders: [30, 15], dm: true, defaultTemplate: null, allowedRoles: [], hiddenTemplates: [] };
// Sự kiện lưu từ bản cũ chưa có các trường này.
const EVENT_DEFAULTS = {
  statuses: Object.entries(STATUS).map(([key, v]) => ({ key, ...v })), color: '#22b8cf', image: null, leaderId: null, leaderName: null,
  allowedRoles: [], deniedRoles: [], discordEvent: false, voiceId: null, scheduledId: null, seriesId: null, postAt: null, closedAt: null,
};

export function openDb(path) {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 3000;
    CREATE TABLE IF NOT EXISTS guilds (id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, status TEXT NOT NULL, start INTEGER NOT NULL,
      message_id TEXT, data TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS events_by_guild ON events (guild_id, status, start);
    CREATE INDEX IF NOT EXISTS events_by_message ON events (message_id);
    CREATE TABLE IF NOT EXISTS signups (
      event_id INTEGER NOT NULL, user_id TEXT NOT NULL, name TEXT NOT NULL, role_id TEXT, class TEXT,
      status TEXT NOT NULL, note TEXT, joined_at INTEGER NOT NULL, PRIMARY KEY (event_id, user_id));
    CREATE TABLE IF NOT EXISTS prefs (guild_id TEXT, user_id TEXT, role_name TEXT, class TEXT, PRIMARY KEY (guild_id, user_id, role_name));
    CREATE TABLE IF NOT EXISTS drafts (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, updated INTEGER NOT NULL, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS series (id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, active INTEGER NOT NULL, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS templates (id TEXT PRIMARY KEY, guild_id TEXT NOT NULL, name TEXT NOT NULL, data TEXT NOT NULL);
  `);
  const cache = new Map();
  const q = (sql) => {
    if (!cache.has(sql)) cache.set(sql, db.prepare(sql));
    return cache.get(sql);
  };
  const toEvent = (row) => row && { ...EVENT_DEFAULTS, ...JSON.parse(row.data), id: row.id, guildId: row.guild_id, status: row.status, start: row.start, messageId: row.message_id };
  const split = ({ id, guildId, status, start, messageId, ...data }) => [guildId, status, start, messageId ?? null, JSON.stringify(data)];
  let lastJoin = 0;

  const api = {
    close: () => db.close(),
    tx(fn) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const r = fn();
        db.exec('COMMIT');
        return r;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },

    settings(guildId) {
      const row = q('SELECT data FROM guilds WHERE id = ?').get(guildId);
      return { ...DEFAULT_SETTINGS, ...(row ? JSON.parse(row.data) : {}) };
    },
    saveSettings(guildId, patch) {
      const s = { ...api.settings(guildId), ...patch };
      q('INSERT INTO guilds (id, data) VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET data = excluded.data').run(guildId, JSON.stringify(s));
      return s;
    },

    event: (id) => toEvent(q('SELECT * FROM events WHERE id = ?').get(Number(id))),
    eventByMessage: (mid) => toEvent(q('SELECT * FROM events WHERE message_id = ?').get(mid)),
    openEvents: () => q("SELECT * FROM events WHERE status = 'open'").all().map(toEvent),
    upcoming: (guildId, limit = 25) => q("SELECT * FROM events WHERE guild_id = ? AND status = 'open' ORDER BY start LIMIT ?").all(guildId, limit).map(toEvent),
    past: (guildId) => q("SELECT * FROM events WHERE guild_id = ? AND status != 'open' ORDER BY start DESC LIMIT 300").all(guildId).map(toEvent),
    createEvent(e) {
      const r = q('INSERT INTO events (guild_id, status, start, message_id, data) VALUES (?, ?, ?, ?, ?)').run(...split(e));
      return api.event(r.lastInsertRowid);
    },
    updateEvent(id, patch) {
      const e = api.event(id);
      if (!e) return null;
      q('UPDATE events SET guild_id = ?, status = ?, start = ?, message_id = ?, data = ? WHERE id = ?').run(...split({ ...e, ...patch }), Number(id));
      return api.event(id);
    },
    deleteEvent(id) {
      q('DELETE FROM signups WHERE event_id = ?').run(Number(id));
      q('DELETE FROM events WHERE id = ?').run(Number(id));
    },

    between: (guildId, from, to) => q("SELECT * FROM events WHERE guild_id = ? AND start >= ? AND start < ? AND status != 'cancelled' ORDER BY start").all(guildId, from, to).map(toEvent),
    recent: (guildId, limit) => q("SELECT * FROM events WHERE guild_id = ? AND status != 'cancelled' ORDER BY start DESC LIMIT ?").all(guildId, limit).map(toEvent),

    series(id) {
      const r = q('SELECT * FROM series WHERE id = ?').get(Number(id));
      return r ? { ...JSON.parse(r.data), id: r.id, guildId: r.guild_id, active: Boolean(r.active) } : null;
    },
    allSeries: (guildId) => q('SELECT id FROM series WHERE guild_id = ? ORDER BY id').all(guildId).map((r) => api.series(r.id)),
    activeSeries: () => q('SELECT id FROM series WHERE active = 1').all().map((r) => api.series(r.id)),
    createSeries({ guildId, active, ...data }) {
      return api.series(q('INSERT INTO series (guild_id, active, data) VALUES (?, ?, ?)').run(guildId, Number(active), JSON.stringify(data)).lastInsertRowid);
    },
    updateSeries(sid, patch) {
      const { id, guildId, active, ...data } = { ...api.series(sid), ...patch };
      q('UPDATE series SET active = ?, data = ? WHERE id = ?').run(Number(active), JSON.stringify(data), id);
      return api.series(sid);
    },
    deleteSeries: (id) => q('DELETE FROM series WHERE id = ?').run(Number(id)),

    signups: (eventId) => q('SELECT * FROM signups WHERE event_id = ? ORDER BY joined_at').all(Number(eventId)).map((r) => ({ ...r })),
    signup(eventId, userId) {
      const r = q('SELECT * FROM signups WHERE event_id = ? AND user_id = ?').get(Number(eventId), userId);
      return r ? { ...r } : null;
    },
    putSignup(s) {
      q(`INSERT INTO signups (event_id, user_id, name, role_id, class, status, note, joined_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (event_id, user_id) DO UPDATE SET name = excluded.name, role_id = excluded.role_id, class = excluded.class,
         status = excluded.status, note = excluded.note, joined_at = excluded.joined_at`)
        .run(s.event_id, s.user_id, s.name, s.role_id ?? null, s.class ?? null, s.status, s.note ?? null, s.joined_at);
    },
    removeSignup: (eventId, userId) => q('DELETE FROM signups WHERE event_id = ? AND user_id = ?').run(Number(eventId), userId),
    joinStamp: () => (lastJoin = Math.max(Date.now(), lastJoin + 1)),

    pref: (g, u, role) => q('SELECT class FROM prefs WHERE guild_id = ? AND user_id = ? AND role_name = ?').get(g, u, role)?.class ?? null,
    setPref: (g, u, role, cls) =>
      q('INSERT INTO prefs VALUES (?, ?, ?, ?) ON CONFLICT (guild_id, user_id, role_name) DO UPDATE SET class = excluded.class').run(g, u, role, cls),

    draft(id) {
      const r = q('SELECT * FROM drafts WHERE id = ?').get(id);
      return r ? { ...JSON.parse(r.data), id: r.id, userId: r.user_id } : null;
    },
    saveDraft({ id, userId, ...data }) {
      q(`INSERT INTO drafts (id, user_id, updated, data) VALUES (?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET updated = excluded.updated, data = excluded.data`).run(id, userId, Date.now(), JSON.stringify(data));
    },
    /** true nếu chính lời gọi này xoá được bản nháp (chống bấm Đăng hai lần). */
    takeDraft: (id) => q('DELETE FROM drafts WHERE id = ?').run(id).changes > 0,
    cleanDrafts: () => q('DELETE FROM drafts WHERE updated < ?').run(Date.now() - 2 * 86400_000),

    templates: (guildId) => q('SELECT * FROM templates WHERE guild_id = ? ORDER BY name').all(guildId).map((r) => ({ ...JSON.parse(r.data), id: r.id, name: r.name, custom: true })),
    addTemplate: (guildId, id, name, data) => q('INSERT INTO templates VALUES (?, ?, ?, ?)').run(id, guildId, name, JSON.stringify(data)),
    updateTemplate: (guildId, id, name, data) => q('UPDATE templates SET name = ?, data = ? WHERE guild_id = ? AND id = ?').run(name, JSON.stringify(data), guildId, id).changes > 0,
    removeTemplate: (guildId, id) => q('DELETE FROM templates WHERE guild_id = ? AND id = ?').run(guildId, id),
  };
  return api;
}
