import { roleEditor } from './form.js';
import {
  addDays, api, app, ask, channelName, clock, field, go, group, h, longDay, mentions, minutes, option, part, pickMember, relative, remindText, reminderChecks, repeatText,
  rich, roleChecks, run, shortDay, submitForm, toast, today,
} from './util.js';

const PHASES = { open: ['Đang mở', ''], locked: ['Đã khoá sổ', 'warn'], started: ['Đang diễn ra', ''], ended: ['Đã hoàn thành', 'off'], cancelled: ['Đã huỷ', 'off'] };
const phaseTag = (p) => h(`span.tag${PHASES[p][1] ? `.${PHASES[p][1]}` : ''}`, {}, PHASES[p][0]);
const count = (e) => `${e.going}${e.total ? `/${e.total}` : ''}`;

function eventCard(e) {
  const card = h('a.event', { href: `#/e/${e.id}` },
    h('div.date', {}, h('span.small.muted', {}, part(e.start, { weekday: 'short' })), h('b', {}, part(e.start, { day: '2-digit' })), h('span.small.muted', {}, part(e.start, { month: 'short' }))),
    h('div.mid', {}, h('h3', {}, rich(e.title)), h('div.small.muted', {}, `${clock(e.start)} · ${relative(e.start)} · ${channelName(e.channelId)}`),
      h('div.row', {}, phaseTag(e.phase), e.mine && h('span.tag', {}, '✓ Bạn đã báo danh'), e.seriesId && h('span.tag.off', {}, 'Lịch lặp'), !e.link && e.phase === 'open' && h('span.tag.warn', {}, e.postAt ? `Mở báo danh ${clock(e.postAt)} ${shortDay(e.postAt)}` : 'Đang chờ đăng'))),
    h('div.count', {}, h('b', {}, count(e)), h('div.small.muted', {}, e.waiting ? `${e.waiting} đang chờ` : 'người tham gia')));
  card.style.borderLeftColor = e.color;
  return h('li', {}, card);
}

export function listPage() {
  const { S } = app;
  return [
    h('div.head', {}, h('h1', {}, 'Sự kiện sắp tới'), S.admin && h('a.btn.primary', { href: '#/new' }, '+ Tạo sự kiện')),
    S.upcoming.length ? h('ul.events', {}, S.upcoming.map(eventCard))
      : h('div.panel.empty', {}, h('p', {}, 'Chưa có sự kiện nào sắp tới.'), S.admin && h('a.btn', { href: '#/new' }, 'Tạo sự kiện đầu tiên')),
  ];
}

export async function historyPage() {
  const all = await api('GET', '/history');
  const box = h('ul.events');
  const draw = (q = '') => {
    const list = all.filter((e) => e.title.toLowerCase().includes(q.toLowerCase()) || shortDay(e.start).includes(q));
    box.replaceChildren(...(list.length ? list.map(eventCard) : [h('li.muted', {}, all.length ? 'Không có sự kiện khớp.' : 'Chưa có sự kiện nào hoàn thành.')]));
  };
  draw();
  return [h('div.head', {}, h('h1', {}, 'Sự kiện đã hoàn thành'), h('input.narrow', { type: 'search', placeholder: 'Tìm theo tên hoặc ngày…', 'aria-label': 'Tìm sự kiện', oninput: (e) => draw(e.target.value) })), box];
}

/* ---------- Lịch ---------- */

