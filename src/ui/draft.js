import { ChannelSelectMenuBuilder, ChannelType, EmbedBuilder, RoleSelectMenuBuilder } from 'discord.js';
import { allTemplates } from '../core/templates.js';
import { openTime, timeProblem } from '../publish.js';
import { dayLabel, dayOptions, hourOptions, minuteOptions, minutesText, toUnix } from '../core/time.js';
import { btn, roleLimit, roleText, row, select } from './common.js';
import { eventEmbed } from './event.js';

export const REPEATS = [
  [0, 'Không lặp lại', 'Chỉ diễn ra một lần'],
  [1, 'Hằng ngày', 'Tự đăng buổi tiếp theo sau khi kết thúc'],
  [7, 'Hằng tuần', 'Cùng thứ, cùng giờ mỗi tuần'],
  [14, '2 tuần một lần', 'Cùng thứ, cùng giờ, cách một tuần'],
];
export const repeatText = (days) => REPEATS.find(([v]) => v === days)?.[1] ?? `${days} ngày một lần`;
export const REMINDERS = [0, 10, 15, 30, 60, 120, 1440];
export const CLOSES = [0, 15, 30, 60, 120, 180, 360, 720, 1440, 2880, 4320, 10080];
export const DURATIONS = [30, 60, 90, 120, 180, 240, 300, 360, 480, 720, 1440];
export const MAX_CLOSE = 43200; // 30 ngày
export const MAX_DURATION = 10080; // 7 ngày

export const reminderOptions = (selected) =>
  REMINDERS.map((m) => ({ label: m ? `Nhắc trước ${minutesText(m)}` : 'Nhắc đúng giờ bắt đầu', value: String(m), default: selected.includes(m) }));

export const remindersText = (list) => list.map((m) => (m ? `trước ${minutesText(m)}` : 'đúng giờ')).join(', ') || 'không nhắc';

export function draftStart(draft, tz) {
  return toUnix(draft.date, draft.time, tz);
}

/** Danh sách việc còn thiếu trước khi đăng được. */
export function missing(draft, tz, now = Date.now()) {
  const out = [];
  if (!draft.roles.length) out.push('danh sách vai trò');
  if (!draft.title) out.push('tên');
  if (!draft.date) out.push('ngày');
  if (!draft.time) out.push('giờ');
  if (!draft.channelId) out.push('kênh đăng');
  const start = draftStart(draft, tz);
  if (start && start * 1000 <= now && start !== draft.originalStart) out.push('giờ ở tương lai (giờ đang chọn đã qua)');
  const problem = start && !draft.eventId && timeProblem(start, draft.closeMin, openTime(draft, start), now);
  if (problem) out.push(problem.replace(/\.$/, '').toLowerCase());
  return out;
}

export function draftPanel(db, draft, notice = '') {
  const tz = db.settings(draft.guildId).tz;
  if (draft.page === 'notify') return notifyPage(draft, notice);
  if (draft.page === 'more') return morePage(draft, notice);
  if (draft.page === 'time') return timePage(draft, tz, notice);
  return mainPage(db, draft, tz, notice);
}

const tick = (ok, text) => `${ok ? '✅' : '⬜'} ${text}`;

