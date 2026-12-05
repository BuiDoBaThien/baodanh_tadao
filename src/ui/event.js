import { EmbedBuilder } from 'discord.js';
import { noCustomEmoji } from '../core/emoji.js';
import { buildRoster, lockedAt, phaseOf } from '../core/roster.js';
import { btn, clean, row, select } from './common.js';

const BLANK = '​';
const NOTICE = {
  started: '▶️ **Đang diễn ra**',
  ended: '🏁 **Đã kết thúc**',
};

const utc = (sec) => new Date(sec * 1000).toISOString().replace(/[-:]|\.\d{3}/g, '');
export function calendarUrl(e) {
  const p = new URLSearchParams({ action: 'TEMPLATE', text: noCustomEmoji(e.title).slice(0, 60), dates: `${utc(e.start)}/${utc(e.start + e.duration * 60)}` });
  return `https://calendar.google.com/calendar/render?${p}`;
}

const tail = (s) => `${s.status === 'late' ? ' ⏰' : ''}${s.class ? ` · ${clean(s.class, 20)}` : ''}${s.note ? ' 💬' : ''}`;

/** Ghép các mục tới khi chạm giới hạn, phần còn lại ghi "… và N người nữa". */
function fit(items, cap, sep = '\n') {
  let out = '';
  for (let i = 0; i < items.length; i++) {
    if (out.length + items[i].length + sep.length > cap - 25) return `${out}… và ${items.length - i} người nữa`;
    out += items[i] + (i < items.length - 1 ? sep : '');
  }
  return out;
}

function rosterFields(event, roster, cap, withEmoji) {
  const num = (s) => `\`${roster.number.get(s.user_id)}\``;
  const fields = roster.roles.map(({ role, main, wait }) => {
    const icon = role.emoji ? `${role.emoji} ` : '';
    const line = (prefix) => (s) => `${prefix}${num(s)} **${clean(s.name)}**${tail(s)}`;
    const room = wait.length ? Math.floor(cap * 0.7) : cap;
    let lines = main.map(line(withEmoji ? icon : ''));
    // Cột quá dài: bỏ emoji ở từng dòng trước khi phải cắt bớt tên.
    if (lines.join('\n').length > room - 25) lines = main.map(line(''));
    let value = fit(lines, room) || BLANK;
    if (wait.length) value += `\n⏳ ${fit(wait.map(line('')), Math.floor(cap * 0.3), ', ')}`;
    return { name: `${icon}__${role.name}__ (${main.length}${role.limit ? `/${role.limit}` : ''})`, value, inline: true };
  });
  const icons = new Map(event.roles.map((r) => [r.id, r.emoji]));
  for (const { status, list } of roster.groups) {
    if (!list.length) continue;
    const people = list.map((s) => `${s.status === 'bench' && icons.get(s.role_id) ? `${icons.get(s.role_id)} ` : ''}${num(s)} **${clean(s.name)}**${s.note ? ' 💬' : ''}`);
    fields.push({ name: BLANK, value: `${status.emoji ? `${status.emoji} ` : ''}${status.label} (${list.length}) : ${fit(people, cap - 60, ', ')}`, inline: false });
  }
  return fields;
}

export function eventEmbed(event, signups, { webUrl = null } = {}) {
  const roster = buildRoster(event, signups);
  const phase = phaseOf(event);
  const limited = event.roles.length > 0 && event.roles.every((r) => r.limit);
  const total = limited ? `/${event.roles.reduce((n, r) => n + r.limit, 0)}` : '';
  const extra = roster.bench.length + roster.wait.length;
  const busy = roster.groups.find((g) => g.status.key === 'no');
  const head = [
    { name: BLANK, value: `🚩 ${clean(event.leaderName ?? event.creatorName)}\n🗓️ <t:${event.start}:D>`, inline: true },
    { name: BLANK, value: `👥 **${roster.main.length}${total}** báo danh${extra ? ` (+${extra} dự bị)` : ''}\n🕒 <t:${event.start}:t>`, inline: true },
    { name: BLANK, value: `${busy ? `${busy.status.emoji ?? '🚫'} **${busy.list.length}** báo bận` : '🚫 **0** báo bận'}\n⏳ <t:${event.start}:R>${event.closeMin && phase === 'open' ? `\n🔒 khoá <t:${event.start - event.closeMin * 60}:R>` : ''}`, inline: true },
  ];
  const foot = [
    webUrl && event.id ? `[Xem trên web](${webUrl}/#/g/${event.guildId}/e/${event.id})` : null,
    phase !== 'open' && event.id ? `🔒 Đã khoá báo danh từ: <t:${lockedAt(event)}:f>` : null,
  ].filter(Boolean);
  const links = foot.length ? [{ name: BLANK, value: foot.join(' | ') }] : [];
  const description = [event.description, NOTICE[phase]].filter(Boolean).join('\n\n');

  for (let cap = 1000, withEmoji = true; ;) {
    const embed = new EmbedBuilder().setColor(phase === 'ended' ? 0x747f8d : Number.parseInt(event.color.slice(1), 16)).setTitle(event.title)
      .addFields([...head, ...rosterFields(event, roster, cap, withEmoji), ...links]);
    if (description) embed.setDescription(description);
    if (event.image) embed.setImage(event.image);
    if (embed.length <= 5900 || cap <= 100) return embed;
    if (withEmoji) withEmoji = false;
    else cap -= 100;
  }
}

export function eventMessage(event, signups, opts) {
  return { embeds: [eventEmbed(event, signups, opts)], components: eventButtons(event, signups) };
}

const roleOption = (event) => (r) => {
  const { role, main, wait } = r;
  const state = !role.limit ? `${main.length} người` : main.length < role.limit ? `${main.length}/${role.limit} chỗ` : `Đã đủ, vào hàng chờ${wait.length ? ` (${wait.length} người chờ)` : ''}`;
  return { label: role.name, value: role.id, description: state, ...(role.emoji ? { emoji: role.emoji } : {}) };
};

function eventButtons(event, signups) {
  const phase = phaseOf(event);
  if (phase === 'ended') return [];
  const id = event.id;
  const roster = buildRoster(event, signups);
  const rows = [];
  if (phase === 'open') {
    const leave = { label: 'Rút báo danh', value: 'leave', description: 'Xoá tên bạn khỏi sự kiện này', emoji: '🚪' };
    rows.push(event.roles.length === 1
      ? row(btn(`e:role:${id}:${event.roles[0].id}`, event.roles[0].name, { emoji: event.roles[0].emoji, style: 'Success' }), btn(`e:leave:${id}`, 'Rút báo danh', { emoji: '🚪' }))
      : row(select(`e:pick:${id}`, 'Chọn phái để báo danh (chọn lại để đổi)', [...roster.roles.map(roleOption(event)), leave])));
  }
  const manage = btn(`e:mg:${id}`, 'Quản lý', { emoji: '⚙️' });
  if (phase !== 'open') {
    // Đã chốt danh sách: khoá hẳn, chỉ người quản lý mở lại được.
    const closed = select(`e:closed:${id}`, '🔒 Sự kiện đã khoá báo danh.', [{ label: 'Đã khoá báo danh', value: 'closed' }]).setDisabled(true);
    rows.push(row(closed), row(manage));
    return rows;
  }
  const buttons = event.statuses.map((s) => btn(`e:st:${id}:${s.key}`, s.label, { emoji: s.emoji }));
  if (buttons.length < 5) rows.push(row(...buttons, manage));
  else rows.push(row(...buttons), row(manage));
  return rows;
}
