import { AttachmentBuilder, EmbedBuilder, MessageFlags, RoleSelectMenuBuilder, UserSelectMenuBuilder } from 'discord.js';
import { buildRoster, phaseOf } from '../core/roster.js';
import { btn, clean, modal, replace, roleText, row, secret, select } from '../ui/common.js';
import { draftPanel } from '../ui/draft.js';
import { draftFromEvent } from './draft.js';

function panel(db, event, notice = '') {
  const id = event.id;
  const roster = buildRoster(event, db.signups(id));
  const ended = phaseOf(event) === 'ended';
  const text = [
    notice, `### ⚙️ Quản lý: ${event.title}`,
    [`👥 ${roster.main.length} chính thức`, `⏳ ${roster.wait.length} chờ`, ...roster.groups.map(({ status, list }) => `${status.emoji ?? ''} ${list.length} ${status.label.toLowerCase()}`)].join(' · '),
    event.seriesId && db.series(event.seriesId)?.active ? '🔁 Thuộc lịch lặp. Sửa ở đây chỉ đổi buổi này; sửa cả lịch lặp ở trang web.' : '',
  ].filter(Boolean).join('\n');
  return replace(text, [
    row(
      btn(`m:edit:${id}`, 'Sửa sự kiện', { emoji: '✏️', style: 'Primary', disabled: ended }),
      btn(`m:lock:${id}`, event.closed ? 'Mở lại báo danh' : 'Khoá báo danh', { emoji: event.closed ? '🔓' : '🔒', disabled: ended }),
      btn(`m:ping:${id}`, 'Gọi mọi người', { emoji: '📣', disabled: ended || !roster.main.length }),
    ),
    row(
      btn(`m:add:${id}`, 'Thêm người', { emoji: '➕', disabled: ended }),
      btn(`m:kick:${id}`, 'Gỡ người', { emoji: '➖', disabled: ended }),
      btn(`m:list:${id}`, 'Danh sách & ghi chú', { emoji: '📋' }),
      btn(`m:csv:${id}`, 'Xuất file Excel', { emoji: '📤' }),
      btn(`m:who:${id}`, 'Ai chưa báo danh?', { emoji: '🔎', disabled: ended }),
    ),
    row(
      btn(`m:copy:${id}`, 'Nhân bản', { emoji: '🧬' }),
      btn(`m:del:${id}`, 'Xoá sự kiện', { emoji: '🗑️', style: 'Danger' }),
    ),
  ]);
}

const back = (id) => btn(`m:home:${id}`, 'Quay lại', { emoji: '⬅️' });

export function rows(event, signups) {
  const r = buildRoster(event, signups);
  const names = new Map(event.roles.map((x) => [x.id, x.name]));
  return [
    ...r.roles.flatMap(({ role, main, wait }) => [
      ...main.map((s) => [role.name, s.status === 'late' ? 'Đến trễ' : 'Chính thức', s]),
      ...wait.map((s) => [role.name, 'Hàng chờ', s]),
    ]),
    ...r.groups.flatMap(({ status, list }) => list.map((s) => [names.get(s.role_id) ?? '', status.label, s])),
  ];
}

// Chặn công thức Excel trong tên/ghi chú do thành viên tự nhập.
const cell = (v) => `"${String(v ?? '').replace(/^([=+\-@\t\r])/, "'$1").replace(/"/g, '""')}"`;
export function toCsv(event, signups) {
  const lines = rows(event, signups).map(([role, state, s]) => [s.name, role, s.class, state, s.note, s.user_id].map(cell).join(','));
  return '﻿' + ['Tên,Vai trò,Phái,Trạng thái,Ghi chú,ID Discord', ...lines].join('\r\n');
}

function userPicker(id, placeholder) {
  return row(new UserSelectMenuBuilder().setCustomId(id).setPlaceholder(placeholder).setMinValues(1).setMaxValues(1));
}

const BLANK = '​';

/**
 * Chia danh sách tên thành nhiều cột (ô inline của embed, 3 cột một hàng) để vai trò đông người vẫn dễ đọc.
 * Tối đa 24 cột; quá giới hạn ký tự của Discord thì ghi "… và N người nữa".
 */
