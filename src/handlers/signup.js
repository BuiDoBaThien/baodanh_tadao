import { ButtonBuilder, ButtonStyle, MessageFlags } from 'discord.js';
import { blockedFrom, buildRoster, phaseOf } from '../core/roster.js';
import { going, statusOf } from '../core/status.js';
import { calendarUrl } from '../ui/event.js';
import { btn, clean, modal, replace, roleText, row, secret, select } from '../ui/common.js';

const me = (i) => ({ id: i.user.id, name: i.member.displayName });
/** Nút trên tin nhắn công khai thì trả lời riêng; trên bảng riêng tư thì cập nhật tại chỗ. */
const show = (i, data) =>
  i.message?.flags?.has(MessageFlags.Ephemeral) ? i.update(data) : i.reply({ ...data, flags: MessageFlags.Ephemeral });

function statusText(event, key) {
  const s = statusOf(event, key);
  return `${s.emoji ? `${s.emoji} ` : ''}**${s.label}**`;
}

export function personalPanel(db, event, userId, lead = '') {
  const s = db.signup(event.id, userId);
  const phase = phaseOf(event);
  if (!s) {
    const text = phase === 'open' ? 'Bạn chưa báo danh. Chọn vai trò ở tin nhắn sự kiện nhé.' : 'Bạn không báo danh sự kiện này.';
    return replace([lead, lead ? '' : text].filter(Boolean).join('\n'));
  }
  const id = event.id;
  const role = event.roles.find((r) => r.id === s.role_id);
  const roster = buildRoster(event, db.signups(id));
  const active = going(s);
  const lines = [lead, `### ${event.title}`, `🕒 <t:${event.start}:F> (<t:${event.start}:R>)`];
  if (active && role) {
    const pos = roster.roles.find((r) => r.role.id === role.id).wait.findIndex((w) => w.user_id === userId);
    lines.push(`Vai trò: ${roleText(role)}${s.class ? ` · ${clean(s.class, 30)}` : ''}${s.status === 'late' ? ' · ⏰ Đến trễ' : ''}`);
    lines.push(pos < 0 ? '✅ Bạn ở **danh sách chính thức**.' : `⏳ Vai trò đã đủ người, bạn đang **chờ thứ ${pos + 1}**. Có người rút là bạn tự được lên.`);
  } else lines.push(`Trạng thái: ${statusText(event, s.status)}`);
  if (s.note) lines.push(`💬 ${clean(s.note, 200)}`);

  const components = [];
  if (phase !== 'ended') {
    if (phase === 'open' && active && role?.classes.length) {
      components.push(row(select(`p:class:${id}:${role.id}:${s.status}`, 'Đổi phái', role.classes.map((c) => ({ label: c, value: c, default: c === s.class })))));
    }
    if (phase === 'open' && event.roles.length > 1) {
      components.push(row(select(`p:role:${id}:${s.status}`, 'Đổi vai trò', event.roles.map((r) => ({ label: r.name, value: r.id, default: active && r.id === s.role_id, ...(r.emoji ? { emoji: r.emoji } : {}) })))));
    }
    const buttons = [];
    if (active) {
      buttons.push(s.status === 'late'
        ? btn(`p:ontime:${id}`, 'Tôi sẽ đúng giờ', { emoji: '🟢' })
        : btn(`p:late:${id}`, 'Báo đến trễ', { emoji: '⏰' }));
    }
    buttons.push(btn(`p:note:${id}`, s.note ? 'Sửa ghi chú' : 'Thêm ghi chú', { emoji: '💬' }));
    buttons.push(btn(`p:cancel:${id}`, 'Rút báo danh', { emoji: '🚪', style: 'Danger' }));
    if (active) buttons.push(new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(calendarUrl(event)).setLabel('Thêm vào Google Lịch'));
    components.push(row(...buttons));
  }
  return replace(lines.filter(Boolean).join('\n'), components);
}

const chooseRole = (event, status, text) => replace(text, [
  row(select(`p:role:${event.id}:${status}`, 'Chọn vai trò', event.roles.map((r) => ({ label: r.name, value: r.id, ...(r.emoji ? { emoji: r.emoji } : {}) })))),
]);

const chooseClass = (event, role, status) => replace(`Bạn chơi phái nào cho vai trò ${roleText(role)}? Bot sẽ nhớ cho lần sau.`, [
  row(select(`p:class:${event.id}:${role.id}:${status}`, 'Chọn phái', role.classes.map((c) => ({ label: c, value: c })))),
]);

function join(ctx, i, event, roleId, status, cls = null) {
  const { db, service } = ctx;
  const blocked = blockedFrom(event, i.member.roles.cache);
  if (blocked) return show(i, replace(blocked));
  const role = event.roles.find((r) => r.id === roleId);
  if (!role) return show(i, replace('Vai trò này vừa bị đổi. Hãy chọn lại ở tin nhắn sự kiện.'));
  let chosen = null;
  if (role.classes.length) {
    if (cls && !role.classes.includes(cls)) return show(i, chooseClass(event, role, status));
    const now = db.signup(event.id, i.user.id);
    const remembered = now?.role_id === roleId && now.class ? now.class : db.pref(event.guildId, i.user.id, role.name);
    chosen = cls ?? (role.classes.includes(remembered) ? remembered : null);
    if (!chosen) return show(i, chooseClass(event, role, status));
    db.setPref(event.guildId, i.user.id, role.name, chosen);
  }
  service.setSignup(event, me(i), { role_id: roleId, class: chosen, status });
  return show(i, personalPanel(db, event, i.user.id, '✅ **Đã báo danh!**'));
}

