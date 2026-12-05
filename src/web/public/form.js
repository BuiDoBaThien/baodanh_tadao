import { addDays, api, app, ask, channelName, checks, emojiField, emojiFor, field, go, group, h, isoLabel, minutes, option, pickMember, reminderChecks, repeatText, rich, roleChecks, submitForm, toast, typed } from './util.js';

/** Các dòng thêm/xoá/đổi thứ tự được. make(data) trả về { cells, read }. */
function rowsEditor({ initial, make, max, addLabel, className }) {
  const box = h('div.stack');
  const add = (data = {}) => {
    const { cells, read } = make(data);
    const move = (d) => {
      const other = d < 0 ? line.previousElementSibling : line.nextElementSibling;
      if (other) other[d < 0 ? 'before' : 'after'](line);
      box.dispatchEvent(new Event('input', { bubbles: true }));
    };
    const tool = (label, text, onclick) => h('button.x', { type: 'button', title: label, 'aria-label': label, onclick }, text);
    const line = h(`div.${className}`, {}, cells, h('div.tools', {}, tool('Lên trên', '↑', () => move(-1)), tool('Xuống dưới', '↓', () => move(1)),
      tool('Xoá', '✕', () => { line.remove(); box.dispatchEvent(new Event('input', { bubbles: true })); })));
    line.read = read;
    box.append(line);
    return line;
  };
  const set = (list) => { box.replaceChildren(); list.forEach((d) => add(d)); };
  set(initial);
  return {
    set, read: () => [...box.children].map((l) => l.read()),
    el: h('div.stack', {}, box, h('div', {}, h('button.btn.tiny', {
      type: 'button',
      onclick: () => (box.children.length < max ? add().querySelector('input').focus() : toast(`Tối đa ${max} dòng.`)),
    }, addLabel))),
  };
}

export function roleEditor(initial) {
  return rowsEditor({
    initial, max: 16, addLabel: '+ Thêm vai trò', className: 'rolerow',
    make: (r) => {
      const name = h('input', { value: r.name ?? '', 'aria-label': 'Tên vai trò', placeholder: 'Tên vai trò', maxLength: 30 });
      const emoji = emojiField(r.emoji, 'Chọn emoji hoặc tải ảnh cho vai trò', () => name.value || 'vaitro');
      const limit = h('input', { type: 'number', min: 0, max: 999, value: r.limit || '', 'aria-label': 'Số chỗ', placeholder: 'Số chỗ', title: 'Bỏ trống là không giới hạn' });
      const classes = h('input', { value: (r.classes ?? []).join(', '), 'aria-label': 'Lựa chọn con', placeholder: 'Lựa chọn con: A, B (có thể trống)' });
      return { cells: [emoji.el, name, limit, classes], read: () => ({ id: r.id, emoji: emoji.read(), name: name.value, limit: Number(limit.value) || 0, classes: classes.value.split(',') }) };
    },
  });
}

function statusEditor(initial) {
  return rowsEditor({
    initial, max: 5, addLabel: '+ Thêm mục', className: 'statusrow',
    make: (s) => {
      const emoji = emojiField(s.emoji, 'Chọn emoji cho mục');
      const label = h('input', { value: s.label ?? '', 'aria-label': 'Tên mục', placeholder: 'Ví dụ: Chỉ đánh trận 1', maxLength: 30 });
      return { cells: [emoji.el, label], read: () => ({ key: s.key, emoji: emoji.read(), label: label.value }) };
    },
  });
}

const pad = (n) => String(n).padStart(2, '0');
const part = (h) => (h < 5 ? 'đêm' : h < 11 ? 'sáng' : h < 13 ? 'trưa' : h < 18 ? 'chiều' : 'tối');
/** Chọn giờ bằng hai danh sách (giờ 00–23, phút cách 5), không phải gõ tay. */
function timePicker(value, label) {
  const [hh = '20', mm = '00'] = (value || '').split(':');
  const hourSel = h('select', { 'aria-label': `${label}: giờ` }, Array.from({ length: 24 }, (_, n) => option(pad(n), `${pad(n)} giờ (${part(n)})`, hh)));
  const mins = Array.from({ length: 12 }, (_, n) => pad(n * 5));
  if (!mins.includes(mm)) mins.push(mm), mins.sort();
  const minSel = h('select', { 'aria-label': `${label}: phút` }, mins.map((m) => option(m, `${m} phút`, mm)));
  return { el: h('div.pair', {}, hourSel, minSel), read: () => `${hourSel.value}:${minSel.value}` };
}

