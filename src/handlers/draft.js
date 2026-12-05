import { ChannelType, MessageFlags } from 'discord.js';
import { formatRoles, keepRoleIds, newId, parseRoles } from '../core/roles.js';
import { fixEmojis } from '../core/emoji.js';
import { allTemplates, templateRoles } from '../core/templates.js';
import { fromUnix, minutesText, parseDuration, parseWhen, stripAccents, toUnix } from '../core/time.js';
import { blankEvent, checkChannel, createAndPost, eventFields, openTime, saveEdit } from '../publish.js';
import { modal, replace, secret } from '../ui/common.js';
import { MAX_CLOSE, MAX_DURATION, draftPanel, draftStart, missing } from '../ui/draft.js';

export const POSTABLE = [ChannelType.GuildText, ChannelType.GuildAnnouncement];

/** Kênh mặc định của bản nháp: kênh cài sẵn, rồi tới kênh đang gõ lệnh (hoặc kênh mẹ nếu là chủ đề). */
function defaultChannel(guild, ...ids) {
  for (const id of ids) {
    let channel = guild.channels.cache.get(id);
    if (channel?.isThread()) channel = channel.parent;
    if (channel && POSTABLE.includes(channel.type)) return channel.id;
  }
  return null;
}

export function newDraft(db, interaction, patch = {}) {
  const s = db.settings(interaction.guildId);
  const draft = {
    id: newId() + newId(), userId: interaction.user.id, guildId: interaction.guildId, page: 'main', templateId: null,
    ...blankEvent(), date: null, time: null, reminders: s.reminders, allowedRoles: s.allowedRoles, everyDays: 0,
    leaderId: interaction.user.id, leaderName: interaction.member.displayName,
    creatorId: interaction.user.id, creatorName: interaction.member.displayName, ...patch,
  };
  draft.channelId = defaultChannel(interaction.guild, patch.channelId, s.channelId, interaction.channelId);
  if (draft.pingRole && !interaction.guild.roles.cache.has(draft.pingRole)) draft.pingRole = null;
  const fixed = allTemplates(db, interaction.guildId).find((t) => t.id === s.defaultTemplate);
  if (fixed && !draft.roles.length) Object.assign(draft, { templateId: fixed.id, roles: templateRoles(fixed, interaction.guild) });
  const exists = (r) => interaction.guild.roles.cache.has(r);
  draft.allowedRoles = draft.allowedRoles.filter(exists);
  draft.deniedRoles = draft.deniedRoles.filter(exists);
  db.saveDraft(draft);
  return draft;
}

export function draftFromEvent(db, interaction, event, { edit }) {
  const { date, time } = fromUnix(event.start, db.settings(event.guildId).tz);
  return newDraft(db, interaction, {
    ...eventFields(event),
    ...(edit ? { eventId: event.id, date, time, originalStart: event.start } : { date: null, time }),
  });
}

async function publish(ctx, i, draft) {
  const { db, service } = ctx;
  const tz = db.settings(draft.guildId).tz;
  const lack = missing(draft, tz);
  if (lack.length) return i.update(draftPanel(db, draft, `⚠️ Còn thiếu: ${lack.join(', ')}.`));
  await i.deferUpdate();

  if (draft.eventId) {
    const event = db.event(draft.eventId);
    if (event?.status !== 'open') return i.editReply(replace('Sự kiện này đã kết thúc hoặc đã bị xoá.'));
    if (!service.canManage(event, i.member)) return i.editReply(replace('Bạn không còn quyền sửa sự kiện này.'));
    if (draft.pingRole && draft.pingRole !== event.pingRole) {
      const problem = await checkChannel(ctx, i.guild, i.member, draft);
      if (problem) return i.editReply(draftPanel(db, draft, `⚠️ ${problem}`));
    }
    if (!db.takeDraft(draft.id)) return;
    const start = draftStart(draft, tz);
    const moved = saveEdit(ctx, event, draft, start);
    const notes = ['✅ Đã lưu thay đổi.'];
    if (moved) notes.push(`${moved} người thuộc vai trò bị xoá đã được chuyển sang **Dự bị**.`);
    if (start !== event.start) notes.push('Giờ đã đổi: bạn có thể vào **Quản lý → Gọi mọi người** để báo cho thành viên.');
    return i.editReply(replace(notes.join('\n')));
  }

  if (!service.canCreate(i.member)) return i.editReply(replace('Bạn không còn quyền tạo sự kiện.'));
  const problem = await checkChannel(ctx, i.guild, i.member, draft);
  if (problem) return i.editReply(draftPanel(db, draft, `⚠️ ${problem}`));
  if (!db.takeDraft(draft.id)) return;
  let made;
  const start = draftStart(draft, tz);
  try {
    made = await createAndPost(ctx, draft, start, openTime(draft, start));
  } catch (e) {
    ctx.log.error('Đăng sự kiện lỗi:', e);
    db.saveDraft(draft);
    return i.editReply(draftPanel(db, draft, `⚠️ Discord không cho đăng (${e.message.slice(0, 200)}). Bản nháp vẫn còn, bạn sửa rồi thử lại nhé.`));
  }
  const repeat = draft.everyDays ? '\n🔁 Các buổi sau sẽ tự được đăng theo lịch lặp.' : '';
  if (made.scheduled) return i.editReply(replace(`⏰ Đã hẹn: bot sẽ đăng tin và mở báo danh lúc <t:${made.event.postAt}:f> (<t:${made.event.postAt}:R>) ở <#${draft.channelId}>.${repeat}`));
  return i.editReply(replace(`✅ Đã đăng sự kiện: ${service.link(made.event)}${repeat}`));
}