function mainPage(db, draft, tz, notice) {
  const lack = missing(draft, tz);
  const start = draftStart(draft, tz);
  const editing = Boolean(draft.eventId);
  const checklist = [
    tick(draft.roles.length, `**Vai trò:** ${draft.roles.length ? draft.roles.map((r) => `${roleText(r)} (${roleLimit(r)})`).join(', ') : 'chọn ở danh sách đầu tiên, hoặc chọn “Tự tạo vai trò riêng”'}`),
    tick(draft.title, `**Tên:** ${draft.title || 'bấm “Nội dung”'}`),
    tick(draft.date, `**Ngày:** ${draft.date ? dayLabel(draft.date, tz) : 'chọn ở danh sách “Ngày”'}`),
    tick(draft.time, `**Giờ bắt đầu:** ${draft.time ?? 'chọn giờ rồi chọn phút ở danh sách “Giờ bắt đầu”'}`),
    ...(start && !editing ? [`📢 **Mở báo danh:** ${openText(draft, start)} · 🔒 **Khoá:** ${draft.closeMin ? `<t:${start - draft.closeMin * 60}:f>` : 'khi bắt đầu'}`] : []),
    tick(draft.channelId, `**Đăng ở:** ${draft.channelId ? `<#${draft.channelId}>` : 'chọn kênh ở “Kênh & nhắc giờ”'}`),
    `🔔 **Nhắc người báo danh:** ${remindersText(draft.reminders)}`,
    `🔁 **Lặp lại:** ${repeatText(draft.everyDays)}`,
  ];
  const guide = new EmbedBuilder().setColor(lack.length ? 0xf0a020 : 0x3ba55d)
    .setTitle(editing ? '✏️ Sửa sự kiện' : '🪄 Tạo sự kiện mới')
    .setDescription(`${checklist.join('\n')}\n\n${lack.length ? `👉 Còn thiếu: **${lack.join(', ')}**` : `👉 Đủ rồi! Bấm **${editing ? 'Lưu thay đổi' : 'Đăng sự kiện'}** khi bạn sẵn sàng.`}`);
  const embeds = [guide];
  if (draft.roles.length && start && !editing) {
    embeds.push(eventEmbed({ ...draft, id: null, title: `${draft.title || 'Chưa đặt tên'} (xem trước)`.slice(0, 256), start, status: 'open', closed: false }, []));
  }
  const components = [];
  if (!editing) {
    components.push(row(select(`d:tpl:${draft.id}`, '① Chọn danh sách vai trò', [{ label: 'Tự tạo vai trò riêng', value: 'custom', description: 'Tự nhập tên, emoji và số chỗ cho từng vai trò', emoji: '✏️' }, ...allTemplates(db, draft.guildId).map((t) => ({
      label: t.name, value: t.id, description: (t.hint ?? 'Danh sách của server').slice(0, 100), emoji: t.emoji ?? '⭐', default: t.id === draft.templateId,
    }))])));
  }
  components.push(
    row(select(`d:day:${draft.id}`, '② Ngày', dayOptions(draft.date, tz))),
    row(draft.pickHour
      ? select(`d:time:${draft.id}`, `③ Chọn phút cho ${draft.pickHour} giờ`, minuteOptions(draft.pickHour, draft.time))
      : select(`d:time:${draft.id}`, '③ Giờ bắt đầu: chọn giờ, rồi chọn phút', hourOptions(draft.time))),
    row(
      btn(`d:info:${draft.id}`, 'Nội dung', { emoji: '✏️', style: draft.title ? 'Secondary' : 'Primary' }),
      btn(`d:roles:${draft.id}`, 'Vai trò & số lượng', { emoji: '👥' }),
      btn(`d:page:${draft.id}:time`, 'Thời gian', { emoji: '🕒' }),
      btn(`d:page:${draft.id}:notify`, 'Kênh & nhắc giờ', { emoji: '📢' }),
      btn(`d:page:${draft.id}:more`, 'Lặp lại & khác', { emoji: '🔁' }),
    ),
    row(
      btn(`d:go:${draft.id}`, editing ? 'Lưu thay đổi' : 'Đăng sự kiện', { emoji: '✅', style: 'Success', disabled: lack.length > 0 }),
      btn(`d:savetpl:${draft.id}`, 'Lưu danh sách vai trò', { emoji: '⭐', disabled: !draft.roles.length }),
      btn(`d:cancel:${draft.id}`, 'Bỏ', { emoji: '🗑️', style: 'Danger' }),
    ),
  );
  return { content: notice, embeds, components };
}

const backRow = (draft) => row(btn(`d:page:${draft.id}:main`, 'Xong, quay lại', { emoji: '⬅️', style: 'Primary' }));

function notifyPage(draft, notice) {
  const channel = new ChannelSelectMenuBuilder().setCustomId(`d:chan:${draft.id}`).setPlaceholder('Đăng sự kiện ở kênh nào?')
    .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement);
  if (draft.channelId) channel.setDefaultChannels(draft.channelId);
  const role = new RoleSelectMenuBuilder().setCustomId(`d:ping:${draft.id}`).setPlaceholder('Gọi (ping) ai khi đăng? Để trống là không gọi').setMinValues(0).setMaxValues(1);
  if (draft.pingRole) role.setDefaultRoles(draft.pingRole);
  const allowed = new RoleSelectMenuBuilder().setCustomId(`d:allow:${draft.id}`).setPlaceholder('Ai được báo danh? Để trống là tất cả').setMinValues(0).setMaxValues(20);
  if (draft.allowedRoles.length) allowed.setDefaultRoles(draft.allowedRoles);
  const reminders = reminderOptions(draft.reminders);
  const embed = new EmbedBuilder().setColor(0x5865f2).setTitle('📢 Kênh & nhắc giờ').setDescription([
    draft.eventId ? '**Kênh:** không đổi được sau khi đã đăng. Muốn chuyển kênh, hãy dùng “Nhân bản”.' : `**Kênh đăng:** ${draft.channelId ? `<#${draft.channelId}>` : 'chưa chọn'}`,
    `**Gọi khi đăng:** ${draft.pingRole ? (draft.pingRole === draft.guildId ? '@everyone' : `<@&${draft.pingRole}>`) : 'không gọi ai'}`,
    `**Nhắc giờ:** ${remindersText(draft.reminders)}`,
    `**Ai được báo danh:** ${draft.allowedRoles.length ? draft.allowedRoles.map((r) => `<@&${r}>`).join(', ') : 'tất cả'}`,
    '\nBot sẽ nhắc tên những người trong danh sách chính thức, ngay tại kênh đăng.',
  ].join('\n'));
  return {
    content: notice,
    embeds: [embed],
    components: [
      ...(draft.eventId ? [] : [row(channel)]), row(role),
      row(select(`d:rem:${draft.id}`, 'Nhắc trước bao lâu? Có thể chọn nhiều', reminders, { min: 0, max: reminders.length })),
      row(allowed),
      backRow(draft),
    ],
  };
}

