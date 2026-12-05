export const $ = (s) => document.querySelector(s);
/** Dữ liệu chung từ máy chủ, nạp lại mỗi lần chuyển trang. */
export const app = { S: null, guild: null, render: () => {} };
/** Mọi trang nằm dưới server đang chọn, nên mở nhiều server ở nhiều tab không bị lẫn. */
export const url = (hash) => (app.guild && hash.startsWith('#/') && !hash.startsWith('#/servers') ? `#/g/${app.guild}${hash.slice(1)}` : hash);
export const go = (hash) => { location.hash = url(hash); };

/** Tạo phần tử; mọi chữ đều đi qua text node nên nội dung người dùng không thể chèn HTML. */
export function h(tag, props = {}, ...children) {
  const [name, ...classes] = tag.split('.');
  const el = document.createElement(name);
  if (classes.length) el.className = classes.join(' ');
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'href') el.href = url(v);
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...children.flat(3).filter((c) => c !== null && c !== undefined && c !== false && c !== ''));
  return el;
}

export async function api(method, path, body) {
  const res = await fetch(`/api${path}`, { method, headers: { ...(app.guild ? { 'X-Guild': app.guild } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error ?? 'Không kết nối được với bot.'), { status: res.status });
  return data;
}

let toastTimer;
export function toast(text) {
  $('#toast').textContent = text;
  $('#toast').classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('#toast').classList.remove('on'), 4500);
}
/** Gọi máy chủ, báo kết quả bằng thông báo nổi rồi nạp lại trang. */
export async function run(fn, done) {
  try {
    const r = await fn();
    toast(typeof done === 'function' ? done(r) : done);
    return r ?? true;
  } catch (e) {
    toast(e.message);
    return null;
  } finally {
    app.render();
  }
}

/* ---- Thời gian ---- */
const fmt = (sec, o) => new Intl.DateTimeFormat('vi-VN', { timeZone: app.S.tz, ...o }).format(sec * 1000);
export const clock = (sec) => fmt(sec, { hour: '2-digit', minute: '2-digit', hour12: false });
export const part = fmt;
export const longDay = (sec) => fmt(sec, { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });
export const shortDay = (sec) => fmt(sec, { day: '2-digit', month: '2-digit', year: 'numeric' });
export function minutes(m) {
  if (m === 0) return 'đúng giờ';
  if (m % 1440 === 0) return `${m / 1440} ngày`;
  return m < 60 ? `${m} phút` : `${Math.floor(m / 60)} giờ${m % 60 ? ` ${m % 60} phút` : ''}`;
}
export function relative(sec) {
  const d = sec - Date.now() / 1000;
  const f = new Intl.RelativeTimeFormat('vi', { numeric: 'auto' });
  const a = Math.abs(d);
  if (a < 3600) return f.format(Math.round(d / 60), 'minute');
  return a < 86400 ? f.format(Math.round(d / 3600), 'hour') : f.format(Math.round(d / 86400), 'day');
}
/** Ngày hôm nay ở múi giờ của server, dạng YYYY-MM-DD. */
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: app.S.tz }).format(new Date());
export const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
export const isoLabel = (iso) => new Intl.DateTimeFormat('vi-VN', { timeZone: 'UTC', weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(`${iso}T00:00:00Z`));
export const repeatText = (n) => ({ 0: 'Không lặp lại', 1: 'Hằng ngày', 7: 'Hằng tuần', 14: '2 tuần một lần' })[n] ?? `${n} ngày một lần`;
export const remindText = (list) => (list.length ? list.map((m) => (m ? `trước ${minutes(m)}` : 'đúng giờ')).join(', ') : 'không nhắc');

/* ---- Emoji ---- */
/** Chữ có emoji riêng của server (<:ten:id>) → phần tử hiển thị được. */
export function rich(text) {
  return String(text ?? '').split(/(<a?:\w+:\d+>)/).filter(Boolean).map((t) => {
    const m = /^<(a?):(\w+):(\d+)>$/.exec(t);
    return m ? h('img.emoji', { src: `https://cdn.discordapp.com/emojis/${m[3]}.${m[1] ? 'gif' : 'webp'}?size=48`, alt: `:${m[2]}:`, title: `:${m[2]}:`, loading: 'lazy' }) : document.createTextNode(t);
  });
}
/** Trong ô nhập thì hiện :ten: cho gọn; máy chủ tự đổi lại. */
export const typed = (text) => String(text ?? '').replace(/<a?:(\w+):\d+>/g, ':$1:');

const COMMON = [...'⚔️|🛡️|🗡️|🏹|💚|🩸|🌸|🐍|🔷|🐉|🌙|⚙️|🔥|❄️|⚡|🌿|💀|👑|🏰|🚩|🐲|🧙|🥷|🎯|🎉|🏆|⭐|✨|💎|📋|📅|⏰|🕗|📢|🔔|🔒|✅|❌|🚫|❔|🪑|🍜|🧩|🎮|🎵|❤️|👍|😂|😎|😴|🥺|🐮|🐸|🐧'.split('|')];
/** Hộp chọn emoji. Trả về chuỗi emoji, '' để bỏ emoji, hoặc null nếu đóng. */
/** Thu nhỏ ảnh về 128px (giữ nguyên GIF động nếu đủ nhẹ) rồi trả về base64. */
async function shrink(file) {
  const raw = () => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = no; r.readAsDataURL(file); });
  if (file.type === 'image/gif' && file.size <= 256 * 1024) return raw();
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 128 / Math.max(bitmap.width, bitmap.height));
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) });
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png').split(',')[1];
}

