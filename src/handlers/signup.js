import { ButtonBuilder, ButtonStyle, MessageFlags } from 'discord.js';
import { blockedFrom, buildRoster, phaseOf } from '../core/roster.js';
import { going, statusOf } from '../core/status.js';
import { btn, clean, modal, replace, roleText, row, secret, select } from '../ui/common.js';
import { calendarUrl } from '../ui/event.js';

const me = (i) => ({ id: i.user.id, name: i.member.displayName });
const fromPublic = (i) => !i.message?.flags?.has(MessageFlags.Ephemeral);
/** Bảng riêng tư thì cập nhật tại chỗ; từ tin nhắn sự kiện thì trả lời riêng. */
const show = (i, data) => (fromPublic(i) ? i.reply({ ...data, flags: MessageFlags.Ephemeral }) : i.update(data));

/**
 * Báo danh vừa thay đổi. Nếu bấm từ tin nhắn sự kiện thì sửa ngay tin nhắn đó trong cùng lượt bấm
 * (danh sách tên đổi tức thì, ô chọn phái trở về trống để chọn lại được), rồi gửi riêng lời xác nhận.
 */
async function changed(ctx, i, event, data) {
  if (!fromPublic(i)) return i.update(data);
  ctx.service.flush(event.id);
  await i.update(ctx.service.render(event.id));
  return i.followUp({ ...data, flags: MessageFlags.Ephemeral });
}

function statusText(event, key) {
  const s = statusOf(event, key);
  return `${s.emoji ? `${s.emoji} ` : ''}**${s.label}**`;
}