const CUSTOM = { label: 'Tự nhập thời gian khác…', value: 'custom', emoji: '✏️' };
export const OPENS = [60, 180, 360, 720, 1440, 2880, 4320, 5760, 7200, 10080];
const list = (values, chosen, label) => [...new Set([...values, chosen])].sort((a, b) => a - b)
  .map((m) => ({ label: label(m), value: String(m), default: m === chosen }));

function openText(draft, start) {
  const at = openTime(draft, start);
  return at && at * 1000 > Date.now() ? `<t:${at}:f> (<t:${at}:R>)` : 'ngay khi bấm Đăng';
}

/** Các mốc thời gian, tách riêng: mở báo danh → khoá báo danh → bắt đầu → kết thúc. */
function timePage(draft, tz, notice) {
  const start = draftStart(draft, tz);
  const at = (sec) => (sec ? `<t:${sec}:f>` : '—');
  const lines = [
    `📢 **Mở báo danh** (bot đăng tin + tạo sự kiện Discord): ${draft.eventId ? 'đã đăng' : start ? openText(draft, start) : 'chọn giờ bắt đầu trước'}`,
    `🔒 **Khoá báo danh:** ${start ? (draft.closeMin ? `${at(start - draft.closeMin * 60)} (trước ${minutesText(draft.closeMin)})` : `${at(start)} (khi bắt đầu)`) : '—'}`,
    `🕒 **Bắt đầu sự kiện:** ${at(start)}`,
    `🏁 **Kết thúc:** ${start ? `${at(start + draft.duration * 60)} (kéo dài ${minutesText(draft.duration)})` : '—'}`,
  ];
  const embed = new EmbedBuilder().setColor(0x22b8cf).setTitle('🕒 Thời gian').setDescription(`${lines.join('\n')}\n\nNgày và giờ bắt đầu chọn ở trang chính. Không có mốc phù hợp thì chọn **Tự nhập…**`);
  const openOpts = [
    { label: 'Mở báo danh ngay khi bấm Đăng', value: 'now', emoji: '⚡', default: !draft.openAt && !draft.openAhead },
    ...(draft.openAt ? [{ label: `Mở lúc đã nhập`, value: 'keep', emoji: '📌', default: true }] : []),
    ...OPENS.map((m) => ({ label: `Mở trước giờ bắt đầu ${minutesText(m)}`, value: String(m), default: !draft.openAt && draft.openAhead === m })),
    ...(draft.openAhead && !OPENS.includes(draft.openAhead) && !draft.openAt ? [{ label: `Mở trước giờ bắt đầu ${minutesText(draft.openAhead)}`, value: String(draft.openAhead), default: true }] : []),
    { label: 'Tự nhập ngày giờ mở báo danh…', value: 'custom', emoji: '✏️' },
  ];
  return {
    content: notice,
    embeds: [embed],
    components: [
      ...(draft.eventId ? [] : [row(select(`d:open:${draft.id}`, '📢 Khi nào mở báo danh (đăng tin)?', openOpts))]),
      row(select(`d:close:${draft.id}`, '🔒 Khi nào khoá báo danh?', [...list(CLOSES, draft.closeMin, (m) => (m ? `Khoá báo danh trước giờ bắt đầu ${minutesText(m)}` : 'Khoá báo danh khi sự kiện bắt đầu')), CUSTOM])),
      row(select(`d:dur:${draft.id}`, '🏁 Sự kiện kéo dài bao lâu?', [...list(DURATIONS, draft.duration, (m) => `Kéo dài ${minutesText(m)}`), CUSTOM])),
      row(btn(`d:when:${draft.id}`, 'Gõ ngày giờ bắt đầu', { emoji: '⌨️' })),
      backRow(draft),
    ],
  };
}

function morePage(draft, notice) {
  const embed = new EmbedBuilder().setColor(0x5865f2).setTitle('🔁 Lặp lại & tuỳ chọn khác')
    .setDescription('Không bắt buộc. Các mốc giờ (mở báo danh, khoá, kéo dài) nằm ở nút **🕒 Thời gian**.');
  return {
    content: notice,
    embeds: [embed],
    components: [
      ...(draft.eventId ? [] : [row(select(`d:rep:${draft.id}`, 'Có lặp lại không?', REPEATS.map(([value, label, description]) => ({ value: String(value), label, description, default: draft.everyDays === value }))))]),
      row(
        btn(`d:dev:${draft.id}`, `Tạo ở mục Sự kiện của Discord: ${draft.discordEvent ? 'BẬT' : 'TẮT'}`, { emoji: '📅', style: draft.discordEvent ? 'Success' : 'Secondary' }),
        ...(draft.eventId ? [] : [btn(`d:thread:${draft.id}`, `Chủ đề thảo luận: ${draft.thread ? 'BẬT' : 'TẮT'}`, { emoji: '🧵', style: draft.thread ? 'Success' : 'Secondary' })]),
      ),
      backRow(draft),
    ],
  };
}
