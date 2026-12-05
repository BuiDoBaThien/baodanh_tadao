import { formPage } from './form.js';
import { attendancePage, calendarPage, detailPage, historyPage, listPage, seriesDetail, seriesPage, serversPage, settingsPage, templatesPage } from './pages.js';
import { $, api, app, h } from './util.js';

const main = $('#main');
const TABS = [['', 'Sự kiện'], ['calendar', 'Lịch'], ['series', 'Lịch lặp'], ['history', 'Đã hoàn thành'], ['attendance', 'Điểm danh'], ['templates', 'Vai trò'], ['settings', 'Cài đặt']];
const LOGIN_ERRORS = {
  off: 'Đăng nhập Discord chưa được bật cho bot này.', denied: 'Bạn đã huỷ đăng nhập.', expired: 'Lượt đăng nhập đã hết hạn, hãy thử lại.',
  failed: 'Không đăng nhập được với Discord, hãy thử lại. Nếu vẫn lỗi, chủ bot cần kiểm tra Client Secret và Redirect.',
};

/* Nền đen hoặc trắng, nhớ theo từng máy */
const store = {
  get: (box, k) => { try { return box().getItem(k); } catch { return null; } },
  set: (box, k, v) => { try { box().setItem(k, v); } catch { /* trình duyệt chặn lưu trữ */ } },
};
const local = () => localStorage;
const session = () => sessionStorage;
function setTheme(name) {
  document.documentElement.dataset.theme = name;
  store.set(local, 'theme', name);
}
document.documentElement.dataset.theme = store.get(local, 'theme') === 'light' ? 'light' : 'dark';

async function loggedOut(message) {
  app.S = null;
  $('#top').hidden = true;
  const { oauth } = await api('GET', '/auth').catch(() => ({ oauth: false }));
  main.replaceChildren(h('div.panel.empty.login', {}, h('img.banner', { src: '/logo.webp', alt: 'Tà Đạo' }), h('h1', {}, 'Báo danh Tà Đạo'), h('p', { role: 'status' }, message || 'Đăng nhập để xem và quản lý bot ở các server của bạn.'),
    oauth ? h('a.btn.discord', {
      href: '/auth/login',
      // Nhớ trang đang muốn mở để quay lại sau khi đăng nhập.
      onclick: () => { if (location.hash.startsWith('#/')) store.set(session, 'back', location.hash); },
    }, 'Đăng nhập bằng Discord') : null,
    h('p.muted', {}, oauth ? 'Hoặc gõ ' : 'Trong Discord, gõ ', h('b', {}, '/web'), oauth ? ' trong Discord để lấy đường dẫn riêng.' : ' rồi mở đường dẫn bot gửi.')));
}