export async function calendarPage(month) {
  const { S } = app;
  const now = today();
  const ym = /^\d{4}-\d{2}$/.test(month ?? '') ? month : now.slice(0, 7);
  const first = `${ym}-01`;
  const lead = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7; // tuần bắt đầu từ thứ Hai
  const from = addDays(first, -lead);
  const next = addDays(first, 31).slice(0, 7);
  const prev = addDays(first, -1).slice(0, 7);
  let weeks = 4;
  while (addDays(from, weeks * 7) < `${next}-01`) weeks++;
  const last = addDays(from, weeks * 7 - 1);
  const sec = (iso) => Date.parse(`${iso}T00:00:00Z`) / 1000;
  const events = await api('GET', `/calendar?from=${sec(from) - 86400}&to=${sec(last) + 2 * 86400}`);
  const days = new Map();
  const put = (iso, el) => days.set(iso, [...(days.get(iso) ?? []), el]);
  for (const e of events) {
    const el = h('a.cal', { href: `#/e/${e.id}`, title: e.title }, h('b', {}, rich(e.title)), h('span.small', {}, `${e.time} · 👥 ${e.going}`, e.mine && h('span.ok', { title: 'Bạn đã báo danh' }, ' ✓')));
    el.style.borderLeftColor = e.color;
    if (e.phase === 'ended') el.classList.add('done');
    put(e.date, el);
  }
  // Các buổi sắp tới của lịch lặp, chưa đăng: viền nét đứt.
  for (const s of S.series.filter((x) => x.active)) {
    for (let d = s.date; d <= last; d = addDays(d, s.everyDays)) {
      if (d < from) continue;
      const el = h('a.cal.plan', { href: `#/series/${s.id}`, title: `${s.title} (chưa đăng)` }, h('b', {}, rich(s.title)), h('span.small', {}, `${s.time} · chưa đăng`));
      el.style.borderLeftColor = s.color;
      put(d, el);
    }
  }
  const label = new Intl.DateTimeFormat('vi-VN', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(`${first}T00:00:00Z`));
  const cells = Array.from({ length: weeks * 7 }, (_, i) => {
    const iso = addDays(from, i);
    const list = days.get(iso) ?? [];
    return h(`div.day${iso.startsWith(ym) ? '' : '.out'}${iso === now ? '.today' : ''}${list.length ? '' : '.none'}`, {},
      h('span.num', {}, h('span.wd', {}, ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'][i % 7]), String(Number(iso.slice(8)))), list);
  });
  return [
    h('div.head', {}, h('div.row', {}, h('a.btn', { href: `#/calendar/${prev}`, 'aria-label': 'Tháng trước' }, '‹'), h('h1.month', {}, label), h('a.btn', { href: `#/calendar/${next}`, 'aria-label': 'Tháng sau' }, '›'), ym !== now.slice(0, 7) && h('a.btn', { href: '#/calendar' }, 'Hôm nay')),
      S.admin && h('a.btn.primary', { href: '#/new' }, '+ Tạo sự kiện')),
    h('div.calendar', {}, ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'].map((d) => h('div.dow', {}, d)), cells),
    h('p.small.muted', {}, 'Viền liền: đã đăng. Viền nét đứt: buổi sắp tới của lịch lặp, chưa đăng.'),
  ];
}

/* ---------- Điểm danh ---------- */

export async function attendancePage() {
  const { S } = app;
  let data = await api('GET', '/attendance');
  const csvCell = (v) => `"${String(v).replace(/^([=+\-@\t\r])/, "'$1").replace(/"/g, '""')}"`;
  const search = h('input', { type: 'search', placeholder: 'Tìm thành viên…', 'aria-label': 'Tìm thành viên', oninput: () => draw() });
  const sort = h('select', { 'aria-label': 'Sắp xếp', onchange: () => draw() }, option('az', 'Tên A → Z'), option('high', 'Chuyên cần cao → thấp'), option('low', 'Chuyên cần thấp → cao'));
  const which = h('select', { 'aria-label': 'Lọc sự kiện', onchange: () => draw() });
  const role = h('select', { 'aria-label': 'Lọc vai trò', disabled: !S.memberIntent, title: S.memberIntent ? '' : 'Cần bật Server Members Intent' }, option('', 'Mọi thành viên'), S.roles.filter((r) => r.name !== '@everyone').map((r) => option(r.id, `@${r.name}`)));
  const past = h('input', { type: 'checkbox', onchange: () => draw() });
  const fillEvents = () => which.replaceChildren(option('', 'Mọi sự kiện'), ...[...new Set(data.events.map((e) => e.title))].map((t) => option(t, t.replace(/<a?:(\w+):\d+>/g, ':$1:'))));
  role.addEventListener('change', async () => {
    try {
      data = await api('GET', `/attendance${role.value ? `?role=${role.value}` : ''}`);
      fillEvents();
      draw();
    } catch (e) { toast(e.message); }
  });
  fillEvents();
  const wrap = h('div.attwrap', { tabIndex: 0, role: 'region', 'aria-label': 'Bảng điểm danh' });
  const info = h('span.small.muted');
  const went = (code) => code === 'go' || code === 'late';

  function view() {
    const events = data.events.filter((e) => (!which.value || e.title === which.value) && (!past.checked || ['ended', 'started'].includes(e.phase)));
    const q = search.value.trim().toLowerCase();
    const people = data.members.filter((m) => m.name.toLowerCase().includes(q)).map((m) => {
      const mine = data.marks[m.id] ?? {};
      const hits = events.filter((e) => went(mine[e.id])).length;
      return { ...m, mine, percent: events.length ? Math.round((hits / events.length) * 100) : 0 };
    });
    const byName = (a, b) => a.name.localeCompare(b.name, 'vi');
    people.sort({ az: byName, high: (a, b) => b.percent - a.percent || byName(a, b), low: (a, b) => a.percent - b.percent || byName(a, b) }[sort.value]);
    return { events, people };
  }
  function mark(e, code) {
    if (!code) return h('td');
    if (went(code)) return h('td.yes', { title: code === 'late' ? 'Đến trễ' : 'Có mặt' }, code === 'late' ? '⏰' : '');
    if (code === 'wait') return h('td', { title: 'Hàng chờ' }, '⏳');
    const st = e.statuses.find((s) => s.key === code) ?? { emoji: '•', label: 'Khác' };
    return h('td', { title: st.label }, rich(st.emoji ?? '•'));
  }
  function draw() {
    const { events, people } = view();
    info.textContent = `${events.length} sự kiện / ${people.length} thành viên`;
    if (!events.length || !people.length) { wrap.replaceChildren(h('p.empty.muted', {}, 'Chưa có dữ liệu khớp.')); return; }
    const level = (p) => (p >= 80 ? 'lv-good' : p >= 50 ? 'lv-mid' : 'lv-bad');
    wrap.replaceChildren(h('table.att', {},
      h('thead', {},
        h('tr.names', {}, h('th.corner', {}, info), people.map((m) => {
          const name = h('span', {}, m.name);
          if (m.color) name.style.color = m.color;
          return h('th', { scope: 'col', title: m.name }, h('div', {}, name), m.avatar ? h('img.avatar', { src: m.avatar, alt: '', loading: 'lazy' }) : h('span.avatar', {}, [...m.name][0] ?? '?'));
        })),
        h('tr.pct', {}, h('th.corner', { scope: 'row' }, 'Chuyên cần'), people.map((m) => h(`td.${level(m.percent)}`, {}, `${m.percent}%`)))),
      h('tbody', {}, events.map((e) => {
        const th = h('th', { scope: 'row' }, h('a', { href: `#/e/${e.id}`, title: e.title }, `${shortDay(e.start)} · ${clock(e.start)}`));
        th.style.borderLeftColor = e.color;
        return h('tr', {}, th, people.map((m) => mark(e, m.mine[e.id])));
      }))));
  }
  draw();
  const exportCsv = () => {
    const { events, people } = view();
    const word = (e, c) => (!c ? '' : c === 'go' ? 'Có mặt' : c === 'late' ? 'Đến trễ' : c === 'wait' ? 'Hàng chờ' : e.statuses.find((s) => s.key === c)?.label ?? 'Khác');
    const lines = [['Thành viên', 'Chuyên cần', ...events.map((e) => `${shortDay(e.start)} ${clock(e.start)}`)], ...people.map((m) => [m.name, `${m.percent}%`, ...events.map((e) => word(e, m.mine[e.id]))])];
    const blob = URL.createObjectURL(new Blob([`﻿${lines.map((l) => l.map(csvCell).join(',')).join('\r\n')}`], { type: 'text/csv' }));
    h('a', { href: blob, download: 'diem-danh.csv' }).click();
    setTimeout(() => URL.revokeObjectURL(blob), 5000);
  };
  return [h('div.head', {}, h('h1', {}, 'Điểm danh'), h('button.btn', { onclick: exportCsv }, 'Xuất file Excel')),
    h('div.filters', {}, search, sort, which, role, h('label.check', {}, past, 'Chỉ tính buổi đã diễn ra')), wrap,
    h('p.small.muted', {}, 'Ô xanh: có mặt trong danh sách chính thức. Chuyên cần = số buổi có mặt / số buổi đang hiện.')];
}

/* ---------- Chi tiết / xem lại ---------- */

const icon = (sym, label, ...value) => h('div.meta', {}, h('span.sym', { title: label, 'aria-label': label, role: 'img' }, sym), h('span', {}, ...value));

export async function detailPage(id) {
  const { S } = app;
  const e = await api('GET', `/events/${id}`);
  const ended = ['ended', 'cancelled'].includes(e.phase);
  const live = S.admin && !ended;
  const emojiOf = new Map(e.roles.map((r) => [r.id, r.emoji]));

  const person = (p, emoji) => h('li', {}, h('span.em', {}, rich(emoji)), h('span.no', {}, String(p.no).padStart(2, '0')),
    h('div.who', {}, h('b', {}, p.name), p.status === 'late' && ' ⏰', p.class && h('span.muted', {}, ` · ${p.class}`), p.note && h('div.small.muted', {}, `💬 ${p.note}`)),
    live && h('button.x', {
      title: `Gỡ ${p.name}`, 'aria-label': `Gỡ ${p.name}`,
      onclick: async () => {
        if (await ask({ title: `Gỡ ${p.name}?`, text: 'Người này sẽ bị xoá khỏi danh sách báo danh.', ok: 'Gỡ', danger: true })) run(() => api('DELETE', `/events/${id}/members/${p.userId}`), `Đã gỡ ${p.name}.`);
      },
    }, '✕'));
  const column = (head, n, people) => h('section.col', {}, h('h3', {}, head, h('span.muted', {}, ` ${n}`)), h('ul', {}, people));

  const actions = S.admin ? h('div.actions', {},
    live && h('a.btn.primary', { href: `#/e/${id}/edit` }, 'Sửa sự kiện'),
    live && !e.posted && h('button.btn', {
      onclick: async () => {
        if (await ask({ title: 'Đăng ngay?', text: `Bot sẽ đăng tin và mở báo danh ngay bây giờ tại ${channelName(e.channelId)}, không chờ tới giờ hẹn.`, ok: 'Đăng ngay' })) run(() => api('POST', `/events/${id}/post`, {}), 'Đã đăng lên Discord.');
      },
    }, 'Đăng ngay'),
    live && h('button.btn', { onclick: () => addMember(e) }, 'Thêm người'),
    live && h('button.btn', {
      disabled: !e.going,
      onclick: async () => {
        const text = await ask({ title: 'Gọi mọi người', text: `Bot sẽ nhắc tên ${e.going} người trong danh sách chính thức tại ${channelName(e.channelId)}.`, ok: 'Gửi', input: 'Lời nhắn (không bắt buộc)' });
        if (text !== false) run(() => api('POST', `/events/${id}/ping`, { text }), (r) => `Đã gọi ${r.count} người.`);
      },
    }, 'Thông báo'),
    live && h('button.btn', { onclick: () => run(() => api('POST', `/events/${id}/lock`, { closed: !e.closed }), e.closed ? 'Đã mở lại báo danh.' : 'Đã khoá báo danh.') }, e.closed ? 'Mở lại báo danh' : 'Khoá báo danh'),
    h('a.btn', { href: `#/copy/${id}` }, 'Nhân bản'), h('a.btn', { href: `/api/events/${id}/csv?g=${app.guild}`, download: '' }, 'Xuất Excel'),
    e.series && h('a.btn', { href: `#/series/${e.seriesId}` }, 'Lịch lặp'),
    h('button.btn.danger', {
      onclick: async () => {
        if (!(await ask({ title: `Xoá “${e.title}”?`, text: `Toàn bộ báo danh sẽ bị xoá, không thể hoàn tác.${e.series ? ' Lịch lặp vẫn chạy; muốn dừng hãy vào mục Lịch lặp.' : ''}`, ok: 'Xoá sự kiện', danger: true }))) return;
        try {
          const r = await api('DELETE', `/events/${id}`);
          toast(r.messageLeft ? 'Đã xoá, nhưng bot không xoá được tin nhắn trên Discord.' : 'Đã xoá sự kiện.');
          go(ended ? '#/history' : '#/');
        } catch (err) { toast(err.message); }
      },
    }, 'Xoá')) : null;

  const top = h('section.panel.hero', {},
    h('div.metas', {}, icon('🚩', 'Trưởng nhóm', e.leaderName), icon('#', 'Kênh', channelName(e.channelId)), icon('👥', 'Số người', `${count(e)}${e.waiting ? ` · ${e.waiting} chờ` : ''}`),
      !e.posted && icon('📢', 'Mở báo danh', e.postAt ? `Bot sẽ đăng tin lúc ${clock(e.postAt)} ${shortDay(e.postAt)}` : 'Đang chờ đăng'),
      icon('🔒', 'Khoá báo danh', e.closeMin ? `${clock(e.start - e.closeMin * 60)} ${shortDay(e.start - e.closeMin * 60)}` : 'Khi sự kiện bắt đầu'),
      icon('🔔', 'Nhắc người báo danh', remindText(e.reminders)), icon('🛡️', 'Ai được báo danh', mentions(e.allowedRoles, 'Tất cả')), e.deniedRoles.length ? icon('🚫', 'Không được báo danh', mentions(e.deniedRoles, '')) : null,
      e.discordEvent && icon('📅', 'Sự kiện Discord', 'Có ở mục Sự kiện của Discord')),
    h('div.when', {}, h('div.big', {}, longDay(e.start)), h('div.big', {}, clock(e.start)), h('div.row.center', {}, phaseTag(e.phase), h('span.muted', {}, relative(e.start))), e.link && h('a.small', { href: e.link, target: '_blank', rel: 'noopener' }, 'Mở trong Discord')),
    actions,
    e.description && h('p.desc.full', {}, rich(e.description)));
  top.style.borderLeftColor = e.color;

  return [
    h('p', {}, h('a', { href: ended ? '#/history' : '#/' }, ended ? '← Sự kiện đã hoàn thành' : '← Sự kiện sắp tới')),
    h('h1.center.title', {}, rich(e.title)), top,
    h('div.roster', {}, e.roster.map(({ role, main, wait }) => column([h('span.em', {}, rich(role.emoji)), ` ${role.name}`], `${main.length}${role.limit ? `/${role.limit}` : ''}`,
      [...main.map((p) => person(p, role.emoji)), ...(wait.length ? [h('li.muted.small', {}, `⏳ Hàng chờ ${wait.length}`), ...wait.map((p) => person(p, role.emoji))] : [])]))),
    e.groups.length ? h('div.roster', {}, e.groups.map(({ status, list }) => column([h('span.em', {}, rich(status.emoji)), ` ${status.label}`], list.length, list.map((p) => person(p, emojiOf.get(p.roleId)))))) : null,
    ended ? null : missingBox(e, live),
  ];
}

function missingBox(e, live) {
  const { S } = app;
  const out = h('div.stack');
  const sel = h('select', {
    'aria-label': 'Vai trò',
    onchange: async () => {
      if (!sel.value) return out.replaceChildren();
      try {
        const r = await api('GET', `/events/${e.id}/missing?role=${sel.value}`);
        out.replaceChildren(h('p', {}, h('b', {}, String(r.missing.length)), ` / ${r.total} thành viên chưa báo danh`),
          h('div.chips', {}, r.missing.map((m) => h('span.chip', {}, m.avatar && h('img.avatar', { src: m.avatar, alt: '' }), m.name))),
          live && r.missing.length ? h('div', {}, h('button.btn', {
            onclick: async () => {
              if (await ask({ title: `Nhắc ${r.missing.length} người?`, text: `Bot sẽ nhắc tên họ tại ${channelName(e.channelId)}.`, ok: 'Nhắc' })) run(() => api('POST', `/events/${e.id}/nag`, { roleId: sel.value }), (x) => `Đã nhắc ${x.count} người.`);
            },
          }, `Nhắc ${r.missing.length} người này`)) : '');
      } catch (err) { out.replaceChildren(h('p.error', {}, err.message)); }
      return undefined;
    },
  }, option('', 'Chọn vai trò Discord…'), S.roles.map((r) => option(r.id, r.name)));
  return h('section.panel.stack', {}, h('h2', {}, '🔎 Ai chưa báo danh?'), sel, out);
}

function addMember(event) {
  const where = h('select', {}, event.roles.map((r) => option(`r:${r.id}`, r.name)), event.statuses.map((s) => option(`s:${s.key}`, s.label)));
  pickMember({
    title: 'Thêm người', extra: h('label', {}, 'Vào mục', where), onclose: () => app.render(),
    onpick: async (m) => {
      const [kind, v] = where.value.split(':');
      try {
        await api('POST', `/events/${event.id}/members`, { userId: m.id, ...(kind === 'r' ? { roleId: v } : { status: v }) });
        toast(`Đã thêm ${m.name}.`);
        return true;
      } catch (e) {
        toast(e.message);
        return false;
      }
    },
  });
}

/* ---------- Lịch lặp ---------- */

export function seriesPage() {
  const { S } = app;
  return [
    h('div.head', {}, h('h1', {}, 'Lịch lặp'), S.admin && h('a.btn.primary', { href: '#/series/new' }, '+ Tạo lịch lặp')),
    S.series.length ? h('ul.events', {}, S.series.map((s) => {
      const a = h('a.event.two-col', { href: `#/series/${s.id}` }, h('div.mid', {}, h('h3', {}, rich(s.title)), h('div.small.muted', {}, `${repeatText(s.everyDays)} · buổi tới ${shortDay(s.start)} lúc ${s.time} · đăng ${shortDay(s.postAt)} lúc ${s.postTime}`)),
        h(`span.tag${s.active ? '' : '.off'}`, {}, s.active ? 'Đang chạy' : 'Tạm dừng'));
      a.style.borderLeftColor = s.color;
      return h('li', {}, a);
    })) : h('div.panel.empty', {}, h('p', {}, 'Chưa có lịch lặp. Lịch lặp tự đăng sự kiện mới theo chu kỳ bạn đặt.'), S.admin && h('a.btn', { href: '#/series/new' }, 'Tạo lịch lặp')),
  ];
}

export function seriesDetail(id) {
  const { S } = app;
  const s = S.series.find((x) => String(x.id) === id);
  if (!s) return [h('div.panel.empty', {}, h('p', {}, 'Lịch lặp này không còn nữa.'), h('a.btn', { href: '#/series' }, 'Về danh sách'))];
  const panel = h('section.panel.hero', {},
    h('div.metas', {}, icon('👤', 'Người tạo', s.creatorName), icon('🚩', 'Trưởng nhóm', s.leaderName ?? s.creatorName), icon('#', 'Kênh đăng', channelName(s.channelId)),
      icon('🔁', 'Chu kỳ', `${s.active ? 'Đang chạy' : 'Tạm dừng'} · ${repeatText(s.everyDays)}`), icon('@', 'Gọi khi đăng', s.pingRole ? mentions([s.pingRole], '') : 'Không gọi ai'),
      icon('📨', 'Đăng buổi tới lúc', `${longDay(s.postAt)} · ${s.postTime}`), icon('🔔', 'Nhắc người báo danh', remindText(s.reminders)),
      icon('🛡️', 'Ai được báo danh', mentions(s.allowedRoles, 'Tất cả')), s.deniedRoles.length ? icon('🚫', 'Không được báo danh', mentions(s.deniedRoles, '')) : null),
    h('div.when', {}, h('p.small.muted', {}, 'Buổi tiếp theo'), h('div.big', {}, longDay(s.start)), h('div.big', {}, s.time), h('span.muted', {}, `kéo dài ${minutes(s.duration)}`)),
    S.admin ? h('div.actions', {}, h('a.btn.primary', { href: `#/series/${id}/edit` }, 'Tuỳ chỉnh'),
      h('button.btn', { onclick: () => run(() => api('POST', `/series/${id}/active`, { active: !s.active }), s.active ? 'Đã tạm dừng.' : 'Đã chạy lại.') }, s.active ? 'Tạm dừng' : 'Chạy lại'),
      h('button.btn', {
        onclick: async () => {
          if (await ask({ title: 'Đăng buổi tới ngay?', text: `Bot sẽ đăng sự kiện ngày ${longDay(s.start)} lên ${channelName(s.channelId)}, rồi dời lịch sang buổi kế.`, ok: 'Đăng ngay' })) run(() => api('POST', `/series/${id}/post`, {}), 'Đã đăng.');
        },
      }, 'Đăng ngay'),
      s.latest && h('a.btn', { href: `#/e/${s.latest.id}` }, 'Buổi gần nhất'),
      h('button.btn.danger', {
        onclick: async () => {
          if (!(await ask({ title: 'Xoá lịch lặp?', text: 'Sẽ không tự đăng thêm buổi nào. Các sự kiện đã đăng vẫn giữ nguyên.', ok: 'Xoá lịch lặp', danger: true }))) return;
          try { await api('DELETE', `/series/${id}`); toast('Đã xoá lịch lặp.'); go('#/series'); } catch (e) { toast(e.message); }
        },
      }, 'Xoá')) : null,
    s.description && h('p.desc.full', {}, rich(s.description)));
  panel.style.borderLeftColor = s.color;
  return [h('p', {}, h('a', { href: '#/series' }, '← Lịch lặp')), h('h1.center.title', {}, rich(s.title)), panel,
    h('div.roster', {}, s.roles.map((r) => h('section.col', {}, h('h3', {}, h('span.em', {}, rich(r.emoji)), ` ${r.name}`, h('span.muted', {}, r.limit ? ` ${r.limit} chỗ` : '')))))];
}

/* ---------- Vai trò & cài đặt ---------- */

export function templatesPage() {
  const { S } = app;
  let editing = null;
  const name = h('input', { maxLength: 50, required: true, placeholder: 'Ví dụ: Bang chiến tối Chủ nhật' });
  const roles = roleEditor([{}, {}]);
  const legend = h('legend', {}, 'Tạo danh sách mới');
  const submit = h('button.btn.primary', { type: 'submit' }, 'Lưu danh sách');
  const error = h('p.error', { role: 'alert' });
  const startEdit = (t, copy) => {
    editing = copy ? null : t.id;
    name.value = copy ? `${t.name} (bản sửa)` : t.name;
    roles.set(t.roles.map((r) => ({ ...r, id: undefined })));
    legend.textContent = copy ? `Sửa bản sao của “${t.name}”` : `Sửa “${t.name}”`;
    submit.textContent = copy ? 'Lưu thành danh sách mới' : 'Lưu thay đổi';
    cancel.hidden = false;
    form.scrollIntoView({ behavior: 'smooth' });
    name.focus({ preventScroll: true });
  };
  const cancel = h('button.btn', { type: 'button', hidden: true, onclick: () => app.render() }, 'Huỷ sửa');
  const form = S.admin && submitForm(h('form.form', {}, h('fieldset', {}, legend, field('Tên danh sách', name), group('Vai trò', 'Bấm ô biểu tượng để chọn emoji hoặc tải ảnh lên.', roles.el),
    h('div.row', {}, submit, cancel, error))), error, async () => {
    await api(editing ? 'PUT' : 'POST', editing ? `/templates/${editing}` : '/templates', { name: name.value, roles: roles.read() });
    toast(editing ? 'Đã lưu thay đổi. Các sự kiện đã đăng không bị ảnh hưởng.' : 'Đã lưu danh sách vai trò.');
    app.render();
  });
  const remove = async (t) => {
    const text = `Các sự kiện đã đăng không bị ảnh hưởng.${t.custom ? '' : ' Đây là danh sách có sẵn nên vẫn khôi phục được bằng nút ở đầu trang.'}`;
    if (await ask({ title: `Xoá “${t.name}”?`, text, ok: 'Xoá danh sách', danger: true })) {
      run(() => api('DELETE', `/templates/${t.id}`), 'Đã xoá danh sách.');
    }
  };
  const card = (t) => h('section.col', {},
    h('h3', {}, rich(t.emoji), ` ${t.name}`, t.id === S.settings.defaultTemplate && h('span.tag', {}, 'Mặc định'), !t.custom && h('span.tag.off', {}, 'Có sẵn')),
    h('ul', {}, t.roles.map((r) => h('li', {}, h('span.em', {}, rich(r.emoji)), h('div.who', {}, h('b', {}, r.name), r.classes.length ? h('div.small.muted', {}, r.classes.join(', ')) : null), h('span.muted.small', {}, r.limit ? `${r.limit} chỗ` : '')))),
    S.admin && h('div.row.cardtools', {},
      h('button.btn.tiny', { onclick: () => startEdit(t, !t.custom) }, t.custom ? 'Sửa' : 'Sửa (tạo bản sao)'),
      h('button.btn.tiny.danger', { onclick: () => remove(t) }, 'Xoá')));
  return [
    h('div.head', {}, h('div', {}, h('h1', {}, 'Danh sách vai trò'), h('p.muted', {}, 'Tạo một lần, dùng lại cho mọi sự kiện. Chọn danh sách mặc định trong Cài đặt.')),
      S.admin && S.hiddenTemplates ? h('button.btn', { onclick: () => run(() => api('POST', '/templates/restore', {}), 'Đã khôi phục các danh sách có sẵn.') }, `Khôi phục ${S.hiddenTemplates} danh sách có sẵn đã xoá`) : null),
    S.templates.length ? h('div.roster', {}, S.templates.map(card)) : h('div.panel.empty', {}, h('p', {}, 'Chưa có danh sách nào.')),
    form];
}

export function settingsPage() {
  const { S } = app;
  const s = S.settings;
  const managers = roleChecks(s.managerRoles);
  const allowed = roleChecks(s.allowedRoles);
  const everyone = h('input', { type: 'checkbox', checked: s.everyoneCreates });
  const dm = h('input', { type: 'checkbox', checked: s.dm });
  const channel = h('select', {}, option('', 'Kênh đang gõ lệnh', s.channelId), S.channels.map((c) => option(c.id, `#${c.name}`, s.channelId)));
  const tz = h('select', {}, S.zones.map(([z, label]) => option(z, label, s.tz)));
  const tpl = h('select', {}, option('', 'Không dùng mặc định', s.defaultTemplate), S.templates.map((t) => option(t.id, t.name, s.defaultTemplate)));
  const reminders = reminderChecks(s.reminders);
  const nickname = h('input', { value: s.nickname, maxLength: 32, placeholder: 'Để trống là dùng tên gốc' });
  const error = h('p.error', { role: 'alert' });
  const form = h('form.form', {},
    h('fieldset', {}, h('legend', {}, `Bot ở ${S.guild.name}`), field('Biệt danh của bot', nickname, 'Tên bot hiện ở riêng server này.')),
    h('fieldset', {}, h('legend', {}, 'Mặc định cho sự kiện mới'), field('Danh sách vai trò', tpl), h('div.two', {}, field('Kênh đăng', channel), field('Múi giờ', tz)),
      group('Nhắc người đã báo danh', null, reminders.el), group('Ai được báo danh', 'Không chọn là tất cả.', allowed.el), h('div', {}, h('label.check', {}, dm, 'Nhắn riêng khi được lên từ hàng chờ'))),
    h('fieldset', {}, h('legend', {}, 'Ai được tạo sự kiện trong Discord'), group('Vai trò quản lý', 'Người có quyền Quản lý sự kiện hoặc máy chủ luôn được phép. Trang web này chỉ Quản trị viên mới thay đổi được.', managers.el), h('div', {}, h('label.check', {}, everyone, 'Cho mọi thành viên tự tạo sự kiện'))),
    h('div.sticky', {}, h('button.btn.primary', { type: 'submit' }, 'Lưu cài đặt'), error));
  submitForm(form, error, async () => {
    await api('PUT', '/settings', {
      managerRoles: managers.read(), allowedRoles: allowed.read(), everyoneCreates: everyone.checked, dm: dm.checked, channelId: channel.value || null, tz: tz.value,
      reminders: reminders.read(), nickname: nickname.value, defaultTemplate: tpl.value || null,
    });
    toast('Đã lưu cài đặt.');
    app.render();
  });
  return [h('div.head', {}, h('h1', {}, 'Cài đặt')), form];
}

/* ---------- Chọn server ---------- */

function serverIcon(s) {
  return s.icon ? h('img.sicon', { src: s.icon, alt: '', loading: 'lazy' }) : h('span.sicon', {}, [...s.name][0] ?? '?');
}

export function serversPage(d) {
  const card = (s) => h('a.server', { href: `#/g/${s.id}/` }, serverIcon(s), h('div.who', {}, h('h3', {}, s.name), h('div.small.muted', {}, [s.members && `${s.members} thành viên`, `${s.upcoming} sự kiện sắp tới`].filter(Boolean).join(' · '))),
    h(`span.tag${s.admin ? '' : '.off'}`, {}, s.admin ? 'Quản lý' : 'Chỉ xem'));
  return [
    h('div.head', {}, h('div', {}, h('h1', {}, 'Chọn server'), h('p.muted', {}, 'Mỗi server có sự kiện, lịch, vai trò và cài đặt bot riêng.'))),
    d.servers.length ? h('div.servers', {}, d.servers.map(card)) : h('div.panel.empty', {}, h('p', {}, 'Bot chưa ở server nào của bạn.')),
    !d.full && d.oauth ? h('p.more', {}, h('a.btn', { href: '/auth/login' }, 'Đăng nhập bằng Discord'), h('span.muted', {}, ' để thấy cả những server có thể thêm bot vào.')) : null,
    d.invitable.length ? h('h2.more', {}, 'Thêm bot vào server khác của bạn') : null,
    d.invitable.length ? h('div.servers', {}, d.invitable.map((s) => h('a.server.dim', { href: s.invite, target: '_blank', rel: 'noopener' }, serverIcon(s), h('div.who', {}, h('h3', {}, s.name), h('div.small.muted', {}, 'Chưa có bot')), h('span.btn.tiny', {}, '+ Thêm bot')))) : null,
  ];
}
