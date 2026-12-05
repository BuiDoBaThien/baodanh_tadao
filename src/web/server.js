// Trang web. Đăng nhập bằng tài khoản Discord, hoặc bằng đường dẫn dùng một lần lấy từ lệnh /web.
// Mọi thành viên xem được; chỉ người có quyền Quản trị viên (Administrator) trên Discord mới thay đổi được.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { PermissionFlagsBits as P } from 'discord.js';
import { newId } from '../core/roles.js';
import { buildRoster, phaseOf } from '../core/roster.js';
import { allTemplates, deleteTemplate, restoreTemplates, templateRoles } from '../core/templates.js';
import { stripAccents } from '../core/time.js';
import { fromUnix } from '../core/time.js';
import { POSTABLE } from '../handlers/draft.js';
import { toCsv } from '../handlers/manage.js';
import { ZONES } from '../handlers/settings.js';
import { blankEvent, checkChannel, createAndPost, eventFields, saveEdit } from '../publish.js';
import { spawnNext } from '../scheduler.js';
import { CLOSES, DURATIONS, MAX_CLOSE, MAX_DURATION, REMINDERS } from '../ui/draft.js';
import { authorizeUrl, fetchProfile, inviteUrl } from './oauth.js';
import { readEvent, readReminders, readRepeat, readRoles, readSeries } from './validate.js';

const LOGIN_TTL = 10 * 60_000;
const SESSION_TTL = 12 * 3600_000;
const MEMBER_TTL = 30_000;
const MAX_BODY = 64 * 1024;
const MAX_UPLOAD = 400 * 1024;
const MAX_EMOJI = 256 * 1024;
/** Nhận diện ảnh theo vài byte đầu, không tin phần mở rộng hay loại khai báo. */
const IMAGE_TYPES = [[[0x89, 0x50, 0x4e, 0x47], 'png'], [[0xff, 0xd8, 0xff], 'jpg'], [[0x47, 0x49, 0x46, 0x38], 'gif'], [[0x52, 0x49, 0x46, 0x46], 'webp']];
const ATTENDANCE_EVENTS = 60;

const load = (name) => readFileSync(new URL(`./public/${name}`, import.meta.url));
const STATIC = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  ...Object.fromEntries(['app', 'util', 'form', 'pages'].map((n) => [`/${n}.js`, [`${n}.js`, 'text/javascript; charset=utf-8']])),
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/logo.webp': ['logo.webp', 'image/webp'],
  '/icon.png': ['icon.png', 'image/png'],
};
const HEADERS = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data: https:; form-action 'none'; base-uri 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store',
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const fail = (status, message) => { throw new HttpError(status, message); };