const tools = () => [
  h('button.btn.tiny', { 'aria-label': 'Đổi nền đen hoặc trắng', title: 'Đổi nền đen / trắng', onclick: () => setTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light') }, '◐'),
  h('button.btn.tiny', { onclick: async () => { await api('POST', '/logout', {}).catch(() => {}); turn++; loggedOut('Bạn đã đăng xuất.'); } }, 'Đăng xuất'),
];

function header(path) {
  const { S } = app;
  const [section, id] = path;
  const done = section === 'e' && !S.upcoming.some((e) => String(e.id) === id);
  const current = done ? 'history' : ['e', 'new', 'copy'].includes(section) ? '' : section;
  $('#top').replaceChildren(h('div.in', {},
    h('a.brand', { href: '#/servers', title: 'Báo danh Tà Đạo · các server' }, h('img', { src: '/icon.png', alt: 'Tà Đạo' })),
    h('a.guild', { href: '#/servers', title: 'Đổi server' }, S.guild.icon && h('img.avatar', { src: S.guild.icon, alt: '' }), S.guild.name, h('span.muted', {}, '▾')),
    h('nav', { 'aria-label': 'Chính' }, TABS.filter(([k]) => k !== 'settings' || S.admin).map(([k, label]) => h('a', { href: `#/${k}`, 'aria-current': k === current ? 'page' : null }, label))),
    h('div.row.me', {}, h('span.small.muted', { title: S.admin ? 'Quản trị viên' : 'Chỉ xem' }, `${S.user.name}${S.admin ? '' : ' (chỉ xem)'}`), tools())));
  $('#top').hidden = false;
}

function serversHeader(user) {
  $('#top').replaceChildren(h('div.in', {}, h('span.guild', {}, h('img.brandimg', { src: '/icon.png', alt: '' }), 'Báo danh Tà Đạo'), h('nav', { 'aria-label': 'Chính' }, h('a', { href: '#/servers', 'aria-current': 'page' }, 'Các server')),
    h('div.row.me', {}, user.avatar && h('img.avatar', { src: user.avatar, alt: '' }), h('span.small.muted', {}, user.name), tools())));
  $('#top').hidden = false;
}

function route([a = '', b, c]) {
  if (a === 'new') return formPage('new');
  if (a === 'copy') return formPage('copy', b);
  if (a === 'e') return c === 'edit' ? formPage('edit', b) : detailPage(b);
  if (a === 'calendar') return calendarPage(b);
  if (a === 'series') return b === 'new' ? formPage('series-new') : c === 'edit' ? formPage('series-edit', b) : b ? seriesDetail(b) : seriesPage();
  if (a === 'history') return historyPage();
  if (a === 'attendance') return attendancePage();
  if (a === 'templates') return templatesPage();
  if (a === 'settings' && app.S.admin) return settingsPage();
  return listPage();
}

const busy = () => Boolean(document.querySelector('dialog[open]')) || main.contains(document.activeElement);
/** #/g/<server>/<trang> → { guild, path } */
function where() {
  const parts = location.hash.replace(/^#?\/?/, '').split('/');
  return parts[0] === 'g' && parts[1] ? { guild: parts[1], path: parts.slice(2) } : { guild: null, path: parts };
}

let turn = 0;
async function render({ quiet = false } = {}) {
  const mine = ++turn;
  const { guild, path } = where();
  if (app.guild !== guild) app.S = null;
  app.guild = guild;
  try {
    if (!guild) {
      const d = await api('GET', '/servers');
      if (mine !== turn) return;
      // Chỉ có một server và không chủ động mở trang chọn: vào thẳng.
      if (path[0] !== 'servers' && d.servers.length === 1) { location.replace(`#/g/${d.servers[0].id}/`); return; }
      serversHeader(d.user);
      main.classList.remove('wide');
      main.replaceChildren(...serversPage(d).filter(Boolean));
      return;
    }
    const S = await api('GET', '/state');
    if (mine !== turn) return;
    app.S = S;
    const page = await route(path);
    if (mine !== turn || (quiet && busy())) return;
    header(path);
    main.classList.toggle('wide', ['attendance', 'calendar'].includes(path[0]));
    main.replaceChildren(...page.filter(Boolean));
  } catch (e) {
    if (mine !== turn) return;
    if (e.status === 401) loggedOut(e.message);
    else if (!quiet) {
      if (!app.S) $('#top').hidden = true;
      main.replaceChildren(h('div.panel.empty', {}, h('p', {}, e.message), h('div.row', {}, app.S && h('a.btn', { href: '#/' }, 'Về danh sách sự kiện'), h('a.btn', { href: '#/servers' }, 'Chọn server'))));
    }
  }
}
app.render = () => render();

async function start() {
  const error = /^#login=(\w+)$/.exec(location.hash)?.[1];
  const login = /^#t=([\w-]+)$/.exec(location.hash)?.[1];
  if (error || login) history.replaceState(null, '', '/');
  if (error) return loggedOut(LOGIN_ERRORS[error]);
  if (login) {
    try {
      const { guildId } = await api('POST', '/login', { token: login });
      history.replaceState(null, '', `/#/g/${guildId}/`);
    } catch (e) {
      return loggedOut(e.message);
    }
  }
  const back = store.get(session, 'back');
  if (back?.startsWith('#/') && !location.hash) {
    store.set(session, 'back', '');
    history.replaceState(null, '', `/${back}`);
  }
  return render();
}

window.addEventListener('hashchange', async () => {
  if (/^#(t|login)=/.test(location.hash)) return start();
  await render();
  window.scrollTo(0, 0);
  return undefined;
});
// Tự cập nhật trang xem khi không ai đang thao tác.
setInterval(() => {
  const watching = /^#\/g\/\w+(\/?|\/e\/\d+|\/calendar.*)$/.test(location.hash);
  if (app.S && watching && !document.hidden && !busy()) render({ quiet: true });
}, 15_000);
start();