/** Báo trễ: giữ vai trò hiện có, nếu chưa có thì hỏi vai trò. */
function late(ctx, i, event) {
  const { db, service } = ctx;
  const s = db.signup(event.id, i.user.id);
  const active = going(s) && event.roles.some((r) => r.id === s.role_id);
  if (active) {
    service.setSignup(event, me(i), { status: 'late' });
    return show(i, personalPanel(db, event, i.user.id, '⏰ Đã báo bạn **đến trễ**.'));
  }
  if (phaseOf(event) !== 'open') return show(i, replace('🔒 Đã khoá sổ nên không báo danh mới được. Hãy liên hệ người tổ chức.'));
  if (event.roles.length === 1) return join(ctx, i, event, event.roles[0].id, 'late');
  return show(i, chooseRole(event, 'late', '⏰ Bạn sẽ đến trễ và chơi vai trò nào?'));
}

function loadEvent(ctx, i, id) {
  const event = ctx.db.event(id);
  return event?.guildId === i.guildId ? event : null;
}

const LOCKED = replace('🔒 Đã khoá sổ báo danh. Bạn vẫn có thể báo trễ hoặc báo vắng; cần đổi khác hãy liên hệ người tổ chức.');

export async function handleEvent(ctx, i, [action, id, arg]) {
  const event = loadEvent(ctx, i, id);
  if (!event) return i.reply(secret('Sự kiện này không còn nữa.'));
  if (action === 'me') return show(i, personalPanel(ctx.db, event, i.user.id));
  const phase = phaseOf(event);
  if (phase === 'ended') {
    ctx.service.refreshSoon(event.id);
    return i.reply(secret('Sự kiện đã kết thúc.'));
  }
  if (action === 'role' || action === 'pick') {
    if (phase !== 'open') return show(i, LOCKED);
    return join(ctx, i, event, action === 'pick' ? i.values[0] : arg, 'go');
  }
  if (action === 'st') {
    if (arg === 'late') return late(ctx, i, event);
    if (arg !== 'no' && !event.statuses.some((s) => s.key === arg)) return show(i, replace('Mục này vừa bị đổi. Hãy chọn lại ở tin nhắn sự kiện.'));
    if (phase !== 'open' && arg !== 'no') return show(i, LOCKED);
    const blocked = arg !== 'no' && blockedFrom(event, i.member.roles.cache);
    if (blocked) return show(i, replace(blocked));
    ctx.service.setSignup(event, me(i), { status: arg });
    return show(i, personalPanel(ctx.db, event, i.user.id, `Đã ghi nhận: ${statusText(event, arg)}.`));
  }
}

export async function handlePersonal(ctx, i, [action, id, arg, arg2]) {
  const { db, service } = ctx;
  const event = loadEvent(ctx, i, id);
  if (!event) return show(i, replace('Sự kiện này không còn nữa.'));
  const phase = phaseOf(event);
  if (phase === 'ended') return show(i, replace('Sự kiện đã kết thúc.'));
  const s = db.signup(event.id, i.user.id);

  if (action === 'role' || action === 'class') {
    if (phase !== 'open') return show(i, LOCKED);
    return action === 'role'
      ? join(ctx, i, event, i.values[0], arg === 'late' ? 'late' : 'go')
      : join(ctx, i, event, arg, arg2 === 'late' ? 'late' : 'go', i.values[0]);
  }
  if (!s) return show(i, personalPanel(db, event, i.user.id));
  if (action === 'late') return late(ctx, i, event);
  if (action === 'ontime') {
    if (s.status === 'late') service.setSignup(event, me(i), { status: 'go' });
    return show(i, personalPanel(db, event, i.user.id, '🟢 Tuyệt, hẹn gặp bạn đúng giờ.'));
  }
  if (action === 'note') {
    if (i.isModalSubmit()) {
      service.setSignup(event, me(i), { note: i.fields.getTextInputValue('note').trim() || null });
      return show(i, personalPanel(db, event, i.user.id, '💬 Đã lưu ghi chú.'));
    }
    return i.showModal(modal(`p:note:${id}`, 'Ghi chú cho người tổ chức', [
      { id: 'note', label: 'Ghi chú', hint: 'Để trống để xoá ghi chú', value: s.note, placeholder: 'Ví dụ: 21h phải về sớm', required: false, max: 150 },
    ]));
  }
  if (action === 'cancel') {
    service.cancelSignup(event, i.user.id);
    return show(i, replace('🚪 Đã rút báo danh. Muốn vào lại, chọn vai trò ở tin nhắn sự kiện.'));
  }
}