const rolesModal = (draft, blank = false) => modal(`d:roles:${draft.id}`, 'Vai trò & số lượng', [{
  id: 'roles', label: 'Mỗi dòng là một vai trò', hint: 'Mẫu: 🛡️ Đỡ đòn: 2 | Kiếm, Thương (số chỗ và phái có thể bỏ trống). Emoji riêng: :ten:',
  value: blank ? '' : (draft.rolesText || formatRoles(draft.roles)).slice(0, 3000), placeholder: '🛡️ Đỡ đòn: 2\n💚 Hồi máu: 2\n⚔️ Sát thương: 6', long: true, max: 3000,
}]);

const durationModal = (draft, kind) => modal(`d:${kind}:${draft.id}`, kind === 'close' ? 'Khoá báo danh trước bao lâu?' : 'Sự kiện kéo dài bao lâu?', [{
  id: 'value', label: kind === 'close' ? 'Khoá sổ trước giờ bắt đầu' : 'Thời lượng',
  hint: 'Ghi kèm đơn vị: 45 phút · 5 giờ · 1h30 · 2 ngày · 1 ngày 6 giờ',
  value: minutesText(kind === 'close' ? draft.closeMin : draft.duration).replace('đúng giờ bắt đầu', '0 phút'), max: 30,
}]);

