import { ButtonBuilder, ButtonStyle, EmbedBuilder, InteractionContextType, MessageFlags, PermissionFlagsBits as P, SlashCommandBuilder } from 'discord.js';
import { buildRoster } from '../core/roster.js';
import { statusOf } from '../core/status.js';
import { stripAccents } from '../core/time.js';
import { btn, row, secret } from '../ui/common.js';
import { REPEATS } from '../ui/draft.js';
import { cmdCreate, completeTemplate, handleDraft } from './draft.js';
import { handleManage, missingPanel } from './manage.js';
import { cmdSettings, handleSettings } from './settings.js';
import { handleEvent, handlePersonal } from './signup.js';

const command = (name, description) => new SlashCommandBuilder().setName(name).setDescription(description).setContexts(InteractionContextType.Guild);

const create = command('tao-su-kien', 'Tạo sự kiện mới. Không cần điền gì, bot sẽ hiện bảng để chọn')
  .addStringOption((o) => o.setName('ten').setDescription('Tên sự kiện. Ví dụ: Phó bản tối thứ 7').setMaxLength(100))
  .addStringOption((o) => o.setName('thoi-gian').setDescription('Bắt đầu lúc nào. Ví dụ: 20h30 · 8h tối mai · thứ 7 20:00').setMaxLength(60))
  .addStringOption((o) => o.setName('loai').setDescription('Danh sách vai trò, chọn trong gợi ý').setAutocomplete(true))
  .addStringOption((o) => o.setName('lap-lai').setDescription('Có tự tạo lại buổi sau không').addChoices(...REPEATS.map(([value, name]) => ({ name, value: String(value) }))));

const missing = command('chua-bao-danh', 'Xem thành viên của một vai trò chưa báo danh sự kiện')
  .addRoleOption((o) => o.setName('vai-tro').setDescription('Vai trò Discord cần kiểm tra').setRequired(true))
  .addStringOption((o) => o.setName('su-kien').setDescription('Sự kiện nào. Bỏ trống là sự kiện gần nhất').setAutocomplete(true));

export const COMMANDS = [
  command('menu', 'Mở menu chính: chỉ cần nhớ lệnh này'),
  create,
  missing,
  command('lich-su-kien', 'Xem sự kiện sắp tới và bạn đã báo danh chưa'),
  command('web', 'Lấy đường dẫn riêng vào trang web quản lý'),
  command('huong-dan', 'Hướng dẫn nhanh cách dùng bot'),
  command('cai-dat', 'Cài đặt bot cho server (quản trị viên)').setDefaultMemberPermissions(P.ManageGuild),
];

function cmdMenu(_ctx, i) {
  const embed = new EmbedBuilder().setColor(0x3ba55d).setTitle('Bạn muốn làm gì?')
    .setDescription('🪄 **Tạo sự kiện** mới\n📅 **Lịch** sự kiện sắp tới và tình trạng của bạn\n🌐 **Web** quản lý trên trình duyệt\n📖 **Hướng dẫn** · ⚙️ **Cài đặt** (quản trị viên)');
  return i.reply({
    embeds: [embed], flags: MessageFlags.Ephemeral,
    components: [row(
      btn('h:tao-su-kien', 'Tạo sự kiện', { emoji: '🪄', style: 'Success' }),
      btn('h:lich-su-kien', 'Lịch', { emoji: '📅', style: 'Primary' }),
      btn('h:web', 'Web', { emoji: '🌐' }),
      btn('h:huong-dan', 'Hướng dẫn', { emoji: '📖' }),
      btn('h:cai-dat', 'Cài đặt', { emoji: '⚙️' }),
    )],
  });
}