export function personalPanel(db, event, userId, lead = '') {
  const s = db.signup(event.id, userId);
  const phase = phaseOf(event);
  if (!s) {
    const text = phase === 'open' ? 'Bạn chưa báo danh. Chọn phái ở tin nhắn sự kiện nhé.' : 'Bạn không báo danh sự kiện này.';
    return replace([lead, lead ? '' : text].filter(Boolean).join('\n'));
  }
  const id = event.id;
  const role = event.roles.find((r) => r.id === s.role_id);
  const roster = buildRoster(event, db.signups(id));
  const active = going(s);
  const lines = [lead];
  if (active && role) {
    const pos = roster.roles.find((r) => r.role.id === role.id).wait.findIndex((w) => w.user_id === userId);
    lines.push(`Bạn: ${roleText(role)}${s.class ? ` · ${clean(s.class, 30)}` : ''}${s.status === 'late' ? ' · ⏰ Đến trễ' : ''}`);
    lines.push(pos < 0 ? '✅ Có tên trong danh sách chính thức.' : `⏳ Vai trò đã đủ người, bạn đang **chờ thứ ${pos + 1}**. Có người rút là bạn tự được lên.`);
  } else lines.push(`Bạn: ${statusText(event, s.status)}`);
  if (s.note) lines.push(`💬 ${clean(s.note, 200)}`);
  if (phase === 'open') lines.push('-# Muốn đổi phái, chọn lại ở tin nhắn sự kiện: tên bạn sẽ chuyển sang mục mới.');

  const components = [];
  if (phase !== 'ended') {
    if (phase === 'open' && active && role?.classes.length) {
      components.push(row(select(`p:class:${id}:${role.id}:${s.status}`, 'Đổi lựa chọn con', role.classes.map((c) => ({ label: c, value: c, default: c === s.class })))));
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

const chooseClass = (event, role, status) => replace(`Bạn chọn gì cho ${roleText(role)}? Bot sẽ nhớ cho lần sau.`, [
  row(select(`p:class:${event.id}:${role.id}:${status}`, 'Chọn', role.classes.map((c) => ({ label: c, value: c })))),
]);

/** Kết quả: { data } nếu chỉ cần trả lời, { data, changed: true } nếu danh sách đã đổi. */
function join(ctx, i, event, roleId, status, cls = null) {
  const { db, service } = ctx;
  const blocked = blockedFrom(event, i.member.roles.cache);
  if (blocked) return { data: replace(blocked) };
  const role = event.roles.find((r) => r.id === roleId);
  if (!role) return { data: replace('Vai trò này vừa bị đổi. Hãy chọn lại ở tin nhắn sự kiện.') };
  const before = db.signup(event.id, i.user.id);
  let chosen = null;
  if (role.classes.length) {
    if (cls && !role.classes.includes(cls)) return { data: chooseClass(event, role, status) };
    const remembered = before?.role_id === roleId && before.class ? before.class : db.pref(event.guildId, i.user.id, role.name);
    chosen = cls ?? (role.classes.includes(remembered) ? remembered : null);
    if (!chosen) return { data: chooseClass(event, role, status) };
    db.setPref(event.guildId, i.user.id, role.name, chosen);
  }
  service.setSignup(event, me(i), { role_id: roleId, class: chosen, status });
  const old = going(before) && event.roles.find((r) => r.id === before.role_id);
  const lead = old && old.id !== roleId ? `🔁 Đã chuyển từ ${roleText(old)} sang ${roleText(role)}.` : `✅ Đã báo danh ${roleText(role)}.`;
  return { data: personalPanel(db, event, i.user.id, lead), changed: true };
}

/** Báo trễ: giữ vai trò hiện có, nếu chưa có thì hỏi vai trò. */
function late(ctx, i, event) {
  const { db, service } = ctx;
  const s = db.signup(event.id, i.user.id);
  if (going(s) && event.roles.some((r) => r.id === s.role_id)) {
    service.setSignup(event, me(i), { status: 'late' });
    return { data: personalPanel(db, event, i.user.id, '⏰ Đã báo bạn **đến trễ**.'), changed: true };
  }
  if (phaseOf(event) !== 'open') return { data: replace('🔒 Đã khoá sổ nên không báo danh mới được. Hãy liên hệ người tổ chức.') };
  if (event.roles.length === 1) return join(ctx, i, event, event.roles[0].id, 'late');
  return { data: chooseRole(event, 'late', '⏰ Bạn sẽ đến trễ và chơi vai trò nào?') };
}

function leave(ctx, i, event) {
  if (!ctx.db.signup(event.id, i.user.id)) return { data: replace('Bạn chưa báo danh sự kiện này.') };
  ctx.service.cancelSignup(event, i.user.id);
  return { data: replace('🚪 Đã rút báo danh. Muốn vào lại, chọn phái ở tin nhắn sự kiện.'), changed: true };
}

function loadEvent(ctx, i, id) {
  const event = ctx.db.event(id);
  return event?.guildId === i.guildId ? event : null;
}

const LOCKED = replace('🔒 Đã khoá sổ báo danh. Bạn vẫn có thể báo trễ hoặc báo vắng; cần đổi khác hãy liên hệ người tổ chức.');

async function finish(ctx, i, event, result) {
  return result.changed ? changed(ctx, i, event, result.data) : show(i, result.data);
}

export async function handleEvent(ctx, i, [action, id, arg]) {
  const event = loadEvent(ctx, i, id);
  if (!event) return i.reply(secret('Sự kiện này không còn nữa.'));
  if (action === 'me') return show(i, personalPanel(ctx.db, event, i.user.id));
  const phase = phaseOf(event);
  if (phase === 'ended') {
    ctx.service.refreshSoon(event.id);
    return i.reply(secret('Sự kiện đã kết thúc.'));
  }
  const pickValue = action === 'pick' ? i.values[0] : null;
  if (action === 'leave' || pickValue === 'leave') return finish(ctx, i, event, leave(ctx, i, event));
  if (action === 'role' || action === 'pick') {
    if (phase !== 'open') return show(i, LOCKED);
    return finish(ctx, i, event, join(ctx, i, event, pickValue ?? arg, 'go'));
  }
  if (action === 'st') {
    if (arg === 'late') return finish(ctx, i, event, late(ctx, i, event));
    if (arg !== 'no' && !event.statuses.some((s) => s.key === arg)) return show(i, replace('Mục này vừa bị đổi. Hãy chọn lại ở tin nhắn sự kiện.'));
    if (phase !== 'open' && arg !== 'no') return show(i, LOCKED);
    const blocked = arg !== 'no' && blockedFrom(event, i.member.roles.cache);
    if (blocked) return show(i, replace(blocked));
    ctx.service.setSignup(event, me(i), { status: arg });
    return changed(ctx, i, event, personalPanel(ctx.db, event, i.user.id, `Đã ghi nhận: ${statusText(event, arg)}.`));
  }
  return undefined;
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
    const result = action === 'role'
      ? join(ctx, i, event, i.values[0], arg === 'late' ? 'late' : 'go')
      : join(ctx, i, event, arg, arg2 === 'late' ? 'late' : 'go', i.values[0]);
    return show(i, result.data);
  }
  if (!s) return show(i, personalPanel(db, event, i.user.id));
  if (action === 'late') return show(i, late(ctx, i, event).data);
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
  if (action === 'cancel') return show(i, leave(ctx, i, event).data);
  return undefined;
}
