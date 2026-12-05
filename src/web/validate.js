import { fixEmojis } from '../core/emoji.js';
import { newId, parseRoles, takeEmoji } from '../core/roles.js';
import { MAX_STATUSES, STATUS } from '../core/status.js';
import { toUnix } from '../core/time.js';
import { DEFAULT_COLOR, timeProblem } from '../publish.js';
import { MAX_CLOSE, MAX_DURATION, REMINDERS } from '../ui/draft.js';

const text = (v) => (typeof v === 'string' ? v.trim() : '');
const int = (v, min, max) => (Number.isInteger(v) && v >= min && v <= max ? v : null);
const oneLine = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
const idList = (list, known) => [...new Set(Array.isArray(list) ? list : [])].filter((x) => known.has(x)).slice(0, 25);
const knows = (guild) => (id) => guild.emojis.cache.has(id);

/** Vai trò từ bảng trên web đi qua đúng bộ kiểm tra của Discord; giữ id cũ để không mất người báo danh. */
export function readRoles(list, guild, oldRoles = []) {
  const rows = (Array.isArray(list) ? list.slice(0, 30) : []).filter((r) => r && (oneLine(r.name) || oneLine(r.emoji)));
  const lines = rows.map((r) => {
    const classes = Array.isArray(r.classes) ? r.classes.map(oneLine).filter(Boolean).join(',') : '';
    return `${fixEmojis(oneLine(r.emoji), guild)} ${oneLine(r.name)}: ${r.limit || ''}${classes ? ` | ${classes}` : ''}`;
  });
  const { roles, errors } = parseRoles(lines.join('\n'), knows(guild));
  if (rows.some((r) => /[:：|]/.test(oneLine(r.name)))) errors.unshift('Tên vai trò không được chứa dấu : hoặc |.');
  if (errors.length) return { roles: [], errors: errors.map((e) => e.replace(/^Dòng/, 'Vai trò').replace(/`/g, '')) };
  const free = new Set(oldRoles.map((r) => r.id));
  return { errors, roles: roles.map((r, i) => ({ ...r, id: free.delete(rows[i].id) ? rows[i].id : newId() })) };
}

function readStatuses(list, guild, errors) {
  const out = [];
  for (const s of Array.isArray(list) ? list : []) {
    const label = oneLine(s?.label);
    if (!label) continue;
    if (label.length > 30) errors.push(`Mục “${label.slice(0, 15)}…” dài quá 30 ký tự.`);
    const raw = fixEmojis(oneLine(s.emoji), guild);
    const { emoji, rest } = takeEmoji(raw, knows(guild));
    if (raw && (!emoji || rest)) errors.push(`Emoji của mục “${label}” không hợp lệ.`);
    let key = STATUS[s.key] || /^x[0-9a-f]{8}$/.test(s.key) ? s.key : `x${newId()}`;
    if (out.some((o) => o.key === key)) key = `x${newId()}`;
    out.push({ key, emoji, label });
  }
  if (out.length > MAX_STATUSES) errors.push(`Tối đa ${MAX_STATUSES} mục báo danh thêm.`);
  return out;
}

export const readReminders = (list) => REMINDERS.filter((m) => Array.isArray(list) && list.includes(m)).sort((a, b) => b - a);

const validDay = (date, time, tz) =>
  (/^\d{4}-\d{2}-\d{2}$/.test(date ?? '') && /^([01]\d|2[0-3]):[0-5]\d$/.test(time ?? '') ? toUnix(date, time, tz) : null);

/** Đọc sự kiện gửi từ web. leaderId được máy chủ kiểm tra riêng. */
export function readEvent(body, { tz, guild, old = null, now = Date.now() }) {
  const errors = [];
  const title = fixEmojis(oneLine(body.title), guild);
  if (!title) errors.push('Chưa nhập tên sự kiện.');
  if (title.length > 200) errors.push('Tên sự kiện quá dài.');
  const description = fixEmojis(text(body.description), guild);
  if (description.length > 1500) errors.push('Mô tả quá dài (tối đa 1500 ký tự).');
  const { roles, errors: roleErrors } = readRoles(body.roles, guild, old?.roles);
  errors.push(...roleErrors);
  const statuses = readStatuses(body.statuses, guild, errors);
  const start = validDay(body.date, body.time, tz);
  if (!start) errors.push('Chưa chọn ngày giờ hợp lệ.');
  else if (start * 1000 <= now && start !== old?.start) errors.push('Giờ bắt đầu phải ở tương lai.');
  const duration = int(body.duration, 10, MAX_DURATION);
  if (duration === null) errors.push('Thời lượng phải từ 10 phút đến 7 ngày.');
  const closeMin = int(body.closeMin, 0, MAX_CLOSE);
  if (closeMin === null) errors.push('Khoá sổ phải từ 0 đến 30 ngày trước giờ bắt đầu.');
  const channelId = text(body.channelId);
  if (!channelId) errors.push('Chưa chọn kênh đăng.');
  const color = text(body.color) || DEFAULT_COLOR;
  if (!/^#[0-9a-f]{6}$/i.test(color)) errors.push('Màu không hợp lệ.');
  const image = text(body.image) || null;
  if (image && (image.length > 400 || !/^https:\/\/\S+$/.test(image) || !URL.canParse(image))) errors.push('Ảnh phải là đường dẫn https://.');
  const voice = guild.channels.cache.get(body.voiceId);
  // Mở báo danh: bỏ trống hoặc giờ đã qua = đăng ngay.
  let postAt = body.openDate ? validDay(body.openDate, body.openTime, tz) : null;
  if (body.openDate && !postAt) errors.push('Ngày giờ mở báo danh không hợp lệ.');
  if (postAt && postAt * 1000 <= now) postAt = null;
  if (start && closeMin !== null) {
    const problem = timeProblem(start, closeMin, postAt, now);
    if (problem) errors.push(problem);
  }
  return {
    errors, start, postAt,
    draft: {
      title, description, roles, statuses, channelId, pingRole: guild.roles.cache.has(body.pingRole) ? body.pingRole : null,
      reminders: readReminders(body.reminders), closeMin, duration, thread: body.thread === true, color: color.toLowerCase(), image,
      leaderId: null, leaderName: null, allowedRoles: idList(body.allowedRoles, guild.roles.cache), deniedRoles: idList(body.deniedRoles, guild.roles.cache),
      discordEvent: body.discordEvent === true, voiceId: voice?.isVoiceBased?.() ? voice.id : null,
    },
  };
}

/** Phần lặp lại khi tạo sự kiện: số ngày và đăng trước bao nhiêu phút (null = khi buổi trước kết thúc). */
export function readRepeat(body, errors) {
  const everyDays = int(body.everyDays ?? 0, 0, 60);
  if (everyDays === null) errors.push('Số ngày lặp lại phải từ 0 đến 60.');
  let ahead = null;
  if (everyDays && body.ahead !== null && body.ahead !== undefined) {
    ahead = int(body.ahead, 0, everyDays * 1440);
    if (ahead === null) errors.push('Thời điểm đăng trước không được dài hơn khoảng cách giữa hai buổi.');
  }
  return { everyDays, ahead };
}

/** Lịch lặp: buổi tiếp theo (date/time) và lúc đăng (postDate/postTime). */
export function readSeries(body, { tz, guild, old = null, now = Date.now() }) {
  const { errors, draft, start } = readEvent(body, { tz, guild, old, now });
  const everyDays = int(body.everyDays, 1, 60);
  if (everyDays === null) errors.push('Số ngày lặp lại phải từ 1 đến 60.');
  const postAt = validDay(body.postDate, body.postTime, tz);
  const ahead = postAt && start ? Math.round((start - postAt) / 60) : null;
  if (ahead === null) errors.push('Chưa chọn lúc đăng hợp lệ.');
  else if (ahead < 0) errors.push('Lúc đăng phải trước giờ bắt đầu.');
  else if (everyDays && ahead > everyDays * 1440) errors.push('Lúc đăng không được sớm hơn khoảng cách giữa hai buổi.');
  return { errors, data: { ...draft, start, everyDays, ahead, active: body.active !== false } };
}