/** Tải ảnh lên thành emoji của server. Trả về mã emoji hoặc null. */
async function uploadImage(name, status) {
  const file = await new Promise((ok) => {
    const input = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp', onchange: () => ok(input.files[0] ?? null) });
    input.addEventListener('cancel', () => ok(null));
    input.click();
  });
  if (!file) return null;
  status.textContent = 'Đang tải ảnh lên Discord…';
  try {
    const { code } = await api('POST', '/emojis', { name, image: await shrink(file) });
    const m = /^<(a?):(\w+):(\d+)>$/.exec(code);
    app.S.emojis.push({ id: m[3], name: m[2], animated: Boolean(m[1]) });
    toast('Đã tải ảnh lên thành emoji của server.');
    return code;
  } catch (e) {
    status.textContent = e.message;
    return null;
  }
}

export function pickEmoji({ clearable = false, upload = null } = {}) {
  return new Promise((done) => {
    let value = null;
    const status = h('p.small.muted', { role: 'status' }, 'Ảnh sẽ thành emoji riêng của server để hiện được trên Discord. PNG, JPG, GIF hoặc WEBP.');
    const pick = (v) => { value = v; dlg.close(); };
    const grid = h('div.emojis');
    const draw = (q = '') => grid.replaceChildren(
      ...app.S.emojis.filter((e) => e.name.toLowerCase().includes(q)).map((e) => {
        const code = `<${e.animated ? 'a' : ''}:${e.name}:${e.id}>`;
        return h('button', { type: 'button', title: e.name, onclick: () => pick(code) }, rich(code));
      }),
      ...(q ? [] : COMMON.map((c) => h('button', { type: 'button', onclick: () => pick(c) }, c))),
    );
    draw();
    const dlg = h('dialog', { onclose: () => { dlg.remove(); done(value); } },
      h('div.stack', {}, h('h2', {}, 'Chọn emoji'),
        upload && app.S.admin && h('div.stack', {}, h('button.btn', {
          type: 'button',
          onclick: async (ev) => {
            const button = ev.currentTarget;
            button.disabled = true;
            const code = await uploadImage(upload, status);
            button.disabled = false;
            if (code) pick(code);
          },
        }, '📷 Tải ảnh lên làm biểu tượng'), status),
        h('input', { type: 'search', placeholder: 'Tìm emoji của server…', oninput: (e) => draw(e.target.value.toLowerCase()) }), grid,
        h('div.row', {}, clearable && h('button.btn', { type: 'button', onclick: () => pick('') }, 'Không dùng emoji'), h('button.btn', { type: 'button', onclick: () => dlg.close() }, 'Đóng'))));
    document.body.append(dlg);
    dlg.showModal();
  });
}
/** Nút chèn emoji vào ô chữ. */
export function emojiFor(input) {
  return h('button.btn.tiny', {
    type: 'button',
    onclick: async () => {
      const at = input.selectionStart ?? input.value.length;
      const e = await pickEmoji();
      if (!e) return;
      const v = typed(e);
      input.value = input.value.slice(0, at) + v + input.value.slice(at);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
      input.setSelectionRange(at + v.length, at + v.length);
    },
  }, '😀 Thêm emoji');
}
/** Nút giữ một emoji (cho vai trò, mục báo danh). */
export function emojiField(value, label, uploadName = null) {
  let current = value ?? '';
  const draw = () => b.replaceChildren(...(current ? rich(current) : ['＋']));
  const b = h('button.btn.emojibtn', {
    type: 'button', title: label, 'aria-label': label,
    onclick: async () => {
      const e = await pickEmoji({ clearable: true, upload: uploadName?.() ?? null });
      if (e === null) return;
      current = e;
      draw();
      b.dispatchEvent(new Event('input', { bubbles: true }));
    },
  });
  draw();
  return { el: b, read: () => current };
}

