import { ChannelSelectMenuBuilder, ChannelType, EmbedBuilder, MessageFlags, PermissionFlagsBits as P, RoleSelectMenuBuilder } from 'discord.js';
import { nowIn } from '../core/time.js';
import { btn, replace, row, secret, select } from '../ui/common.js';
import { allTemplates, deleteTemplate, restoreTemplates } from '../core/templates.js';
import { reminderOptions, remindersText } from '../ui/draft.js';

export const ZONES = [
  ['Asia/Ho_Chi_Minh', 'Việt Nam'], ['Asia/Tokyo', 'Nhật Bản'], ['Asia/Seoul', 'Hàn Quốc'], ['Asia/Taipei', 'Đài Loan / Trung Quốc'], ['Asia/Singapore', 'Singapore'],
  ['Australia/Sydney', 'Úc (Sydney)'], ['Europe/London', 'Anh'], ['Europe/Berlin', 'Đức / Pháp'], ['America/New_York', 'Mỹ (bờ Đông)'], ['America/Los_Angeles', 'Mỹ (bờ Tây)'],
];

function panel(db, guild, page = 'main', notice = '') {
  const guildId = guild.id;
  const s = db.settings(guildId);
  // Bỏ qua vai trò/kênh đã bị xoá khỏi server, nếu không Discord sẽ từ chối hiển thị bảng.
  s.managerRoles = s.managerRoles.filter((r) => guild.roles.cache.has(r));
  s.allowedRoles = s.allowedRoles.filter((r) => guild.roles.cache.has(r));
  if (!guild.channels.cache.has(s.channelId)) s.channelId = null;
  const embed = new EmbedBuilder().setColor(0x5865f2).setTitle('⚙️ Cài đặt bot').setDescription([
    `👑 **Ai được tạo & quản lý:** người có quyền Quản lý sự kiện/server${s.managerRoles.length ? ', ' + s.managerRoles.map((r) => `<@&${r}>`).join(', ') : ''}`,
    `🙌 **Cho mọi người tự tạo sự kiện:** ${s.everyoneCreates ? 'BẬT' : 'TẮT'}`,
    `📢 **Kênh đăng mặc định:** ${s.channelId ? `<#${s.channelId}>` : 'kênh đang gõ lệnh'}`,
    `🔔 **Nhắc mặc định:** ${remindersText(s.reminders)}`,
    `💌 **Nhắn riêng khi được lên từ hàng chờ:** ${s.dm ? 'BẬT' : 'TẮT'}`,
    `📋 **Danh sách vai trò mặc định:** ${allTemplates(db, guildId).find((t) => t.id === s.defaultTemplate)?.name ?? 'không có'}`,
    `🛡️ **Ai được báo danh (mặc định):** ${s.allowedRoles.length ? s.allowedRoles.map((r) => `<@&${r}>`).join(', ') : 'tất cả'}`,
    `🌏 **Múi giờ:** ${ZONES.find(([z]) => z === s.tz)?.[1] ?? s.tz} (bây giờ là ${nowIn(s.tz).toFormat('HH:mm')})`,
  ].join('\n'));
  if (page === 'more') {
    const templates = allTemplates(db, guildId);
    const allowed = new RoleSelectMenuBuilder().setCustomId('s:allow').setPlaceholder('Vai trò được báo danh mặc định (trống = tất cả)').setMinValues(0).setMaxValues(20);
    if (s.allowedRoles.length) allowed.setDefaultRoles(s.allowedRoles);
    return replace(notice, [
      row(select('s:tz', 'Múi giờ', ZONES.map(([value, label]) => ({ value, label: `${label} (${nowIn(value).toFormat('HH:mm')})`, default: value === s.tz })))),
      row(select('s:deftpl', 'Danh sách vai trò mặc định', [{ label: 'Không dùng mặc định', value: 'none', default: !s.defaultTemplate }, ...allTemplates(db, guildId).map((t) => ({ label: t.name, value: t.id, emoji: t.emoji ?? '⭐', default: t.id === s.defaultTemplate }))])),
      row(allowed),
      ...(templates.length || s.hiddenTemplates.length ? [row(select('s:deltpl', 'Xoá một danh sách vai trò', [
        ...templates.map((t) => ({ label: `Xoá: ${t.name}`, value: t.id, emoji: '🗑️', description: t.custom ? 'Danh sách của server' : 'Danh sách có sẵn' })),
        ...(s.hiddenTemplates.length ? [{ label: `Khôi phục ${s.hiddenTemplates.length} danh sách có sẵn đã xoá`, value: 'restore', emoji: '↩️' }] : []),
      ]))] : []),
      row(btn('s:main', 'Quay lại', { emoji: '⬅️', style: 'Primary' })),
    ], [embed]);
  }
  const roles = new RoleSelectMenuBuilder().setCustomId('s:roles').setPlaceholder('Vai trò được tạo & quản lý sự kiện').setMinValues(0).setMaxValues(10);
  if (s.managerRoles.length) roles.setDefaultRoles(s.managerRoles);
  const channel = new ChannelSelectMenuBuilder().setCustomId('s:channel').setPlaceholder('Kênh đăng mặc định (bỏ trống = kênh đang gõ lệnh)')
    .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setMinValues(0).setMaxValues(1);
  if (s.channelId) channel.setDefaultChannels(s.channelId);
  const options = reminderOptions(s.reminders);
  return replace(notice, [
    row(roles), row(channel),
    row(select('s:rem', 'Nhắc mặc định', options, { min: 0, max: options.length })),
    row(
      btn('s:everyone', `Mọi người tự tạo: ${s.everyoneCreates ? 'BẬT' : 'TẮT'}`, { emoji: '🙌', style: s.everyoneCreates ? 'Success' : 'Secondary' }),
      btn('s:dm', `Nhắn riêng: ${s.dm ? 'BẬT' : 'TẮT'}`, { emoji: '💌', style: s.dm ? 'Success' : 'Secondary' }),
      btn('s:more', 'Vai trò & múi giờ', { emoji: '🌏' }),
    ),
  ], [embed]);
}