/** Danh sách mốc + "Tự nhập": số và đơn vị (phút/giờ/ngày). */
function durationPicker(presets, value, labelOf, { min, max }) {
  const known = presets.includes(value);
  const sel = h('select', {}, presets.map((m) => option(m, labelOf(m), known ? value : '')), option('custom', 'Tự nhập thời gian khác…', known ? '' : 'custom'));
  const unit = value % 1440 === 0 && value ? 1440 : value % 60 === 0 && value ? 60 : 1;
  const num = h('input', { type: 'number', min: 0, step: 'any', value: value / unit, 'aria-label': 'Số' });
  const unitSel = h('select', { 'aria-label': 'Đơn vị' }, option(1, 'phút', unit), option(60, 'giờ', unit), option(1440, 'ngày', unit));
  const custom = h('div.pair', { hidden: known }, num, unitSel);
  sel.addEventListener('change', () => { custom.hidden = sel.value !== 'custom'; });
  return {
    el: h('div.stack.tight', {}, sel, custom),
    read() {
      if (sel.value !== 'custom') return Number(sel.value);
      const v = Math.round(Number(num.value) * Number(unitSel.value));
      if (!Number.isFinite(v) || v < min || v > max) throw new Error(`Thời gian tự nhập phải từ ${minutes(min) === 'đúng giờ' ? '0 phút' : minutes(min)} đến ${minutes(max)}.`);
      return v;
    },
  };
}