/* ---- Hộp thoại ---- */
/** Hộp hỏi lại. Trả về false nếu huỷ; true hoặc nội dung đã nhập nếu đồng ý. */
export function ask({ title, text, ok, danger, input }) {
  return new Promise((done) => {
    const field = input && h('textarea', { maxLength: 500 });
    const dlg = h('dialog', { onclose: () => { done(dlg.returnValue === 'ok' ? (input ? field.value : true) : false); dlg.remove(); } },
      h('form.stack', { method: 'dialog' }, h('h2', {}, rich(title)), h('p', {}, text), input && h('label', {}, input, field),
        h('div.row', {}, h(`button.btn.${danger ? 'danger' : 'primary'}`, { value: 'ok' }, ok), h('button.btn', { value: 'no' }, 'Huỷ'))));
    document.body.append(dlg);
    dlg.showModal();
  });
}

/** Tìm thành viên; onpick trả về true thì đóng hộp. */
export function pickMember({ title, extra, onpick, onclose }) {
  const hits = h('div.hits');
  let timer;
  let turn = 0;
  const search = h('input', {
    type: 'search', placeholder: 'Gõ tên…', autocomplete: 'off',
    oninput: () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const mine = ++turn;
        const q = search.value.trim();
        const found = q ? await api('GET', `/members?q=${encodeURIComponent(q)}`).catch((e) => (toast(e.message), [])) : [];
        if (mine !== turn) return;
        hits.replaceChildren(...(found.length
          ? found.map((m) => h('button.btn', { type: 'button', onclick: async () => { if (await onpick(m)) dlg.close(); } }, m.name, h('span.muted.small', {}, `@${m.username}`)))
          : [h('p.muted.small', {}, q ? 'Không tìm thấy ai.' : '')]));
      }, 250);
    },
  });
  const dlg = h('dialog', { onclose: () => { dlg.remove(); onclose?.(); } }, h('div.stack', {}, h('h2', {}, title), extra,
    h('label', {}, 'Thành viên', h('span.hint', {}, 'Bấm vào tên để chọn'), search), hits, h('button.btn', { type: 'button', onclick: () => dlg.close() }, 'Đóng')));
  document.body.append(dlg);
  dlg.showModal();
  search.focus();
}

/* ---- Ô nhập ---- */
export const option = (value, label, chosen) => h('option', { value: String(value), selected: String(value) === String(chosen ?? '') }, label);
export const field = (label, control, hint) => h('label', {}, label, hint && h('span.hint', {}, hint), control);
export const group = (label, hint, ...els) => h('div.field', {}, label, hint && h('span.hint', {}, hint), ...els);
export function checks(list, chosen) {
  const boxes = list.map(([v, label, color]) => [v, h('input', { type: 'checkbox', checked: chosen.includes(v) }), label, color]);
  return {
    el: h('div.checks', {}, boxes.map(([, b, label, color]) => {
      const name = h('span', {}, label);
      if (color) name.style.color = color;
      return h('label.check', {}, b, name);
    })),
    read: () => boxes.filter(([, b]) => b.checked).map(([v]) => v),
  };
}
export const reminderChecks = (chosen) => checks([...app.S.reminderChoices].reverse().map((m) => [m, m ? `Trước ${minutes(m)}` : 'Đúng giờ']), chosen);
export const roleChecks = (chosen) => checks(app.S.roles.filter((r) => r.name !== '@everyone').map((r) => [r.id, r.name, r.color]), chosen);
/** Vai trò Discord hiện dạng chữ màu, ví dụ @Tố Vấn. */
export function mentions(ids, none) {
  const list = ids.map((id) => app.S.roles.find((r) => r.id === id)).filter(Boolean);
  if (!list.length) return none;
  return list.map((r) => {
    const el = h('span.mention', {}, r.name.startsWith('@') ? r.name : `@${r.name}`);
    if (r.color) el.style.color = r.color;
    return el;
  });
}
export const channelName = (id) => { const c = app.S.channels.find((x) => x.id === id); return c ? `#${c.name}` : 'kênh khác'; };

/** Gắn xử lý gửi cho form: khoá nút khi đang gửi, hiện lỗi ngay cạnh nút. */
export function submitForm(form, errorEl, fn) {
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const b = form.querySelector('button[type=submit]');
    b.disabled = true;
    errorEl.textContent = '';
    try {
      await fn();
    } catch (e) {
      errorEl.textContent = e.message;
    }
    b.disabled = false;
  });
  return form;
}