export function missingColumns(names, { perColumn = 15, budget = 5400 } = {}) {
  const lines = names.map((n, i) => `\`${i + 1}\` ${clean(n, 28)}`);
  let per = Math.min(perColumn, Math.max(1, Math.ceil(lines.length / 3)));
  if (Math.ceil(lines.length / per) > 23) per = Math.ceil(lines.length / 23);
  const fields = [];
  let used = 0;
  let i = 0;
  while (i < lines.length) {
    let chunk = lines.slice(i, i + per);
    while (chunk.length > 1 && chunk.join('\n').length > 1000) chunk = chunk.slice(0, -1);
    const value = chunk.join('\n');
    if (used + value.length > budget || fields.length >= 23) break;
    used += value.length;
    fields.push({ name: BLANK, value, inline: true });
    i += chunk.length;
  }
  if (i < lines.length) {
    fields.push({ name: BLANK, value: `… và **${lines.length - i}** người nữa. Bấm **Nhắc** để gọi tất cả, hoặc xem đủ trên web.`, inline: false });
  }
  return fields;
}

/** Bảng liệt kê thành viên của một vai trò chưa báo danh. */

export async function missingPanel({ service }, guild, event, roleId) {
  const id = event.id;
  let result;
  try {
    result = await service.notSignedUp(event, guild, roleId);
  } catch (e) {
    if (!e.friendly) throw e;
    return replace(`⚠️ ${e.message}`, [row(back(id))]);
  }
  const { total, missing } = result;
  const role = roleId === guild.id ? '@everyone' : `<@&${roleId}>`;
  const embed = new EmbedBuilder().setColor(missing.length ? 0xf0a020 : 0x3ba55d).setTitle(`🔎 Chưa báo danh: ${event.title}`.slice(0, 256))
    .setDescription(`${role}: **${missing.length}** chưa báo danh / ${total} thành viên${missing.length ? '' : '\n✅ Mọi người đã báo danh đủ!'}`);
  if (missing.length) embed.addFields(missingColumns(missing.map((m) => m.displayName)));
  return replace('', [
    row(...(missing.length ? [btn(`m:nag:${id}:${roleId}`, `Nhắc ${missing.length} người này`, { emoji: '📣', style: 'Primary' })] : []), back(id)),
  ], [embed]);
}