/** mode: new · copy · edit (một buổi) · series-new · series-edit (cả lịch lặp) */
export async function formPage(mode, id) {
  const { S } = app;
  const series = mode.startsWith('series');
  const edit = mode === 'edit';
  const src = id && series ? S.series.find((s) => String(s.id) === id) : id ? await api('GET', `/events/${id}`) : null;
  const home = series ? '#/series' : edit ? `#/e/${id}` : '#/';
  if (!S.admin || (id && !src) || (edit && ['ended', 'cancelled'].includes(src.phase))) return [h('p', {}, 'Bạn không sửa được mục này.'), h('a', { href: home }, '← Quay lại')];
  const preset = S.templates.find((t) => t.id === S.settings.defaultTemplate);
  const d = src ?? { ...S.blank, roles: preset?.roles ?? [], time: '20:00', date: '' };
  const keepDate = edit || mode === 'series-edit';

  const title = h('input', { value: typed(d.title), maxLength: 120, required: true, placeholder: 'Ví dụ: ⚔️ BÁO DANH SCRIM THỨ NĂM ⚔️' });
  const desc = h('textarea', { value: typed(d.description), maxLength: 1500, rows: 4, placeholder: 'Ví dụ: 🧩 Hình thức: 60vs60 (2 trận)' });
  const color = h('input', { type: 'color', value: d.color });
  const image = h('input', { type: 'url', value: d.image ?? '', placeholder: 'https://…', maxLength: 400 });
  let leader = d.leaderId ? { id: d.leaderId, name: d.leaderName } : { id: S.user.id, name: S.user.name };
  const leaderName = h('b', {}, leader.name);
  const date = h('input', { type: 'date', required: true, value: keepDate ? d.date : '' });
  const at = timePicker(d.time, 'Giờ bắt đầu');
  const readout = h('p.small.muted', { 'aria-live': 'polite' });
  const roles = roleEditor(d.roles);
  const statuses = statusEditor(d.statuses);
  const channel = h('select', { required: true, disabled: edit }, option('', 'Chọn kênh…', d.channelId), S.channels.map((c) => option(c.id, `#${c.name}`, d.channelId ?? (S.channels.length === 1 ? c.id : null))));
  if (edit && !S.channels.some((c) => c.id === d.channelId)) channel.append(option(d.channelId, channelName(d.channelId), d.channelId));
  const ping = h('select', {}, option('', 'Không gọi ai', d.pingRole), S.roles.map((r) => option(r.id, r.name, d.pingRole)));
  const reminders = reminderChecks(d.reminders);
  const close = durationPicker(S.closes, d.closeMin, (m) => (m ? `Trước ${minutes(m)}` : 'Khi sự kiện bắt đầu'), { min: 0, max: S.maxClose });
  const duration = durationPicker(S.durations, d.duration, minutes, { min: 10, max: S.maxDuration });
  const allowed = roleChecks(d.allowedRoles);
  const denied = roleChecks(d.deniedRoles);
  const thread = h('input', { type: 'checkbox', checked: d.thread });
  const discordEvent = h('input', { type: 'checkbox', checked: d.discordEvent });
  const voice = h('select', {}, option('', 'Dẫn tới tin nhắn báo danh', d.voiceId), S.voices.map((c) => option(c.id, `🔊 ${c.name}`, d.voiceId)));
  const every = h('input', { type: 'number', min: 1, max: 60, value: d.everyDays || 7, required: true });
  const repeatOn = h('input', { type: 'checkbox', checked: series });
  const aheadSel = h('select', {}, option('', 'Ngay khi buổi trước kết thúc', ''), [1, 2, 3, 4, 5, 6, 7].map((n) => option(n * 1440, `Trước giờ bắt đầu ${n} ngày`, '')));
  const postDate = h('input', { type: 'date', required: series, value: mode === 'series-edit' ? d.postDate : '' });
  const postAt = timePicker(mode === 'series-edit' ? d.postTime : '14:00', 'Giờ đăng');
  const active = h('input', { type: 'checkbox', checked: d.active !== false });

  const listSel = h('div.tpls', {}, [{ id: 'custom', name: 'Tự tạo', emoji: '✏️', hint: 'Bắt đầu trống, tự thêm vai trò', roles: [{}, {}, {}] }, ...S.templates].map((t) => h('button.tpl', {
    type: 'button', 'aria-pressed': String(!src && preset?.id === t.id),
    onclick: (ev) => {
      for (const b of listSel.children) b.setAttribute('aria-pressed', String(b === ev.currentTarget));
      roles.set(t.roles.map((r) => ({ ...r, id: undefined })));
      draw();
    },
  }, h('b', {}, rich(t.emoji), ` ${t.name}`), h('span.small.muted', {}, t.hint))));

  const saveList = h('button.btn.tiny', {
    type: 'button',
    onclick: async () => {
      const name = await ask({ title: 'Lưu danh sách vai trò', text: 'Danh sách này dùng lại được cho mọi sự kiện sau.', ok: 'Lưu', input: 'Tên danh sách' });
      if (!name) return;
      await api('POST', '/templates', { name, roles: roles.read() }).then(() => toast('Đã lưu danh sách vai trò.'), (e) => toast(e.message));
    },
  }, '⭐ Lưu thành danh sách cố định');

  /* Xem trước gần giống tin nhắn trên Discord */
  const preview = h('div.preview');
  const draw = () => {
    preview.style.borderLeftColor = color.value;
    const list = roles.read().filter((r) => r.name.trim());
    preview.replaceChildren(
      h('b.ptitle', {}, rich(title.value || 'Tên sự kiện')), h('p.desc', {}, rich(desc.value)),
      h('div.pgrid', {}, h('span', {}, `🚩 ${leader.name}`), h('span', {}, '👥 0'), h('span', {}, `🕒 ${at.read()}`)),
      h('div.pgrid', {}, list.map((r) => h('span', {}, rich(r.emoji), ' ', h('u', {}, r.name), ` (0${r.limit ? `/${r.limit}` : ''})`))),
      h('div.pselect', {}, 'Chọn phái / vai trò để báo danh ▾'),
      h('div.row', {}, statuses.read().filter((s) => s.label.trim()).map((s) => h('span.pbtn', {}, rich(s.emoji), ` ${s.label}`))),
    );
    readout.textContent = date.value ? `Bắt đầu: ${isoLabel(date.value)} lúc ${at.read()}` : '';
    repeatBox.hidden = !series && !repeatOn.checked;
    voiceBox.hidden = !discordEvent.checked;
  };

  const repeatBox = h('div.stack', {}, h('div.two', {},
    field('Lặp lại mỗi (ngày)', every, '7 là hằng tuần, 14 là hai tuần một lần'),
    series ? null : field('Đăng buổi sau lúc nào', aheadSel)),
  series && h('div.two', {}, field('Đăng buổi tới: ngày', postDate), group('Đăng buổi tới: giờ', null, postAt.el)));
  const voiceBox = h('div', {}, field('Nơi diễn ra', voice));
  const error = h('p.error', { role: 'alert' });
  const submitText = { new: 'Đăng sự kiện', copy: 'Đăng sự kiện', edit: 'Lưu thay đổi', 'series-new': 'Tạo lịch lặp', 'series-edit': 'Lưu lịch lặp' }[mode];

  const form = h('form.form', { oninput: () => draw(), onchange: () => draw() },
    h('fieldset', {}, h('legend', {}, 'Nội dung'),
      h('div.field', {}, 'Tên sự kiện', title, h('div', {}, emojiFor(title))), h('div.field', {}, 'Mô tả', desc, h('div', {}, emojiFor(desc))),
      h('div.two', {}, field('Màu viền', color), group('Trưởng nhóm', null, h('div.row', {}, leaderName, h('button.btn.tiny', {
        type: 'button', onclick: () => pickMember({ title: 'Chọn trưởng nhóm', onpick: (m) => { leader = m; leaderName.textContent = m.name; draw(); return true; } }),
      }, 'Đổi')))),
      field('Ảnh', image, 'Không bắt buộc. Dán đường dẫn ảnh https://')),
    h('fieldset', {}, h('legend', {}, 'Danh sách vai trò'), !edit && listSel, edit && h('p.small.muted', {}, 'Xoá một vai trò sẽ chuyển người đang ở vai trò đó sang Dự bị.'), roles.el, h('div', {}, saveList)),
    h('fieldset', {}, h('legend', {}, series ? 'Buổi tiếp theo' : 'Thời gian'),
      h('div.two', {}, field('Ngày', date), group('Giờ bắt đầu', null, at.el)), readout, h('div.two', {}, group('Kéo dài', null, duration.el), group('Khoá báo danh', null, close.el))),
    !edit && h('fieldset', {}, h('legend', {}, 'Lặp lại'), series ? h('label.check', {}, active, 'Đang chạy (bỏ chọn để tạm dừng)') : h('label.check', {}, repeatOn, 'Tự tạo lại sự kiện này'), repeatBox,
      h('p.small.muted', {}, 'Mỗi buổi có danh sách báo danh mới. Sửa, tạm dừng hoặc xoá ở mục Lịch lặp.')),
    h('fieldset', {}, h('legend', {}, 'Nhắc giờ'), group('Nhắc người đã báo danh', 'Bot nhắc tên họ tại kênh đăng.', reminders.el)),
    h('fieldset', {}, h('legend', {}, 'Mục báo danh thêm và quyền'),
      group('Các nút thêm', 'Ngoài danh sách vai trò. Đổi tên, emoji hoặc thêm mục riêng.', statuses.el),
      h('details', {}, h('summary', {}, 'Ai được báo danh'), h('div.stack', {}, group('Chỉ cho phép', 'Không chọn là tất cả.', allowed.el), group('Không cho phép', null, denied.el)))),
    h('fieldset', {}, h('legend', {}, 'Đăng lên Discord'),
      h('div.two', {}, field('Kênh', channel, edit ? 'Không đổi được sau khi đã đăng.' : null), field('Gọi (ping) khi đăng', ping)),
      h('div.checks', {}, h('label.check', {}, discordEvent, 'Tạo ở mục Sự kiện của Discord'), !edit && h('label.check', {}, thread, 'Mở chủ đề thảo luận')), voiceBox),
    h('div.sticky', {}, h('button.btn.primary', { type: 'submit' }, submitText), h('a.btn', { href: home }, 'Huỷ'), error),
  );
  draw();
  submitForm(form, error, async () => {
    const body = {
      title: title.value, description: desc.value, color: color.value, image: image.value, leaderId: leader.id, date: date.value, time: at.read(), roles: roles.read(), statuses: statuses.read(),
      channelId: channel.value, pingRole: ping.value || null, reminders: reminders.read(), closeMin: close.read(), duration: duration.read(), allowedRoles: allowed.read(),
      deniedRoles: denied.read(), thread: thread.checked, discordEvent: discordEvent.checked, voiceId: voice.value || null,
    };
    if (series) {
      Object.assign(body, { everyDays: Number(every.value), postDate: postDate.value, postTime: postAt.read(), active: active.checked });
      await api(mode === 'series-new' ? 'POST' : 'PUT', mode === 'series-new' ? '/series' : `/series/${id}`, body);
      toast('Đã lưu lịch lặp.');
      go('#/series');
      return;
    }
    if (!edit && repeatOn.checked) Object.assign(body, { everyDays: Number(every.value), ahead: aheadSel.value ? Number(aheadSel.value) : null });
    const r = await api(edit ? 'PUT' : 'POST', edit ? `/events/${id}` : '/events', body);
    toast(edit ? `Đã lưu.${r.moved ? ` ${r.moved} người được chuyển sang Dự bị.` : ''}${r.timeChanged ? ' Giờ đã đổi, bạn nên gọi mọi người để báo.' : ''}` : 'Đã đăng lên Discord.');
    go(`#/e/${edit ? id : r.id}`);
  });
  if (mode === 'series-new') date.addEventListener('change', () => { if (date.value && !postDate.value) postDate.value = addDays(date.value, -4); });
  const heading = { new: 'Tạo sự kiện', copy: 'Nhân bản sự kiện', edit: 'Sửa sự kiện', 'series-new': 'Tạo lịch lặp', 'series-edit': 'Sửa lịch lặp' }[mode];
  return [h('div.head', {}, h('h1', {}, heading), edit && src.series && h('a.btn', { href: `#/series/${src.seriesId}/edit` }, 'Sửa cả lịch lặp')),
    h('div.formwrap', {}, form, h('aside', {}, h('p.small.muted', {}, 'Xem trước trên Discord'), preview))];
}

export { repeatText };