export async function handleDraft(ctx, i, [action, draftId, arg]) {
  const { db } = ctx;
  const draft = db.draft(draftId);
  if (!draft || draft.userId !== i.user.id || draft.guildId !== i.guildId) {
    return i.update(replace('Bảng này đã hết hạn. Gõ `/tao-su-kien` để tạo lại.'));
  }
  const save = (patch, notice) => {
    Object.assign(draft, patch);
    db.saveDraft(draft);
    return i.update(draftPanel(db, draft, notice));
  };
  const tz = db.settings(draft.guildId).tz;

  if (i.isModalSubmit()) {
    const get = (k) => i.fields.getTextInputValue(k).trim();
    if (action === 'info') {
      const patch = { title: fixEmojis(get('title'), i.guild).slice(0, 200), description: fixEmojis(get('description'), i.guild).slice(0, 1500) };
      const color = get('color') && (/^#?[0-9a-f]{6}$/i.test(get('color')) ? `#${get('color').replace('#', '').toLowerCase()}` : null);
      const image = get('image') && (/^https:\/\/\S+$/.test(get('image')) && URL.canParse(get('image')) ? get('image') : null);
      const bad = [color === null && 'Màu phải có dạng `#22b8cf`.', image === null && 'Ảnh phải là đường dẫn `https://`.'].filter(Boolean);
      if (color) patch.color = color;
      if (image !== null) patch.image = image || null;
      return save(patch, bad.length ? `⚠️ ${bad.join(' ')}` : '');
    }
    if (action === 'close' || action === 'dur') {
      const text = get('value');
      const min = parseDuration(text);
      const [lo, hi, key] = action === 'close' ? [0, MAX_CLOSE, 'closeMin'] : [10, MAX_DURATION, 'duration'];
      if (min === null) return save({}, `⚠️ Chưa hiểu “${text.slice(0, 40)}”. Ghi kèm đơn vị, ví dụ: \`45 phút\`, \`5 giờ\`, \`1h30\`, \`2 ngày\`.`);
      if (min < lo || min > hi) return save({}, `⚠️ ${action === 'close' ? 'Khoá sổ' : 'Thời lượng'} phải từ ${minutesText(lo)} đến ${minutesText(hi)}.`);
      return save({ [key]: min });
    }
    if (action === 'open') {
      const when = parseWhen(get('when'), tz);
      if (!when) return save({}, `⚠️ Chưa hiểu “${get('when').slice(0, 50)}”. Thử: \`14h\`, \`thứ 2 14:00\`, \`25/12 9h sáng\`.`);
      const at = toUnix(when.date, when.time, tz);
      if (at * 1000 <= Date.now()) return save({ openAt: null, openAhead: null }, '⚡ Giờ đó đã qua, bot sẽ mở báo danh ngay khi bấm Đăng.');
      return save({ openAt: at, openAhead: null });
    }
    if (action === 'when') {
      const when = parseWhen(get('when'), tz, { date: draft.date });
      if (!when) return save({}, `⚠️ Chưa hiểu “${get('when').slice(0, 50)}”. Thử: \`20h30\`, \`8h tối mai\`, \`thứ 7 20:00\`, \`25/12 20:30\`.`);
      return save(when);
    }
    if (action === 'roles') {
      const text = fixEmojis(get('roles'), i.guild);
      const { roles, errors } = parseRoles(text, (id) => i.guild.emojis.cache.has(id));
      if (errors.length) return save({ rolesText: text }, `⚠️ Chưa lưu vai trò:\n- ${errors.slice(0, 5).join('\n- ')}\nBấm **Vai trò & số lượng** để sửa tiếp, nội dung bạn gõ vẫn còn.`);
      return save({ roles: keepRoleIds(draft.roles, roles), rolesText: null, templateId: null });
    }
    if (action === 'savetpl') {
      if (allTemplates(db, draft.guildId).length >= 24) return save({}, '⚠️ Server đã đủ số danh sách vai trò. Xoá bớt trong `/cai-dat` nhé.');
      const name = get('name');
      db.addTemplate(draft.guildId, newId(), name, { roles: draft.roles, hint: `Danh sách của server · ${draft.roles.length} vai trò` });
      return save({}, `⭐ Đã lưu danh sách **${name}**. Muốn mọi sự kiện mới tự dùng danh sách này, đặt mặc định trong \`/cai-dat\`.`);
    }
    return;
  }

  switch (action) {
    case 'tpl': {
      if (i.values[0] === 'custom') return i.showModal(rolesModal(draft, true));
      const t = allTemplates(db, draft.guildId).find((x) => x.id === i.values[0]);
      if (!t) return save({}, '⚠️ Mẫu này vừa bị xoá, hãy chọn mẫu khác.');
      return save({ templateId: t.id, roles: templateRoles(t, i.guild), rolesText: null });
    }
    case 'day': return save({ date: i.values[0] });
    case 'time': {
      const v = i.values[0];
      if (v === 'back') return save({ pickHour: null });
      // Chọn giờ: giữ phút đang có (nếu có), rồi mở danh sách phút của giờ đó.
      if (v.startsWith('h:')) return save({ pickHour: v.slice(2), time: `${v.slice(2)}:${draft.time?.slice(3) ?? '00'}` });
      return save({ time: v, pickHour: null });
    }
    case 'chan': return save({ channelId: i.values[0] });
    case 'ping': return save({ pingRole: i.values[0] ?? null });
    case 'rem': return save({ reminders: i.values.map(Number).sort((a, b) => b - a) });
    case 'close':
      if (i.values[0] === 'custom') return i.showModal(durationModal(draft, 'close'));
      return save({ closeMin: Number(i.values[0]) });
    case 'dur':
      if (i.values[0] === 'custom') return i.showModal(durationModal(draft, 'dur'));
      return save({ duration: Number(i.values[0]) });
    case 'rep': return save({ everyDays: Number(i.values[0]) });
    case 'allow': return save({ allowedRoles: i.values });
    case 'dev': return save({ discordEvent: !draft.discordEvent });
    case 'thread': return save({ thread: !draft.thread });
    case 'page': return save({ page: arg });
    case 'open': {
      const v = i.values[0];
      if (v === 'custom') {
        return i.showModal(modal(`d:open:${draft.id}`, 'Mở báo danh lúc nào?', [
          { id: 'when', label: 'Ngày giờ mở báo danh (bot đăng tin)', hint: 'Ví dụ: 14h · thứ 2 14:00 · 25/12 9h sáng', placeholder: 'chủ nhật 14h', max: 60 },
        ]));
      }
      if (v === 'keep') return save({});
      return save(v === 'now' ? { openAt: null, openAhead: null } : { openAt: null, openAhead: Number(v) });
    }
    case 'go': return publish(ctx, i, draft);
    case 'cancel':
      db.takeDraft(draft.id);
      return i.update(replace(draft.eventId ? 'Đã bỏ các thay đổi.' : 'Đã bỏ bản nháp.'));
    case 'info':
      return i.showModal(modal(`d:info:${draft.id}`, 'Nội dung sự kiện', [
        { id: 'title', label: 'Tên sự kiện', hint: 'Dùng được emoji. Emoji của server gõ dạng :ten_emoji:', value: draft.title, placeholder: 'Ví dụ: ⚔️ Báo danh scrim thứ năm ⚔️', max: 200 },
        { id: 'description', label: 'Mô tả', hint: 'Không bắt buộc: yêu cầu, phần thưởng, kênh thoại...', value: draft.description, long: true, required: false, max: 1500 },
        { id: 'color', label: 'Màu viền', hint: 'Mã màu, ví dụ #22b8cf', value: draft.color, required: false, max: 7 },
        { id: 'image', label: 'Ảnh', hint: 'Đường dẫn https:// tới ảnh, không bắt buộc', value: draft.image, required: false, max: 400 },
      ]));
    case 'when':
      return i.showModal(modal(`d:when:${draft.id}`, 'Nhập ngày giờ', [
        { id: 'when', label: 'Bắt đầu lúc nào?', hint: 'Ví dụ: 20h30 · 8h tối mai · thứ 7 20:00 · 25/12 20:30', placeholder: 'thứ 7 20h30', max: 60 },
      ]));
    case 'roles':
      return i.showModal(rolesModal(draft));
    case 'savetpl':
      return i.showModal(modal(`d:savetpl:${draft.id}`, 'Lưu danh sách vai trò', [
        { id: 'name', label: 'Tên danh sách', hint: 'Cả server sẽ thấy danh sách này khi tạo sự kiện', placeholder: 'Ví dụ: Bang chiến tối CN', max: 50 },
      ]));
  }
}

export async function cmdCreate(ctx, i) {
  if (!ctx.service.canCreate(i.member)) {
    return i.reply(secret('Bạn chưa có quyền tạo sự kiện. Nhờ quản trị viên thêm vai trò của bạn trong `/cai-dat`.'));
  }
  // Các ô điền nhanh của lệnh đều không bắt buộc; thiếu gì thì chọn tiếp trên bảng.
  const option = (name) => i.options?.getString(name)?.trim() || null;
  const tz = ctx.db.settings(i.guildId).tz;
  const patch = {};
  let notice = '';
  const template = allTemplates(ctx.db, i.guildId).find((t) => t.id === option('loai'));
  if (template) Object.assign(patch, { templateId: template.id, roles: templateRoles(template, i.guild) });
  if (option('ten')) patch.title = option('ten');
  if (option('lap-lai')) patch.everyDays = Number(option('lap-lai'));
  if (option('thoi-gian')) {
    const when = parseWhen(option('thoi-gian'), tz);
    if (when) Object.assign(patch, when);
    else notice = `⚠️ Chưa hiểu thời gian “${option('thoi-gian').slice(0, 50)}”, bạn chọn ngày giờ bên dưới nhé.`;
  }
  return i.reply({ ...draftPanel(ctx.db, newDraft(ctx.db, i, patch), notice), flags: MessageFlags.Ephemeral });
}

/** Gợi ý mẫu khi gõ ô "loai" của lệnh tạo sự kiện. */
export function completeTemplate(ctx, i) {
  const typed = stripAccents(i.options.getFocused());
  return i.respond(allTemplates(ctx.db, i.guildId).filter((t) => stripAccents(t.name).includes(typed)).map((t) => ({ name: t.name, value: t.id })));
}
