// Phần đăng/lưu sự kiện dùng chung cho Discord và web.
import { PermissionFlagsBits as P } from 'discord.js';
import { pastReminders } from './core/roster.js';
import { defaultStatuses } from './core/status.js';
import { nextStart } from './core/time.js';

export const DEFAULT_COLOR = '#22b8cf';
/** Giá trị ban đầu của mọi trường tuỳ chỉnh được. */
export const blankEvent = () => ({
  title: '', description: '', roles: [], statuses: defaultStatuses(), channelId: null, pingRole: null, reminders: [30, 15], closeMin: 0, duration: 120,
  thread: false, color: DEFAULT_COLOR, image: null, leaderId: null, leaderName: null, allowedRoles: [], deniedRoles: [], discordEvent: false, voiceId: null,
});
const FIELDS = Object.keys(blankEvent());
export const eventFields = (o) => Object.fromEntries(FIELDS.map((k) => [k, o[k]]));

/** Mặc định: đăng buổi sau ngay khi buổi trước kết thúc. */
export const defaultAhead = (everyDays, duration) => Math.max(0, everyDays * 1440 - duration);

/** Trả về câu báo lỗi nếu không được đăng vào kênh / gọi vai trò, ngược lại null. */
export async function checkChannel(ctx, guild, member, draft) {
  let channel;
  try {
    channel = await guild.channels.fetch(draft.channelId);
  } catch { /* xử lý bên dưới */ }
  if (!channel?.isTextBased?.() || channel.guildId !== guild.id) return 'Không tìm thấy kênh đăng, hãy chọn lại kênh.';
  const send = channel.isThread() ? P.SendMessagesInThreads : P.SendMessages;
  if (!channel.permissionsFor(guild.members.me)?.has([P.ViewChannel, send, P.EmbedLinks])) {
    return `Bot chưa có quyền Xem kênh / Gửi tin nhắn / Nhúng liên kết ở #${channel.name}.`;
  }
  const isDefault = ctx.db.settings(guild.id).channelId === channel.id;
  if (!isDefault && !channel.permissionsFor(member)?.has([P.ViewChannel, send])) return `Bạn không có quyền gửi tin ở #${channel.name}, hãy chọn kênh khác.`;
  if (draft.pingRole) {
    const role = guild.roles.cache.get(draft.pingRole);
    const mentionable = role?.mentionable && role.id !== guild.id;
    if (!mentionable && !channel.permissionsFor(member)?.has(P.MentionEveryone)) return 'Bạn không có quyền gọi (ping) vai trò đã chọn, hãy chọn vai trò khác.';
  }
  return null;
}

/** Tạo bản ghi sự kiện (chưa đăng). messageId null nghĩa là bộ lịch sẽ tự đăng. */
export function insertEvent(db, source, { start, messageId = null, seriesId = null }) {
  const event = {
    ...eventFields(source), guildId: source.guildId, start, creatorId: source.creatorId, creatorName: source.creatorName,
    status: 'open', closed: false, scheduledId: null, seriesId, messageId,
  };
  return db.createEvent({ ...event, sent: pastReminders(event) });
}

/** Tạo và đăng sự kiện, kèm lịch lặp nếu có. Nếu Discord từ chối thì không để lại gì và ném lỗi. */
export async function createAndPost({ db, service }, draft, start) {
  let series = null;
  if (draft.everyDays) {
    series = db.createSeries({
      ...eventFields(draft), guildId: draft.guildId, creatorId: draft.creatorId, creatorName: draft.creatorName, active: true,
      everyDays: draft.everyDays, ahead: draft.ahead ?? defaultAhead(draft.everyDays, draft.duration),
      start: nextStart(start, draft.everyDays, db.settings(draft.guildId).tz, start * 1000),
    });
  }
  const saved = insertEvent(db, draft, { start, messageId: 'posting', seriesId: series?.id ?? null });
  try {
    return await service.post(saved.id);
  } catch (e) {
    db.deleteEvent(saved.id);
    if (series) db.deleteSeries(series.id);
    throw e;
  }
}

/** Lưu chỉnh sửa (không đổi kênh/chủ đề vì tin nhắn đã đăng). Trả về số người bị chuyển sang dự bị. */
export function saveEdit({ service }, event, draft, start) {
  const { channelId, thread, ...patch } = eventFields(draft);
  return service.editEvent(event.id, { ...patch, start });
}