export function startWeb(ctx, { port, host, url, clientSecret, fetchFn }) {
  const { db, client, service, log } = ctx;
  const logins = new Map();
  const sessions = new Map();
  const members = new Map();
  const secret = clientSecret?.trim();
  const clientId = () => client.user.id;
  const redirectUri = () => `${web.url}/auth/callback`;
  const token = () => randomBytes(32).toString('base64url');

  function sweep(map) {
    for (const [k, v] of map) if (v.until < Date.now()) map.delete(k);
  }

  const web = {
    url: '',
    loginLink(userId, guildId) {
      sweep(logins);
      const t = token();
      logins.set(t, { userId, guildId, until: Date.now() + LOGIN_TTL });
      return `${web.url}/#t=${t}`;
    },
    close: () => new Promise((done) => {
      server.close(done);
      server.closeAllConnections();
    }),
  };

  /** Quyền luôn lấy mới từ Discord (nhớ tối đa 30 giây), nên gỡ quyền trên Discord là mất quyền trên web. */
  async function loadMember(guild, userId) {
    const key = `${guild.id}:${userId}`;
    const hit = members.get(key);
    if (hit && hit.until > Date.now()) return hit.member;
    sweep(members);
    const member = await guild.members.fetch({ user: userId, force: true }).catch((e) => {
      if (e.code === 10007 || e.code === 10013) return null; // không còn ở server
      throw e;
    });
    if (member) members.set(key, { member, until: Date.now() + MEMBER_TTL });
    return member;
  }

  const cookie = (req) => /(?:^|;\s*)sid=([\w-]{43})(?:;|$)/.exec(req.headers.cookie ?? '')?.[1];

  function getSession(req) {
    const s = sessions.get(cookie(req));
    if (!s || s.until < Date.now()) fail(401, 'Bạn chưa đăng nhập hoặc phiên đã hết hạn.');
    return s;
  }

  function openSession(data) {
    sweep(sessions);
    const sid = token();
    sessions.set(sid, { ...data, until: Date.now() + SESSION_TTL });
    return `sid=${sid}; Max-Age=${SESSION_TTL / 1000}; ${cookieFlags('/', 'Strict')}`;
  }
  const cookieFlags = (path, site) => `Path=${path}; HttpOnly; SameSite=${site}${web.url.startsWith('https:') ? '; Secure' : ''}`;

  /** Các server có bot mà người dùng đang ở, và các server họ có thể thêm bot vào. */
  async function servers(session) {
    const known = session.guilds && new Set(session.guilds.map((g) => g.id));
    const shared = [...client.guilds.cache.values()].filter((g) => !known || known.has(g.id)).slice(0, 100);
    const list = await Promise.all(shared.map(async (guild) => {
      const member = await loadMember(guild, session.userId).catch(() => null);
      if (!member) return null;
      return {
        id: guild.id, name: guild.name, icon: guild.iconURL?.({ size: 128, extension: 'webp' }) ?? null, members: guild.memberCount ?? null, admin: service.isAdmin(member),
        upcoming: db.upcoming(guild.id, 100).filter((e) => service.canView(e, member)).length,
      };
    }));
    const inBot = new Set(client.guilds.cache.keys());
    return {
      user: { name: session.name, avatar: session.avatar ?? null }, oauth: Boolean(secret), full: Boolean(session.guilds),
      servers: list.filter(Boolean).sort((a, b) => b.admin - a.admin || a.name.localeCompare(b.name, 'vi')),
      invitable: (session.guilds ?? []).filter((g) => g.canInvite && !inBot.has(g.id)).map((g) => ({ id: g.id, name: g.name, icon: g.icon, invite: inviteUrl(clientId(), g.id) })),
    };
  }

  /* ---- Đăng nhập Discord ---- */

  function redirect(res, to, cookies = []) {
    res.writeHead(302, { ...HEADERS, Location: to, ...(cookies.length ? { 'Set-Cookie': cookies } : {}) });
    res.end();
  }
  const LOCAL = /^(localhost|127\.0\.0\.1)(:|$)/;

  function beginLogin(req, res) {
    if (!secret) return redirect(res, '/#login=off');
    // Mở bằng 127.0.0.1 hay localhost đều đưa về một địa chỉ, nếu không cookie sẽ không khớp.
    const want = new URL(web.url).host;
    if (req.headers.host !== want && LOCAL.test(req.headers.host ?? '') && LOCAL.test(want)) return redirect(res, `${web.url}/auth/login`);
    const state = token();
    return redirect(res, authorizeUrl({ clientId: clientId(), redirectUri: redirectUri(), state }), [`login=${state}; Max-Age=600; ${cookieFlags('/auth', 'Lax')}`]);
  }

  async function finishLogin(req, res, q) {
    const clear = `login=; Max-Age=0; ${cookieFlags('/auth', 'Lax')}`;
    const saved = /(?:^|;\s*)login=([\w-]{43})(?:;|$)/.exec(req.headers.cookie ?? '')?.[1];
    const state = q.get('state') ?? '';
    // state phải khớp cookie của chính trình duyệt này, tránh bị lừa đăng nhập vào tài khoản người khác.
    if (!secret || !saved || !/^[\w-]{43}$/.test(state) || !timingSafeEqual(Buffer.from(state), Buffer.from(saved))) return redirect(res, '/#login=expired', [clear]);
    if (!q.get('code')) return redirect(res, '/#login=denied', [clear]);
    try {
      const profile = await fetchProfile({ clientId: clientId(), clientSecret: secret, redirectUri: redirectUri(), code: q.get('code'), fetchFn });
      sessions.delete(cookie(req));
      return redirect(res, '/', [openSession(profile), clear]);
    } catch (e) {
      log.error('Đăng nhập Discord lỗi:', e.message);
      return redirect(res, '/#login=failed', [clear]);
    }
  }

  async function authenticate(req) {
    const s = getSession(req);
    const q = URL.canParse(req.url, 'http://x') ? new URL(req.url, 'http://x').searchParams.get('g') : null;
    const guild = client.guilds.cache.get(req.headers['x-guild'] ?? q ?? '');
    const member = guild && (await loadMember(guild, s.userId));
    if (!member) fail(404, 'Không tìm thấy server này, hoặc bạn không ở trong đó.');
    return { guild, member, admin: service.isAdmin(member), tz: db.settings(guild.id).tz };
  }

  function readTemplate(me, body) {
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 50) : '';
    if (!name) fail(400, 'Chưa nhập tên danh sách.');
    const { roles, errors } = readRoles(body.roles, me.guild);
    reject(errors);
    return { name, roles };
  }

  /** Ảnh tải lên thành emoji riêng của server, vì Discord chỉ hiện được emoji ở nút và danh sách chọn. */
  async function uploadEmoji(guild, body) {
    const raw = typeof body.image === 'string' ? Buffer.from(body.image, 'base64') : Buffer.alloc(0);
    const type = IMAGE_TYPES.find(([magic]) => magic.every((b, i) => raw[i] === b))?.[1];
    if (!type || (type === 'webp' && raw.toString('latin1', 8, 12) !== 'WEBP')) fail(400, 'Chỉ nhận ảnh PNG, JPG, GIF hoặc WEBP.');
    if (raw.length > MAX_EMOJI) fail(400, 'Ảnh quá lớn (tối đa 256 KB).');
    let name = stripAccents(typeof body.name === 'string' ? body.name : '').replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 28) || 'vaitro';
    if (name.length < 2) name = `${name}_`;
    while (guild.emojis.cache.some((e) => e.name === name)) name = `${name.slice(0, 26)}_${Math.floor(Math.random() * 90 + 10)}`;
    try {
      const e = await guild.emojis.create({ attachment: raw, name });
      return `<${e.animated ? 'a' : ''}:${e.name}:${e.id}>`;
    } catch (e) {
      if (e.code === 50013) fail(400, 'Bot chưa có quyền "Tạo biểu cảm" (Create Expressions) ở server này. Cấp quyền cho bot hoặc mời lại bằng link mới.');
      if (e.code === 30008) fail(400, 'Server đã hết chỗ cho emoji. Xoá bớt emoji cũ hoặc nâng cấp server.');
      return fail(502, `Discord không nhận ảnh: ${e.message.slice(0, 150)}`);
    }
  }

  async function readBody(req, max = MAX_BODY) {
    if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) fail(415, 'Yêu cầu không hợp lệ.');
    const chunks = [];
    let size = 0;
    for await (const c of req) {
      size += c.length;
      if (size > max) fail(413, 'Dữ liệu quá lớn.');
      chunks.push(c);
    }
    try {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      if (body && typeof body === 'object' && !Array.isArray(body)) return body;
    } catch { /* báo lỗi bên dưới */ }
    return fail(400, 'Yêu cầu không hợp lệ.');
  }

  /* ---- Dữ liệu gửi cho trang ---- */

  const avatar = (m) => m?.displayAvatarURL?.({ size: 64, extension: 'webp' }) ?? null;
  const nameColor = (m) => (m?.displayHexColor && m.displayHexColor !== '#000000' ? m.displayHexColor : null);

  function summary(event, me) {
    const signups = db.signups(event.id);
    const r = buildRoster(event, signups);
    const mine = signups.find((s) => s.user_id === me.member.id);
    return {
      id: event.id, title: event.title, start: event.start, duration: event.duration, closed: event.closed, reminders: event.reminders, color: event.color,
      phase: event.status === 'cancelled' ? 'cancelled' : phaseOf(event), channelId: event.channelId, leaderName: event.leaderName ?? event.creatorName, creatorName: event.creatorName,
      link: /^\d+$/.test(event.messageId ?? '') ? service.link(event) : null, posted: Boolean(event.messageId), postAt: event.postAt,
      ...(event.postAt ? { openDate: fromUnix(event.postAt, me.tz).date, openTime: fromUnix(event.postAt, me.tz).time } : {}), seriesId: event.seriesId, ...fromUnix(event.start, me.tz),
      going: r.main.length, waiting: r.wait.length, bench: r.bench.length, mine: mine?.status ?? null,
      total: event.roles.length && event.roles.every((x) => x.limit) ? event.roles.reduce((n, x) => n + x.limit, 0) : 0,
    };
  }

  function detail(event, me) {
    const signups = db.signups(event.id);
    const r = buildRoster(event, signups);
    const person = (s) => ({ userId: s.user_id, name: s.name, class: s.class, status: s.status, roleId: s.role_id, note: me.admin ? s.note : null, no: r.number.get(s.user_id) });
    return {
      ...summary(event, me), ...eventFields(event), everyDays: 0,
      roster: r.roles.map(({ role, main, wait }) => ({ role, main: main.map(person), wait: wait.map(person) })),
      groups: r.groups.filter((g) => g.list.length).map(({ status, list }) => ({ status, list: list.map(person) })),
      series: event.seriesId ? Boolean(db.series(event.seriesId)) : false,
    };
  }

  function seriesView(s, me) {
    const latest = db.recent(me.guild.id, 300).find((e) => e.seriesId === s.id);
    const post = fromUnix(s.start - s.ahead * 60, me.tz);
    return {
      id: s.id, active: s.active, everyDays: s.everyDays, start: s.start, postAt: s.start - s.ahead * 60, ...eventFields(s), ...fromUnix(s.start, me.tz),
      postDate: post.date, postTime: post.time, creatorName: s.creatorName, latest: latest && service.canView(latest, me.member) ? { id: latest.id, start: latest.start } : null,
    };
  }

  const seesSeries = (me) => (s) => service.canView(s, me.member);

  function state(me) {
    const { guild, member } = me;
    const s = db.settings(guild.id);
    const viewable = (c) => c.permissionsFor(member)?.has(P.ViewChannel);
    const channels = [...guild.channels.cache.values()];
    const roles = [...guild.roles.cache.values()].sort((a, b) => b.position - a.position);
    return {
      user: { id: member.id, name: member.displayName, avatar: avatar(member) }, admin: me.admin,
      guild: { id: guild.id, name: guild.name, icon: guild.iconURL?.({ size: 64, extension: 'webp' }) ?? null },
      tz: s.tz, zones: ZONES, reminderChoices: REMINDERS, closes: CLOSES, durations: DURATIONS, maxClose: MAX_CLOSE, maxDuration: MAX_DURATION, blank: { ...blankEvent(), reminders: s.reminders, channelId: s.channelId, allowedRoles: s.allowedRoles },
      memberIntent: service.hasMemberIntent(),
      channels: channels.filter((c) => POSTABLE.includes(c.type) && viewable(c)).map((c) => ({ id: c.id, name: c.name })),
      voices: channels.filter((c) => c.isVoiceBased?.() && viewable(c)).map((c) => ({ id: c.id, name: c.name })),
      roles: roles.map((r) => ({ id: r.id, name: r.id === guild.id ? '@everyone' : r.name, color: r.hexColor && r.hexColor !== '#000000' ? r.hexColor : null })),
      emojis: [...guild.emojis.cache.values()].map((e) => ({ id: e.id, name: e.name, animated: Boolean(e.animated) })),
      hiddenTemplates: s.hiddenTemplates.length,
      templates: allTemplates(db, guild.id).map((t) => ({ id: t.id, name: t.name, emoji: t.emoji ?? '⭐', hint: t.hint, roles: templateRoles(t, guild), custom: Boolean(t.custom) })),
      settings: {
        managerRoles: s.managerRoles, everyoneCreates: s.everyoneCreates, channelId: s.channelId, reminders: s.reminders, dm: s.dm, tz: s.tz,
        defaultTemplate: s.defaultTemplate, allowedRoles: s.allowedRoles, nickname: guild.members.me?.nickname ?? '',
      },
      upcoming: db.upcoming(guild.id, 100).filter((e) => service.canView(e, member)).map((e) => summary(e, me)),
      series: db.allSeries(guild.id).filter(seesSeries(me)).map((x) => seriesView(x, me)),
    };
  }

  /** Bảng điểm danh: mỗi hàng một sự kiện, mỗi cột một thành viên. */
  async function attendance(me, roleId) {
    const { guild, member } = me;
    const everyone = await service.membersOf(guild, guild.id).catch((e) => {
      if (!e.friendly) log.warn('Không tải được danh sách thành viên:', e.message);
      return null;
    });
    if (roleId && !everyone) fail(400, 'Muốn lọc theo vai trò, hãy bật Server Members Intent cho bot (xem README).');
    const events = db.recent(guild.id, ATTENDANCE_EVENTS).filter((e) => service.canView(e, member));
    const people = new Map();
    const marks = {};
    const add = (id, name) => {
      if (people.has(id)) return;
      const m = guild.members.cache?.get(id);
      people.set(id, { id, name: m?.displayName ?? name, avatar: avatar(m), color: nameColor(m) });
    };
    if (roleId) for (const m of everyone) if (m.roles.cache.has(roleId)) add(m.id, m.displayName);
    for (const e of events) {
      const signups = db.signups(e.id);
      const waiting = new Set(buildRoster(e, signups).wait.map((s) => s.user_id));
      for (const s of signups) {
        if (roleId && !people.has(s.user_id)) continue;
        add(s.user_id, s.name);
        (marks[s.user_id] ??= {})[e.id] = waiting.has(s.user_id) ? 'wait' : s.status;
      }
    }
    return { events: events.map((e) => ({ ...summary(e, me), statuses: e.statuses })), members: [...people.values()], marks };
  }

  function getEvent({ guild, member }, id, { open = false } = {}) {
    const event = db.event(id);
    if (!event || event.guildId !== guild.id || !service.canView(event, member)) fail(404, 'Sự kiện này không còn nữa.');
    if (open && phaseOf(event) === 'ended') fail(409, 'Sự kiện đã kết thúc.');
    return event;
  }
  function getSeries(me, id) {
    const s = db.series(id);
    return s?.guildId === me.guild.id && seesSeries(me)(s) ? s : fail(404, 'Lịch lặp này không còn nữa.');
  }

  const OPEN = { open: true };
  const reject = (errors) => errors.length && fail(400, errors.slice(0, 4).join(' '));
  const roleIn = (me, id) => (me.guild.roles.cache.has(id) ? id : fail(400, 'Vai trò không hợp lệ.'));

  async function withLeader(me, body, draft) {
    if (!/^\d{17,20}$/.test(body.leaderId ?? '')) return { ...draft, leaderId: me.member.id, leaderName: me.member.displayName };
    const m = await me.guild.members.fetch(body.leaderId).catch(() => null);
    return m ? { ...draft, leaderId: m.id, leaderName: m.displayName } : fail(400, 'Không tìm thấy trưởng nhóm đã chọn.');
  }

  async function friendly(fn) {
    try {
      return await fn();
    } catch (e) {
      if (e.friendly) return fail(400, e.message);
      throw e;
    }
  }

  async function pinging(fn) {
    try {
      return { count: await fn() };
    } catch (e) {
      return fail(e.friendly ? 400 : 502, e.friendly ? e.message : `Không gửi được: ${e.message.slice(0, 200)}`);
    }
  }

  const ROUTES = [
    ['GET', /^\/api\/state$/, (me) => state(me)],
    ['GET', /^\/api\/history$/, (me) => db.past(me.guild.id).filter((e) => e.status === 'ended' && service.canView(e, me.member)).map((e) => summary(e, me))],
    ['GET', /^\/api\/calendar$/, (me, _p, _b, q) => {
      const from = Number(q.get('from'));
      const to = Number(q.get('to'));
      if (!Number.isInteger(from) || !Number.isInteger(to) || to - from > 70 * 86400) fail(400, 'Khoảng thời gian không hợp lệ.');
      return db.between(me.guild.id, from, to).filter((e) => service.canView(e, me.member)).map((e) => summary(e, me));
    }],
    ['GET', /^\/api\/attendance$/, (me, _p, _b, q) => attendance(me, q.get('role') ? roleIn(me, q.get('role')) : null)],
    ['GET', /^\/api\/events\/(\d+)$/, (me, [id]) => detail(getEvent(me, id), me)],
    ['GET', /^\/api\/events\/(\d+)\/missing$/, (me, [id], _b, q) => friendly(async () => {
      const { total, missing } = await service.notSignedUp(getEvent(me, id), me.guild, roleIn(me, q.get('role')));
      return { total, missing: missing.map((m) => ({ id: m.id, name: m.displayName, avatar: avatar(m) })) };
    })],
    ['GET', /^\/api\/members$/, async (me, _p, _b, query) => {
      const q = (query.get('q') ?? '').trim().slice(0, 32);
      if (!q) return [];
      const found = await me.guild.members.search({ query: q, limit: 10 });
      return [...found.values()].filter((m) => !m.user.bot).map((m) => ({ id: m.id, name: m.displayName, username: m.user.username }));
    }],

    ['POST', /^\/api\/events$/, async (me, _p, body) => {
      const read = readEvent(body, { tz: me.tz, guild: me.guild });
      const repeat = readRepeat(body, read.errors);
      reject(read.errors);
      const draft = await withLeader(me, body, read.draft);
      const problem = await checkChannel(ctx, me.guild, me.member, draft);
      if (problem) fail(400, problem);
      try {
        const made = await createAndPost(ctx, { ...draft, ...repeat, guildId: me.guild.id, creatorId: me.member.id, creatorName: me.member.displayName }, read.start, read.postAt);
        return { id: made.event.id, scheduled: made.scheduled, postAt: made.event.postAt };
      } catch (e) {
        log.error('Đăng sự kiện từ web lỗi:', e.message);
        return fail(502, `Discord không cho đăng: ${e.message.slice(0, 200)}`);
      }
    }],

    ['PUT', /^\/api\/events\/(\d+)$/, async (me, [id], body) => {
      const read = (old) => readEvent({ ...body, channelId: old.channelId, thread: old.thread }, { tz: me.tz, guild: me.guild, old });
      const before = getEvent(me, id, OPEN);
      const first = read(before);
      reject(first.errors);
      const leader = await withLeader(me, body, {});
      if (first.draft.pingRole && first.draft.pingRole !== before.pingRole) {
        const problem = await checkChannel(ctx, me.guild, me.member, first.draft);
        if (problem) fail(400, problem);
      }
      const event = getEvent(me, id, OPEN); // có thể đã đổi trong lúc chờ kiểm tra
      const { errors, draft, start, postAt } = read(event);
      reject(errors);
      // Chưa đăng thì đổi được giờ mở báo danh.
      if (!event.messageId) db.updateEvent(event.id, { postAt });
      return { moved: saveEdit(ctx, event, { ...draft, ...leader }, start), timeChanged: start !== event.start };
    }],

    ['DELETE', /^\/api\/events\/(\d+)$/, async (me, [id]) => ({ messageLeft: await service.removeEvent(getEvent(me, id)) })],

    ['POST', /^\/api\/events\/(\d+)\/post$/, async (me, [id]) => {
      const event = getEvent(me, id, OPEN);
      if (event.messageId) fail(409, 'Sự kiện này đã được đăng.');
      db.updateEvent(event.id, { messageId: 'posting' });
      try {
        await service.post(event.id);
      } catch (e) {
        db.updateEvent(event.id, { messageId: null });
        fail(502, `Discord không cho đăng: ${e.message.slice(0, 200)}`);
      }
    }],
    ['POST', /^\/api\/events\/(\d+)\/lock$/, (me, [id], body) => {
      const event = getEvent(me, id, OPEN);
      db.updateEvent(event.id, { closed: body.closed === true, closedAt: body.closed === true ? Math.floor(Date.now() / 1000) : null });
      service.refreshSoon(event.id);
    }],
    ['POST', /^\/api\/events\/(\d+)\/ping$/, (me, [id], body) => {
      const event = getEvent(me, id, OPEN);
      const text = typeof body.text === 'string' ? body.text.trim().slice(0, 500) : '';
      return pinging(() => service.remind(event, `· ${text || `bắt đầu <t:${event.start}:R>`}`));
    }],
    ['POST', /^\/api\/events\/(\d+)\/nag$/, (me, [id], body) => {
      const event = getEvent(me, id, OPEN);
      const role = roleIn(me, body.roleId);
      return pinging(async () => {
        const { missing } = await service.notSignedUp(event, me.guild, role);
        return service.pingIds(event, missing.map((m) => m.id), `· bạn chưa báo danh! Bắt đầu <t:${event.start}:R>`);
      });
    }],
    ['POST', /^\/api\/events\/(\d+)\/members$/, async (me, [id], body) => {
      getEvent(me, id, OPEN);
      const userId = /^\d{17,20}$/.test(body.userId) ? body.userId : fail(400, 'Thành viên không hợp lệ.');
      const target = await me.guild.members.fetch(userId).catch(() => null);
      if (!target || target.user?.bot) fail(400, 'Không tìm thấy thành viên này.');
      const event = getEvent(me, id, OPEN);
      const user = { id: userId, name: target.displayName };
      if (event.statuses.some((s) => s.key === body.status)) return service.setSignup(event, user, { status: body.status }), {};
      const role = event.roles.find((r) => r.id === body.roleId) ?? fail(400, 'Vai trò này vừa bị đổi, hãy tải lại trang.');
      const remembered = db.pref(event.guildId, userId, role.name);
      service.setSignup(event, user, { role_id: role.id, class: role.classes.includes(remembered) ? remembered : null, status: 'go' });
      return {};
    }],
    ['DELETE', /^\/api\/events\/(\d+)\/members\/(\d{17,20})$/, (me, [id, userId]) => {
      service.cancelSignup(getEvent(me, id, OPEN), userId);
    }],

    ['POST', /^\/api\/series$/, async (me, _p, body) => {
      const { errors, data } = readSeries(body, { tz: me.tz, guild: me.guild });
      reject(errors);
      const full = await withLeader(me, body, data);
      const problem = await checkChannel(ctx, me.guild, me.member, full);
      if (problem) fail(400, problem);
      return { id: db.createSeries({ ...full, guildId: me.guild.id, creatorId: me.member.id, creatorName: me.member.displayName }).id };
    }],
    ['PUT', /^\/api\/series\/(\d+)$/, async (me, [id], body) => {
      const old = getSeries(me, id);
      const { errors, data } = readSeries(body, { tz: me.tz, guild: me.guild, old });
      reject(errors);
      const full = await withLeader(me, body, data);
      const problem = await checkChannel(ctx, me.guild, me.member, full);
      if (problem) fail(400, problem);
      getSeries(me, id);
      db.updateSeries(id, full);
    }],
    ['POST', /^\/api\/series\/(\d+)\/active$/, (me, [id], body) => {
      db.updateSeries(getSeries(me, id).id, { active: body.active === true });
    }],
    ['POST', /^\/api\/series\/(\d+)\/post$/, async (me, [id]) => {
      const s = getSeries(me, id);
      if (s.start * 1000 <= Date.now()) fail(409, 'Buổi tiếp theo đã qua giờ, hãy sửa lại ngày.');
      const event = spawnNext(db, s);
      db.updateEvent(event.id, { messageId: 'posting' });
      try {
        await service.post(event.id);
      } catch (e) {
        db.deleteEvent(event.id);
        db.updateSeries(s.id, { start: s.start });
        fail(502, `Discord không cho đăng: ${e.message.slice(0, 200)}`);
      }
      return { id: event.id };
    }],
    ['DELETE', /^\/api\/series\/(\d+)$/, (me, [id]) => { db.deleteSeries(getSeries(me, id).id); }],

    ['POST', /^\/api\/templates$/, (me, _p, body) => {
      if (allTemplates(db, me.guild.id).length >= 24) fail(400, 'Server đã đủ số danh sách, hãy xoá bớt.');
      const { name, roles } = readTemplate(me, body);
      const id = newId();
      db.addTemplate(me.guild.id, id, name, { roles, hint: `Danh sách của server · ${roles.length} vai trò` });
      return { id };
    }],
    ['PUT', /^\/api\/templates\/([0-9a-f]{8})$/, (me, [id], body) => {
      const { name, roles } = readTemplate(me, body);
      if (!db.updateTemplate(me.guild.id, id, name, { roles, hint: `Danh sách của server · ${roles.length} vai trò` })) fail(404, 'Danh sách này không còn nữa.');
    }],
    ['DELETE', /^\/api\/templates\/([\w-]{1,20})$/, (me, [id]) => { deleteTemplate(db, me.guild.id, id); }],
    ['POST', /^\/api\/templates\/restore$/, (me) => { restoreTemplates(db, me.guild.id); }],

    ['POST', /^\/api\/emojis$/, async (me, _p, body) => ({ code: await uploadEmoji(me.guild, body) })],

    ['PUT', /^\/api\/settings$/, async (me, _p, body) => {
      const bot = me.guild.members.me;
      const nickname = typeof body.nickname === 'string' ? body.nickname.trim().slice(0, 32) : null;
      if (nickname !== null && nickname !== (bot?.nickname ?? '')) {
        try {
          await bot.setNickname(nickname || null);
        } catch (e) {
          fail(400, e.code === 50013 ? 'Bot chưa có quyền Đổi biệt danh (Change Nickname) ở server này.' : `Không đổi được biệt danh: ${e.message.slice(0, 120)}`);
        }
      }
      const roleList = (l) => (Array.isArray(l) ? l : []).filter((r) => me.guild.roles.cache.has(r));
      const channel = me.guild.channels.cache.get(body.channelId);
      db.saveSettings(me.guild.id, {
        tz: ZONES.some(([z]) => z === body.tz) ? body.tz : me.tz,
        channelId: channel && POSTABLE.includes(channel.type) ? channel.id : null,
        managerRoles: roleList(body.managerRoles).slice(0, 10), allowedRoles: roleList(body.allowedRoles).slice(0, 20),
        defaultTemplate: allTemplates(db, me.guild.id).some((t) => t.id === body.defaultTemplate) ? body.defaultTemplate : null,
        everyoneCreates: body.everyoneCreates === true, dm: body.dm === true, reminders: readReminders(body.reminders),
      });
    }],
  ];

  const needAdmin = (me) => me.admin || fail(403, 'Chỉ Quản trị viên của server mới thay đổi được.');

  async function handle(req, res) {
    const send = (status, body, headers = {}) => {
      res.writeHead(status, { ...HEADERS, 'Content-Type': 'application/json; charset=utf-8', ...headers });
      res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body ?? {}));
    };
    try {
      if (!URL.canParse(req.url, 'http://x')) fail(400, 'Yêu cầu không hợp lệ.');
      const { pathname, searchParams } = new URL(req.url, 'http://x');
      if (req.method === 'GET' && Object.hasOwn(STATIC, pathname)) return send(200, load(STATIC[pathname][0]), { 'Content-Type': STATIC[pathname][1] });
      // Chặn trang khác gửi lệnh thay người dùng.
      if (req.method !== 'GET' && req.headers.origin !== new URL(web.url).origin) fail(403, 'Yêu cầu bị chặn vì không đến từ trang này.');
      if (req.method === 'GET' && pathname === '/auth/login') return beginLogin(req, res);
      if (req.method === 'GET' && pathname === '/auth/callback') return await finishLogin(req, res, searchParams);
      if (req.method === 'GET' && pathname === '/api/auth') return send(200, { oauth: Boolean(secret) });
      if (req.method === 'GET' && pathname === '/api/servers') return send(200, await servers(getSession(req)));

      if (req.method === 'POST' && pathname === '/api/login') {
        const body = await readBody(req);
        const login = logins.get(body.token);
        logins.delete(body.token);
        if (!login || login.until < Date.now()) fail(401, 'Đường dẫn đã hết hạn hoặc đã dùng. Gõ /web trong Discord để lấy đường dẫn mới.');
        const member = await loadMember(client.guilds.cache.get(login.guildId), login.userId).catch(() => null);
        sessions.delete(cookie(req));
        return send(200, { guildId: login.guildId }, { 'Set-Cookie': openSession({ userId: login.userId, name: member?.displayName ?? '', avatar: avatar(member) }) });
      }
      if (req.method === 'POST' && pathname === '/api/logout') {
        sessions.delete(cookie(req));
        return send(200, {}, { 'Set-Cookie': `sid=; Max-Age=0; ${cookieFlags('/', 'Strict')}` });
      }
      const csv = /^\/api\/events\/(\d+)\/csv$/.exec(pathname);
      if (req.method === 'GET' && csv) {
        const me = await authenticate(req);
        needAdmin(me);
        const event = getEvent(me, csv[1]);
        return send(200, toCsv(event, db.signups(event.id)), { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="sukien-${event.id}.csv"` });
      }
      for (const [method, pattern, run] of ROUTES) {
        const m = req.method === method && pattern.exec(pathname);
        if (!m) continue;
        const me = await authenticate(req);
        if (method !== 'GET') needAdmin(me);
        const body = method === 'POST' || method === 'PUT' ? await readBody(req, pathname === '/api/emojis' ? MAX_UPLOAD : MAX_BODY) : {};
        return send(200, await run(me, m.slice(1), body, searchParams));
      }
      return fail(404, 'Không tìm thấy.');
    } catch (e) {
      const known = e instanceof HttpError;
      if (!known) log.error(`Web ${req.method} ${req.url.split('?')[0]}:`, e);
      return send(known ? e.status : 500, { error: known ? e.message : 'Có lỗi xảy ra, bạn thử lại nhé.' });
    }
  }

  const server = createServer(handle);
  return new Promise((resolve, rejectStart) => {
    server.once('error', (e) => rejectStart(e.code === 'EADDRINUSE' ? new Error(`cổng ${port} đang được chương trình khác dùng, đổi PORT trong .env`) : e));
    server.listen(port, host, () => {
      web.url = (url?.trim() || `http://localhost:${server.address().port}`).replace(/\/+$/, '');
      resolve(web);
    });
  });
}