export const cmdSettings = (ctx, i) => (i.memberPermissions.has(P.ManageGuild)
  ? i.reply({ ...panel(ctx.db, i.guild), flags: MessageFlags.Ephemeral })
  : i.reply(secret('Chỉ người có quyền **Quản lý máy chủ** mới dùng được lệnh này.')));

export async function handleSettings({ db }, i, [action]) {
  if (!i.memberPermissions.has(P.ManageGuild)) return i.update(replace('Bạn không còn quyền Quản lý máy chủ.'));
  const g = i.guildId;
  const s = db.settings(g);
  const save = (patch, page, notice) => {
    db.saveSettings(g, patch);
    return i.update(panel(db, i.guild, page, notice ?? '✅ Đã lưu.'));
  };
  switch (action) {
    case 'roles': return save({ managerRoles: i.values });
    case 'channel': return save({ channelId: i.values[0] ?? null });
    case 'rem': return save({ reminders: i.values.map(Number).sort((a, b) => b - a) });
    case 'everyone': return save({ everyoneCreates: !s.everyoneCreates });
    case 'dm': return save({ dm: !s.dm });
    case 'deftpl': return save({ defaultTemplate: i.values[0] === 'none' ? null : i.values[0] }, 'more');
    case 'allow': return save({ allowedRoles: i.values }, 'more');
    case 'tz': return save({ tz: i.values[0] }, 'more');
    case 'deltpl':
      if (i.values[0] === 'restore') {
        restoreTemplates(db, g);
        return i.update(panel(db, i.guild, 'more', '↩️ Đã khôi phục các danh sách có sẵn.'));
      }
      deleteTemplate(db, g, i.values[0]);
      return i.update(panel(db, i.guild, 'more', '🗑️ Đã xoá danh sách. Các sự kiện đã đăng không bị ảnh hưởng.'));
    case 'more': return i.update(panel(db, i.guild, 'more'));
    default: return i.update(panel(db, i.guild));
  }
}