export async function handleManage(ctx, i, [action, id, userId]) {
  const { db, service } = ctx;
  const event = db.event(id);
  const gone = !event || event.guildId !== i.guildId;
  const ephemeral = i.message?.flags?.has(MessageFlags.Ephemeral);
  if (gone || !service.canManage(event, i.member)) {
    const text = gone ? 'Sự kiện này không còn nữa.' : '⚙️ Chỉ người tạo sự kiện hoặc quản lý mới dùng được mục này.';
    return ephemeral ? i.update(replace(text)) : i.reply(secret(text));
  }
  if (action === 'open') return i.reply({ ...panel(db, event), flags: MessageFlags.Ephemeral });
  const home = (notice) => i.update(panel(db, db.event(id), notice));
  if (phaseOf(event) === 'ended' && !['home', 'list', 'csv', 'copy', 'del', 'del2', 'del3'].includes(action)) return home('🏁 Sự kiện đã kết thúc.');

  switch (action) {
    case 'home': return home();
    case 'edit': return i.update(draftPanel(db, draftFromEvent(db, i, event, { edit: true })));
    case 'copy':
      if (!service.canCreate(i.member)) return home('⚠️ Bạn chưa có quyền tạo sự kiện mới.');
      return i.update(draftPanel(db, draftFromEvent(db, i, event, { edit: false }), '🧬 Đã nhân bản. Chọn ngày mới rồi đăng.'));
    case 'lock':
      db.updateEvent(id, { closed: !event.closed, closedAt: event.closed ? null : Math.floor(Date.now() / 1000) });
      service.refreshSoon(event.id);
      return home(event.closed ? '🔓 Đã mở lại báo danh.' : '🔒 Đã khoá báo danh.');
    case 'ping': {
      if (i.isModalSubmit()) {
        await i.deferUpdate();
        const text = i.fields.getTextInputValue('text').trim();
        try {
          const n = await service.remind(event, `· ${text || `bắt đầu <t:${event.start}:R>`}`);
          return i.editReply(panel(db, event, `📣 Đã gọi ${n} người.`));
        } catch (e) {
          return i.editReply(panel(db, event, `⚠️ Không gửi được: ${e.message.slice(0, 150)}`));
        }
      }
      return i.showModal(modal(`m:ping:${id}`, 'Gọi mọi người', [
        { id: 'text', label: 'Lời nhắn', hint: 'Bot sẽ nhắc tên những người ở danh sách chính thức', placeholder: 'Ví dụ: Vào kênh thoại tập hợp nhé!', required: false, long: true, max: 500 },
      ]));
    }
    case 'list': {
      const lines = rows(event, db.signups(id)).map(([role, state, s]) =>
        `${clean(s.name)} · ${[role, s.class && clean(s.class, 30), state].filter(Boolean).join(' · ')}${s.note ? ` · 💬 ${clean(s.note, 150)}` : ''}`);
      let text = '';
      let hidden = 0;
      for (const l of lines) {
        if (hidden || text.length + l.length > 1800) hidden++;
        else text += `${l}\n`;
      }
      if (hidden) text += `… còn ${hidden} người, dùng **Xuất file Excel** để xem đủ.`;
      return i.update(replace(text || 'Chưa có ai báo danh.', [row(back(id))]));
    }
    case 'csv':
      return i.reply({
        content: '📤 Mở bằng Excel hoặc Google Sheets.', flags: MessageFlags.Ephemeral,
        files: [new AttachmentBuilder(Buffer.from(toCsv(event, db.signups(id)), 'utf8'), { name: `sukien-${id}.csv` })],
      });
    case 'add': return i.update(replace('➕ Thêm ai vào sự kiện?', [userPicker(`m:addu:${id}`, 'Chọn thành viên'), row(back(id))]));
    case 'addu': {
      const user = i.users.first();
      if (user.bot) return home('⚠️ Không thể thêm bot.');
      const options = event.roles.map((r) => ({ label: r.name, value: r.id, ...(r.emoji ? { emoji: r.emoji } : {}) }));
      return i.update(replace(`<@${user.id}> chơi vai trò nào?`, [row(select(`m:addr:${id}:${user.id}`, 'Chọn vai trò', options)), row(back(id))]));
    }
    case 'addr': {
      const role = event.roles.find((r) => r.id === i.values[0]);
      if (!role) return home('⚠️ Vai trò này vừa bị đổi.');
      const member = await i.guild.members.fetch(userId).catch(() => null);
      if (!member) return home('⚠️ Người này không còn ở server.');
      const remembered = db.pref(event.guildId, userId, role.name);
      service.setSignup(event, { id: userId, name: member.displayName }, { role_id: role.id, class: role.classes.includes(remembered) ? remembered : null, status: 'go' });
      return home(`➕ Đã thêm <@${userId}> vào ${roleText(role)}.`);
    }
    case 'kick': return i.update(replace('➖ Gỡ ai khỏi sự kiện?', [userPicker(`m:kicku:${id}`, 'Chọn thành viên'), row(back(id))]));
    case 'kicku': {
      const target = i.values[0];
      if (!db.signup(id, target)) return home(`⚠️ <@${target}> chưa báo danh sự kiện này.`);
      service.cancelSignup(event, target);
      return home(`➖ Đã gỡ <@${target}>.`);
    }
    case 'del':
      return i.update(replace(`🗑️ Xoá **${event.title}** cùng toàn bộ báo danh? Không thể hoàn tác.`, [
        row(
          btn(`m:del2:${id}`, event.seriesId ? 'Chỉ xoá buổi này' : 'Xoá luôn', { emoji: '🗑️', style: 'Danger' }),
          ...(event.seriesId && db.series(event.seriesId) ? [btn(`m:del3:${id}`, 'Xoá và dừng lặp lại', { emoji: '⏹️', style: 'Danger' })] : []),
          back(id),
        ),
      ]));
    case 'del2':
    case 'del3': {
      await i.deferUpdate();
      if (action === 'del3' && event.seriesId) db.deleteSeries(event.seriesId);
      const left = await service.removeEvent(event);
      return i.editReply(replace(`🗑️ Đã xoá sự kiện${action === 'del3' ? ' và dừng lặp lại' : ''}.${left ? ' Bot không xoá được tin nhắn, bạn xoá tay giúp nhé.' : ''}`));
    }
    case 'who':
      return i.update(replace('🔎 Xem thành viên của vai trò nào chưa báo danh?', [
        row(new RoleSelectMenuBuilder().setCustomId(`m:whor:${id}`).setPlaceholder('Chọn vai trò Discord').setMinValues(1).setMaxValues(1)), row(back(id)),
      ]));
    case 'whor':
      await i.deferUpdate();
      return i.editReply(await missingPanel(ctx, i.guild, event, i.values[0]));
    case 'nag': {
      await i.deferUpdate();
      try {
        const { missing } = await service.notSignedUp(event, i.guild, userId);
        const n = await service.pingIds(event, missing.map((m) => m.id), `· bạn chưa báo danh! Bắt đầu <t:${event.start}:R>`);
        return i.editReply(replace(`📣 Đã nhắc ${n} người.`, [row(back(id))]));
      } catch (e) {
        return i.editReply(replace(`⚠️ ${e.friendly ? e.message : `Không gửi được: ${e.message.slice(0, 150)}`}`, [row(back(id))]));
      }
    }
  }
}