function cmdWeb(ctx, i) {
  if (!ctx.web?.url) return i.reply(secret('Trang web quản lý đang tắt.'));
  const url = ctx.web.loginLink(i.user.id, i.guildId);
  const text = `🌐 Đường dẫn này **chỉ dành cho bạn**, dùng một lần và hết hạn sau 10 phút. Đừng gửi cho ai.${ctx.service.isAdmin(i.member) ? '' : '\n👀 Bạn xem được mọi mục; chỉ **Quản trị viên** mới thay đổi được.'}`;
  // Discord không nhận nút liên kết tới localhost, nên khi chạy nội bộ thì ghi đường dẫn ra chữ.
  if (/\/\/(localhost|127\.)/.test(ctx.web.url)) return i.reply(secret(`${text}\n⚠️ Chỉ mở được trên **máy đang chạy bot**:\n<${url}>`));
  return i.reply(secret(text, [row(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Mở trang quản lý').setURL(url))]));
}

function cmdList({ db, service }, i) {
  const events = db.upcoming(i.guildId).filter((e) => /^\d+$/.test(e.messageId ?? '') && service.canView(e, i.member));
  if (!events.length) return i.reply(secret('Chưa có sự kiện nào sắp tới. Dùng `/tao-su-kien` để tạo.'));
  const lines = events.map((e) => {
    const signups = db.signups(e.id);
    const roster = buildRoster(e, signups);
    const s = signups.find((x) => x.user_id === i.user.id);
    const role = s && e.roles.find((r) => r.id === s.role_id);
    const waiting = roster.wait.some((x) => x.user_id === i.user.id);
    const mine = !s ? '⬜ Bạn chưa báo danh'
      : !['go', 'late'].includes(s.status) ? `${statusOf(e, s.status).emoji ?? ''} Bạn: ${statusOf(e, s.status).label}`
        : `${waiting ? '⏳ Bạn đang chờ' : '✅ Bạn'}: ${role?.name ?? ''}${s.status === 'late' ? ' (đến trễ)' : ''}`;
    return `**[${e.title.replace(/[[\]]/g, '')}](${service.link(e)})**\n🕒 <t:${e.start}:F> (<t:${e.start}:R>) · 👥 ${roster.main.length}\n${mine}`;
  });
  let text = '';
  for (const l of lines) if (text.length + l.length < 4000) text += `${l}\n\n`;
  return i.reply({ embeds: [new EmbedBuilder().setColor(0x5865f2).setTitle('📅 Sự kiện sắp tới').setDescription(text)], flags: MessageFlags.Ephemeral });
}

const managed = ({ db, service }, i) => db.upcoming(i.guildId).filter((e) => /^\d+$/.test(e.messageId ?? '') && service.canManage(e, i.member));

function completeEvent(ctx, i) {
  const typed = stripAccents(i.options.getFocused());
  return i.respond(managed(ctx, i).filter((e) => stripAccents(e.title).includes(typed)).map((e) => ({ name: e.title.slice(0, 100), value: String(e.id) })));
}

async function cmdMissing(ctx, i) {
  const list = managed(ctx, i);
  const wanted = i.options.getString('su-kien');
  const event = wanted ? list.find((e) => String(e.id) === wanted) : list[0];
  if (!event) return i.reply(secret('Không có sự kiện sắp tới nào mà bạn được quản lý. Hãy chọn sự kiện trong gợi ý.'));
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  return i.editReply(await missingPanel(ctx, i.guild, event, i.options.getRole('vai-tro').id));
}

function cmdHelp(_ctx, i) {
  const embed = new EmbedBuilder().setColor(0x5865f2).setTitle('📖 Hướng dẫn nhanh').addFields(
    { name: '🙋 Muốn tham gia', value: 'Chọn **phái / vai trò** trong danh sách ở tin nhắn sự kiện là xong. Đổi ý thì chọn lại. Đủ người thì bạn vào hàng chờ và tự được lên khi có chỗ.\nBấm **Đăng ký của tôi** để đổi phái, báo trễ, ghi chú hoặc rút.' },
    { name: '🪄 Muốn tạo sự kiện', value: '1. Gõ `/tao-su-kien`\n2. Chọn danh sách vai trò (hoặc **Tự tạo vai trò riêng**), ngày, giờ\n3. Bấm **Đăng sự kiện**' },
    { name: '👥 Tự đặt vai trò', value: 'Bấm **Vai trò & số lượng**, mỗi dòng một vai trò:\n```\n🛡️ Đỡ đòn: 2 | Kiếm, Thương\n💚 Hồi máu: 2\n⚔️ Sát thương\n```Số là số chỗ (không ghi = không giới hạn). Sau dấu `|` là các phái để chọn (không bắt buộc).' },
    { name: '🔁 Lặp lại & nhắc giờ', value: 'Bấm **Lặp lại & khác** để sự kiện tự mở lại hằng ngày/tuần. Bot tự nhắc tên người đã báo danh trước **30 và 15 phút** (đổi được ở **Kênh & nhắc giờ**).' },
    { name: '⚙️ Quản lý', value: 'Nút **Quản lý** dưới sự kiện: sửa, khoá, gọi mọi người, xem ai chưa báo danh, thêm/gỡ người, xuất file, nhân bản, xoá.' },
    { name: '📅 Lệnh khác', value: '`/menu` mở mọi thứ bằng nút bấm · `/lich-su-kien` xem sự kiện sắp tới · `/web` quản lý trên trình duyệt · `/cai-dat` dành cho quản trị viên' },
  );
  return i.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
}

const COMMAND_HANDLERS = {
  menu: cmdMenu, 'tao-su-kien': cmdCreate, 'lich-su-kien': cmdList, web: cmdWeb, 'huong-dan': cmdHelp, 'cai-dat': cmdSettings, 'chua-bao-danh': cmdMissing,
};
const ROUTES = {
  h: (ctx, i, [name]) => COMMAND_HANDLERS[name]?.(ctx, i),
  d: handleDraft,
  e: (ctx, i, [action, ...rest]) => (action === 'mg' ? handleManage(ctx, i, ['open', ...rest]) : handleEvent(ctx, i, [action, ...rest])),
  p: handlePersonal,
  m: handleManage,
  s: handleSettings,
};

export async function handleInteraction(ctx, i) {
  try {
    if (i.isAutocomplete()) return await (!i.inCachedGuild() ? i.respond([]) : i.commandName === 'chua-bao-danh' ? completeEvent(ctx, i) : completeTemplate(ctx, i));
    if (!i.inCachedGuild()) {
      if (i.isRepliable()) await i.reply(secret('Bot chỉ dùng được trong server.'));
      return;
    }
    if (i.isChatInputCommand()) return await COMMAND_HANDLERS[i.commandName]?.(ctx, i);
    if (i.isMessageComponent() || i.isModalSubmit()) {
      const [kind, ...args] = i.customId.split(':');
      await ROUTES[kind]?.(ctx, i, args);
    }
  } catch (e) {
    ctx.log.error(`Lỗi khi xử lý ${i.customId ?? i.commandName}:`, e);
    const msg = secret('😥 Có lỗi xảy ra, bạn thử lại giúp nhé.');
    if (i.isRepliable()) await (i.deferred || i.replied ? i.followUp(msg) : i.reply(msg)).catch(() => {});
  }
}
