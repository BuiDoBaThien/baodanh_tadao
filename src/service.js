import { GuildScheduledEventEntityType, GuildScheduledEventPrivacyLevel, PermissionFlagsBits as P } from 'discord.js';
import { noCustomEmoji } from './core/emoji.js';
import { buildRoster, phaseOf, pastReminders } from './core/roster.js';
import { going } from './core/status.js';
import { eventMessage } from './ui/event.js';

const UNKNOWN_CHANNEL = 10003;
const UNKNOWN_MESSAGE = 10008;
const UNKNOWN_SCHEDULED = 10070;
const REFRESH_DELAY = 700;

export function createService({ db, client, log = console, hasMemberIntent = () => true, webUrl = () => null }) {
  const pending = new Map();
  const syncing = new Map();
  const loaded = new Map();
  const link = (e) => `https://discord.com/channels/${e.guildId}/${e.channelId}/${e.messageId}`;
  const message = (e) => eventMessage(e, db.signups(e.id), { webUrl: webUrl() });

  async function refresh(id) {
    const event = db.event(id);
    if (!event?.messageId) return;
    try {
      const channel = await client.channels.fetch(event.channelId);
      await channel.messages.edit(event.messageId, message(event));
    } catch (e) {
      // Tin nhắn sự kiện đã bị xoá tay: coi như huỷ sự kiện đang mở.
      if (e.code === UNKNOWN_MESSAGE || e.code === UNKNOWN_CHANNEL) cancelEvent(event);
      else log.error(`Không cập nhật được sự kiện ${id}:`, e.message);
    }
  }

  /** Gộp nhiều lượt bấm gần nhau thành một lần sửa tin nhắn để không bị Discord giới hạn. */
  function refreshSoon(id) {
    if (pending.has(id)) return;
    pending.set(id, setTimeout(() => {
      pending.delete(id);
      refresh(id);
    }, REFRESH_DELAY));
  }

  /** Nội dung tin nhắn sự kiện hiện tại, để sửa ngay trong lượt bấm. */
  const render = (id) => message(db.event(id));
  /** Huỷ lượt sửa tin nhắn đang chờ (vì tin nhắn vừa được sửa trực tiếp). */
  function flush(id) {
    clearTimeout(pending.get(id));
    pending.delete(id);
  }

  async function post(id) {
    const event = db.event(id);
    const channel = await client.channels.fetch(event.channelId);
    const everyone = event.pingRole === event.guildId;
    const msg = await channel.send({
      ...message(event),
      content: everyone ? '@everyone' : event.pingRole ? `<@&${event.pingRole}>` : undefined,
      allowedMentions: everyone ? { parse: ['everyone'] } : { roles: event.pingRole ? [event.pingRole] : [] },
    });
    const saved = db.updateEvent(id, { messageId: msg.id, phase: phaseOf(event) });
    if (event.thread) {
      await msg.startThread({ name: noCustomEmoji(event.title).slice(0, 100) || 'Thảo luận', autoArchiveDuration: 1440 })
        .catch((e) => log.warn('Không tạo được chủ đề thảo luận:', e.message));
    }
    await syncScheduled(id);
    return saved;
  }

  /* ---- Mục "Sự kiện" của Discord ---- */

  async function syncOnce(id, removed) {
    const event = db.event(id) ?? removed;
    if (!event) return;
    const guild = client.guilds.cache.get(event.guildId);
    const wanted = !removed && event.status === 'open' && event.discordEvent;
    try {
      if (!wanted) {
        if (event.scheduledId && event.status !== 'ended') await guild.scheduledEvents.delete(event.scheduledId);
        if (event.scheduledId && !removed) db.updateEvent(id, { scheduledId: null });
        return;
      }
      if (event.start * 1000 <= Date.now()) return; // Discord không cho tạo/sửa sự kiện đã bắt đầu
      if (!/^\d+$/.test(event.messageId ?? '')) return; // chưa tới giờ mở báo danh: tạo khi đăng tin
      const data = {
        name: noCustomEmoji(event.title).slice(0, 100) || 'Sự kiện',
        description: `${noCustomEmoji(event.description).slice(0, 850)}\n\nBáo danh: ${link(event)}`.trim(),
        scheduledStartTime: new Date(event.start * 1000),
        scheduledEndTime: new Date((event.start + event.duration * 60) * 1000),
        privacyLevel: GuildScheduledEventPrivacyLevel.GuildOnly,
        ...(event.voiceId
          ? { entityType: GuildScheduledEventEntityType.Voice, channel: event.voiceId }
          : { entityType: GuildScheduledEventEntityType.External, channel: null, entityMetadata: { location: link(event) } }),
      };
      if (event.scheduledId) {
        try {
          await guild.scheduledEvents.edit(event.scheduledId, data);
          return;
        } catch (e) {
          if (e.code !== UNKNOWN_SCHEDULED) throw e;
        }
      }
      const { channel, ...fresh } = data;
      const made = await guild.scheduledEvents.create(channel ? data : fresh);
      db.updateEvent(id, { scheduledId: made.id });
    } catch (e) {
      if (e.code !== UNKNOWN_SCHEDULED) log.warn(`Không đồng bộ được mục Sự kiện của Discord (${event.title}):`, e.message);
    }
  }

  /** Chạy nối tiếp theo từng sự kiện để không tạo trùng. */
  function syncScheduled(id, removed) {
    const next = (syncing.get(id) ?? Promise.resolve()).then(() => syncOnce(id, removed));
    syncing.set(id, next);
    next.finally(() => syncing.get(id) === next && syncing.delete(id));
    return next;
  }

  function cancelEvent(event) {
    if (event.status !== 'open') return;
    db.updateEvent(event.id, { status: 'cancelled' });
    syncScheduled(event.id);
  }

  /** Xoá hẳn sự kiện. Trả về true nếu bot không xoá được tin nhắn. */
  async function removeEvent(event) {
    await syncing.get(event.id);
    const last = db.event(event.id) ?? event;
    db.deleteEvent(event.id);
    syncScheduled(event.id, last);
    if (!/^\d+$/.test(last.messageId ?? '')) return false;
    try {
      await (await client.channels.fetch(last.channelId)).messages.delete(last.messageId);
      return false;
    } catch (e) {
      return e.code !== UNKNOWN_MESSAGE && e.code !== UNKNOWN_CHANNEL;
    }
  }

  /* ---- Báo danh ---- */

  async function dm(userId, text) {
    try {
      const user = await client.users.fetch(userId);
      await user.send(text);
    } catch { /* người dùng chặn tin nhắn riêng */ }
  }

  function notifyPromoted(event, userIds) {
    if (!db.settings(event.guildId).dm) return;
    for (const id of userIds) {
      dm(id, `🎉 Có chỗ trống! Bạn vừa được chuyển từ **hàng chờ** lên **danh sách chính thức** của **${event.title}** (<t:${event.start}:F>).\n${link(event)}`);
    }
  }

  /** Mọi thay đổi báo danh đi qua đây để phát hiện người được đẩy từ hàng chờ lên. */
  function change(event, userId, mutate) {
    const before = new Set(buildRoster(db.event(event.id), db.signups(event.id)).wait.map((s) => s.user_id));
    db.tx(mutate);
    const fresh = db.event(event.id);
    const promoted = buildRoster(fresh, db.signups(event.id)).main.map((s) => s.user_id).filter((id) => before.has(id) && id !== userId);
    notifyPromoted(fresh, promoted);
    refreshSoon(event.id);
    return promoted;
  }

  function setSignup(event, user, patch) {
    return change(event, user.id, () => {
      const old = db.signup(event.id, user.id);
      const next = { role_id: null, class: null, note: null, ...old, ...patch, event_id: event.id, user_id: user.id, name: user.name };
      // Giữ số thứ tự khi vẫn đi; riêng đổi sang vai trò có giới hạn chỗ thì phải xếp lại cuối hàng.
      const limited = event.roles.find((r) => r.id === next.role_id)?.limit;
      const keep = old && (going(old) ? going(next) && (old.role_id === next.role_id || !limited) : old.status === next.status);
      next.joined_at = keep ? old.joined_at : db.joinStamp();
      db.putSignup(next);
    });
  }

  const cancelSignup = (event, userId) => change(event, userId, () => db.removeSignup(event.id, userId));

  /** Lưu chỉnh sửa. Trả về số người bị chuyển sang dự bị vì vai trò của họ đã bị xoá. */
  function editEvent(id, patch) {
    const event = db.event(id);
    let moved = 0;
    change(event, null, () => {
      const next = { ...event, ...patch };
      const sent = next.start === event.start ? [...new Set([...event.sent, ...pastReminders(next)])] : pastReminders(next);
      db.updateEvent(id, { ...patch, sent });
      const ids = new Set(next.roles.map((r) => r.id));
      for (const s of db.signups(id)) {
        if (!s.role_id || ids.has(s.role_id)) continue;
        if (going(s)) moved++;
        db.putSignup({ ...s, role_id: null, class: null, status: going(s) ? 'bench' : s.status });
      }
    });
    syncScheduled(id);
    return moved;
  }

  async function pingIds(event, ids, text) {
    if (!ids.length) return 0;
    const channel = await client.channels.fetch(event.channelId);
    for (let i = 0; i < ids.length; i += 45) {
      const part = ids.slice(i, i + 45);
      const head = i ? '' : `🔔 **${event.title}** ${text}\n${link(event)}\n`;
      await channel.send({ content: head + part.map((u) => `<@${u}>`).join(' '), allowedMentions: { users: part } });
    }
    return ids.length;
  }
  const remind = (event, text) => pingIds(event, buildRoster(event, db.signups(event.id)).main.map((s) => s.user_id), text);

  /* ---- Thành viên theo vai trò ---- */

  /** Thành viên (không tính bot) có vai trò Discord này. Cần bật Server Members Intent. */
  async function membersOf(guild, roleId) {
    if (!hasMemberIntent()) {
      throw Object.assign(new Error('Bot chưa xem được danh sách thành viên. Vào Discord Developer Portal → Bot → bật Server Members Intent rồi chạy lại bot.'), { friendly: true });
    }
    if (!loaded.has(guild.id)) {
      const p = guild.members.fetch();
      loaded.set(guild.id, p);
      p.catch(() => loaded.delete(guild.id));
    }
    await loaded.get(guild.id);
    return [...guild.members.cache.values()].filter((m) => !m.user.bot && (roleId === guild.id || m.roles.cache.has(roleId)));
  }

  /** Người có vai trò nhưng chưa bấm gì ở sự kiện (báo vắng vẫn tính là đã báo). */
  async function notSignedUp(event, guild, roleId) {
    const members = await membersOf(guild, roleId);
    const done = new Set(db.signups(event.id).map((s) => s.user_id));
    return { total: members.length, missing: members.filter((m) => !done.has(m.id)).sort((a, b) => a.displayName.localeCompare(b.displayName, 'vi')) };
  }

  /* ---- Quyền ---- */

  const isManager = (member) => {
    const s = db.settings(member.guild.id);
    return member.permissions.has(P.ManageEvents) || member.permissions.has(P.ManageGuild) || s.managerRoles.some((r) => member.roles.cache.has(r));
  };
  const isAdmin = (member) => member.permissions.has(P.Administrator);
  const canCreate = (member) => isManager(member) || db.settings(member.guild.id).everyoneCreates;
  const canManage = (event, member) => event.creatorId === member.id || event.leaderId === member.id || isManager(member);
  /** Không lộ sự kiện ở kênh mà thành viên không xem được. */
  const canView = (event, member) =>
    canManage(event, member) || Boolean(member.guild.channels.cache.get(event.channelId)?.permissionsFor(member)?.has(P.ViewChannel));

  return {
    refresh, refreshSoon, render, flush, post, dm, setSignup, cancelSignup, editEvent, cancelEvent, removeEvent, syncScheduled, remind, pingIds, link,
    membersOf, notSignedUp, isManager, isAdmin, canCreate, canManage, canView, hasMemberIntent,
  };
}
