import { addDays, today, api, app, ask, channelName, checks, emojiField, emojiFor, field, go, group, h, minutes, option, pickMember, reminderChecks, repeatText, rich, roleChecks, submitForm, toast, typed } from './util.js';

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
const WEEKDAYS = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
/** Phút tính từ mốc chung, đủ để so sánh hai ngày giờ cùng múi giờ. */
const toMin = (v) => (v ? Date.parse(`${v.date}T${v.time}:00Z`) / 60000 : null);
export function dtText(v) {
  if (!v) return '';
  const d = new Date(`${v.date}T00:00:00Z`);
  return `${WEEKDAYS[d.getUTCDay()]}, ${v.date.slice(8)}/${v.date.slice(5, 7)}/${v.date.slice(0, 4)} · ${v.time}`;
}

/** Hộp chọn: lịch tháng bên trái, cột giờ và cột phút bên phải. Trả về { date, time } hoặc null nếu huỷ. */
function pickDateTime({ title, value, fallbackTime = '20:00' }) {
  return new Promise((done) => {
    const first = today();
    let date = value?.date ?? null;
    let [hh, mm] = (value?.time ?? fallbackTime).split(':');
    let view = (date ?? first).slice(0, 7);
    let result = null;
    const summary = h('p.dtsum', { 'aria-live': 'polite' });
    const cal = h('div.cal7');
    const head = h('div.calhead');
    const save = h('button.btn.primary', { type: 'button', onclick: () => { result = { date, time: `${hh}:${mm}` }; dlg.close(); } }, 'Lưu');
    const show = () => {
      summary.textContent = date ? dtText({ date, time: `${hh}:${mm}` }) : 'Chọn một ngày trong lịch';
      save.disabled = !date;
    };
    const drawCal = () => {
      const [y, m] = view.split('-').map(Number);
      const firstDay = `${view}-01`;
      const lead = (new Date(`${firstDay}T00:00:00Z`).getUTCDay() + 6) % 7;
      const start = addDays(firstDay, -lead);
      const month = new Intl.DateTimeFormat('vi-VN', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(`${firstDay}T00:00:00Z`));
      const move = (n) => { view = addDays(`${view}-15`, n * 30).slice(0, 7); drawCal(); };
      head.replaceChildren(
        h('button.x', { type: 'button', 'aria-label': 'Tháng trước', onclick: () => move(-1) }, '‹'),
        h('b', {}, month[0].toUpperCase() + month.slice(1)),
        h('button.x', { type: 'button', 'aria-label': 'Tháng sau', onclick: () => move(1) }, '›'));
      cal.replaceChildren(...['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((d) => h('span.dow7', {}, d)),
        ...Array.from({ length: 42 }, (_, i) => {
          const iso = addDays(start, i);
          const past = iso < first;
          return h(`button.day7${iso.slice(0, 7) === view ? '' : '.other'}${iso === first ? '.now' : ''}${iso === date ? '.on' : ''}`, {
            type: 'button', disabled: past, 'aria-pressed': String(iso === date), 'aria-label': dtText({ date: iso, time: '' }).replace(' · ', ''),
            onclick: () => { date = iso; if (iso.slice(0, 7) !== view) view = iso.slice(0, 7); drawCal(); show(); },
          }, String(Number(iso.slice(8))));
        }));
      void y; void m;
    };
    const wheel = (count, chosen, label, pick) => {
      const box = h('div.wheel', { role: 'listbox', 'aria-label': label });
      const items = Array.from({ length: count }, (_, n) => h(`button${pad(n) === chosen ? '.on' : ''}`, {
        type: 'button', role: 'option', 'aria-selected': String(pad(n) === chosen),
        onclick: (ev) => {
          for (const b of box.children) { b.classList.remove('on'); b.setAttribute('aria-selected', 'false'); }
          ev.currentTarget.classList.add('on');
          ev.currentTarget.setAttribute('aria-selected', 'true');
          pick(pad(n));
          show();
        },
      }, pad(n)));
      box.append(...items);
      return box;
    };
    const hours = wheel(24, hh, 'Giờ', (v) => { hh = v; });
    const mins = wheel(60, mm, 'Phút', (v) => { mm = v; });
    const dlg = h('dialog.dtdlg', { onclose: () => { dlg.remove(); done(result); } },
      h('div.stack', {}, h('h2', {}, title), summary,
        h('div.dtbody', {}, h('div', {}, head, cal), h('div.wheels', {}, h('div', {}, h('span.small.muted', {}, 'Giờ'), hours), h('div', {}, h('span.small.muted', {}, 'Phút'), mins))),
        h('div.row.end', {}, h('button.btn', { type: 'button', onclick: () => dlg.close() }, 'Huỷ'), save)));
    drawCal();
    show();
    document.body.append(dlg);
    dlg.showModal();
    for (const w of [hours, mins]) w.querySelector('.on')?.scrollIntoView({ block: 'center' });
  });
}

/** Nút hiện ngày giờ đã chọn, bấm để mở hộp chọn. */
function dateTimeField({ title, value, empty = 'Bấm để chọn ngày giờ', fallbackTime }) {
  let current = value?.date ? value : null;
  const label = h('span');
  const b = h('button.btn.dtbtn', {
    type: 'button',
    onclick: async () => {
      const v = await pickDateTime({ title, value: current, fallbackTime });
      if (!v) return;
      current = v;
      draw();
      b.dispatchEvent(new Event('change', { bubbles: true }));
    },
  }, '📅 ', label);
  const draw = () => { label.textContent = current ? dtText(current) : empty; b.classList.toggle('unset', !current); };
  draw();
  return { el: b, read: () => current };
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
  const startAt = dateTimeField({ title: series ? 'Buổi tiếp theo bắt đầu lúc' : 'Sự kiện bắt đầu lúc', value: keepDate ? { date: d.date, time: d.time } : null, fallbackTime: d.time });
  const posted = edit && src.posted;
  // Mở báo danh: lúc bot đăng tin nhắn và tạo sự kiện Discord.
  const openInit = series ? { date: d.postDate, time: d.postTime } : d.openDate ? { date: d.openDate, time: d.openTime } : null;
  const openMode = h('select', { disabled: posted, 'aria-label': 'Cách mở báo danh' },
    !series && option('now', 'Ngay khi bấm Đăng', openInit ? '' : 'now'), option('at', 'Hẹn ngày giờ…', openInit || series ? 'at' : ''));
  const openAt = dateTimeField({ title: 'Mở báo danh (bot đăng tin) lúc', value: openInit, fallbackTime: '14:00' });
  const timeline = h('ol.timeline', { 'aria-live': 'polite' });
  const roles = roleEditor(d.roles);
  const statuses = statusEditor(d.statuses);
  const channel = h('select', { required: true, disabled: edit }, option('', 'Chọn kênh…', d.channelId), S.channels.map((c) => option(c.id, `#${c.name}`, d.channelId ?? (S.channels.length === 1 ? c.id : null))));
  if (edit && !S.channels.some((c) => c.id === d.channelId)) channel.append(option(d.channelId, channelName(d.channelId), d.channelId));
  const ping = h('select', {}, option('', 'Không gọi ai', d.pingRole), S.roles.map((r) => option(r.id, r.name, d.pingRole)));
  const reminders = reminderChecks(d.reminders);
  const close = durationPicker(S.closes, d.closeMin, (m) => (m ? `Trước giờ bắt đầu ${minutes(m)}` : 'Khi sự kiện bắt đầu'), { min: 0, max: S.maxClose });
  const duration = durationPicker(S.durations, d.duration, minutes, { min: 10, max: S.maxDuration });
  const allowed = roleChecks(d.allowedRoles);
  const denied = roleChecks(d.deniedRoles);
  const thread = h('input', { type: 'checkbox', checked: d.thread });
  const discordEvent = h('input', { type: 'checkbox', checked: d.discordEvent });
  const voice = h('select', {}, option('', 'Dẫn tới tin nhắn báo danh', d.voiceId), S.voices.map((c) => option(c.id, `🔊 ${c.name}`, d.voiceId)));
  const every = h('input', { type: 'number', min: 1, max: 60, value: d.everyDays || 7, required: true });
  const repeatOn = h('input', { type: 'checkbox', checked: series });
  const aheadSel = h('select', {}, option('', 'Như buổi đầu (hoặc khi buổi trước kết thúc)', ''), [1, 2, 3, 4, 5, 6, 7].map((n) => option(n * 1440, `Trước giờ bắt đầu ${n} ngày`, '')));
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
      h('div.pgrid', {}, h('span', {}, `🚩 ${leader.name}`), h('span', {}, '👥 0 báo danh'), h('span', {}, `🕒 ${startAt.read()?.time ?? '--:--'}`)),
      h('div.pgrid', {}, list.map((r) => h('span', {}, rich(r.emoji), ' ', h('u', {}, r.name), ` (0${r.limit ? `/${r.limit}` : ''})`))),
      h('div.pselect', {}, 'Chọn phái / vai trò để báo danh ▾'),
      h('div.row', {}, statuses.read().filter((s) => s.label.trim()).map((s) => h('span.pbtn', {}, rich(s.emoji), ` ${s.label}`))),
    );
    drawTimeline();
    repeatBox.hidden = !series && !repeatOn.checked;
    voiceBox.hidden = !discordEvent.checked;
  };

  const repeatBox = h('div.stack', {}, h('div.two', {},
    field('Lặp lại mỗi (ngày)', every, '7 là hằng tuần, 14 là hai tuần một lần'),
    series ? null : field('Các buổi sau mở báo danh lúc nào', aheadSel, 'Khi hẹn giờ mở báo danh ở trên, các buổi sau mở cách giờ bắt đầu y như vậy.')));

  /** Dòng thời gian: mở báo danh → khoá → bắt đầu → kết thúc. */
  function drawTimeline() {
    openAt.el.hidden = openMode.value !== 'at';
    const s0 = startAt.read();
    const fmt = (min) => { const x = new Date(min * 60000).toISOString(); return dtText({ date: x.slice(0, 10), time: x.slice(11, 16) }); };
    let closeMin = 0;
    let durMin = 120;
    try { closeMin = close.read(); durMin = duration.read(); } catch { /* đang nhập dở */ }
    const st = toMin(s0);
    const open = openMode.value === 'at' ? openAt.read() : null;
    const item = (icon, label, text, bad) => h(`li${bad ? '.bad' : ''}`, {}, h('span.tlicon', {}, icon), h('div', {}, h('b', {}, label), h('div.small', {}, text)));
    timeline.replaceChildren(
      item('📢', 'Mở báo danh', posted ? 'Đã đăng' : open ? fmt(toMin(open)) : series ? 'Chưa chọn' : 'Ngay khi bấm Đăng', st && open && toMin(open) >= st - closeMin),
      item('🔒', 'Khoá báo danh', st ? `${fmt(st - closeMin)}${closeMin ? '' : ' (khi bắt đầu)'}` : '—'),
      item('🕒', 'Bắt đầu sự kiện', s0 ? dtText(s0) : 'Chưa chọn'),
      item('🏁', 'Kết thúc', st ? fmt(st + durMin) : '—'));
  }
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
    h('fieldset', {}, h('legend', {}, series ? 'Thời gian buổi tiếp theo' : 'Thời gian'),
      h('div.timegrid', {},
        h('section.tbox', {}, h('h3', {}, '🕒 Sự kiện'), group('Bắt đầu lúc', 'Giờ mọi người vào chơi.', startAt.el), group('Kéo dài', null, duration.el)),
        h('section.tbox', {}, h('h3', {}, '📝 Báo danh'),
          group(series ? 'Mở báo danh (đăng tin) lúc' : 'Mở báo danh (đăng tin)', posted ? 'Tin nhắn đã được đăng.' : 'Đến giờ này bot mới đăng tin nhắn và tạo sự kiện Discord.', series ? null : openMode, openAt.el),
          group('Khoá báo danh', 'Sau giờ này chỉ còn báo trễ hoặc báo vắng được.', close.el))),
      timeline),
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
      title: title.value, description: desc.value, color: color.value, image: image.value, leaderId: leader.id, date: startAt.read()?.date ?? '', time: startAt.read()?.time ?? '', roles: roles.read(), statuses: statuses.read(),
      channelId: channel.value, pingRole: ping.value || null, reminders: reminders.read(), closeMin: close.read(), duration: duration.read(), allowedRoles: allowed.read(),
      deniedRoles: denied.read(), thread: thread.checked, discordEvent: discordEvent.checked, voiceId: voice.value || null,
    };
    if (!startAt.read()) throw new Error('Chưa chọn giờ bắt đầu sự kiện.');
    const open = openMode.value === 'at' || series ? openAt.read() : null;
    if ((openMode.value === 'at' || series) && !open) throw new Error('Chưa chọn giờ mở báo danh.');
    if (series) {
      Object.assign(body, { everyDays: Number(every.value), postDate: open.date, postTime: open.time, active: active.checked });
      await api(mode === 'series-new' ? 'POST' : 'PUT', mode === 'series-new' ? '/series' : `/series/${id}`, body);
      toast('Đã lưu lịch lặp.');
      go('#/series');
      return;
    }
    if (open && !posted) Object.assign(body, { openDate: open.date, openTime: open.time });
    if (!edit && repeatOn.checked) Object.assign(body, { everyDays: Number(every.value), ahead: aheadSel.value ? Number(aheadSel.value) : null });
    const r = await api(edit ? 'PUT' : 'POST', edit ? `/events/${id}` : '/events', body);
    toast(edit ? `Đã lưu.${r.moved ? ` ${r.moved} người được chuyển sang Dự bị.` : ''}${r.timeChanged ? ' Giờ đã đổi, bạn nên gọi mọi người để báo.' : ''}`
      : r.scheduled ? `Đã hẹn: bot sẽ đăng tin lúc ${dtText(open)}.` : 'Đã đăng lên Discord.');
    go(`#/e/${edit ? id : r.id}`);
  });
  const heading = { new: 'Tạo sự kiện', copy: 'Nhân bản sự kiện', edit: 'Sửa sự kiện', 'series-new': 'Tạo lịch lặp', 'series-edit': 'Sửa lịch lặp' }[mode];
  return [h('div.head', {}, h('h1', {}, heading), edit && src.series && h('a.btn', { href: `#/series/${src.seriesId}/edit` }, 'Sửa cả lịch lặp')),
    h('div.formwrap', {}, form, h('aside', {}, h('p.small.muted', {}, 'Xem trước trên Discord'), preview))];
}

export { repeatText };
