import { existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Client, Events, GatewayIntentBits, Partials } from 'discord.js';
import { openDb } from './db.js';
import { COMMANDS, handleInteraction } from './handlers/index.js';
import { createScheduler } from './scheduler.js';
import { createService } from './service.js';
import { inviteUrl } from './web/oauth.js';
import { startWeb } from './web/server.js';

const root = fileURLToPath(new URL('..', import.meta.url));
if (existsSync(`${root}.env`)) process.loadEnvFile(`${root}.env`);
const token = process.env.DISCORD_TOKEN?.trim();
if (!token) {
  console.error('❌ Chưa có token. Mở file .env, dán token vào sau DISCORD_TOKEN= rồi chạy lại. Xem README.md để biết cách lấy token.');
  process.exit(1);
}

mkdirSync(`${root}data`, { recursive: true });
const db = openDb(`${root}data/bot.db`);
// Sự kiện đang đăng dở khi bot tắt đột ngột: cho bộ lịch đăng lại.
for (const e of db.openEvents()) if (e.messageId === 'posting') db.updateEvent(e.id, { messageId: null });

/** Thử kèm quyền xem danh sách thành viên; chưa bật ở Developer Portal thì chạy không có tính năng đó. */
let memberIntent = true;
const makeClient = () => new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.GuildExpressions, ...(memberIntent ? [GatewayIntentBits.GuildMembers] : [])],
  partials: [Partials.Message, Partials.Channel],
  allowedMentions: { parse: [] },
});
const log = console;
let client;

function wire() {
  client = makeClient();
  const ctx = { db, client, log, web: null };
  const service = createService({ db, client, log, hasMemberIntent: () => memberIntent, webUrl: () => (ctx.web?.url.startsWith('https:') ? ctx.web.url : null) });
  ctx.service = service;
  const scheduler = createScheduler({ db, service, log });

  client.once(Events.ClientReady, async () => {
    await client.application.commands.set(COMMANDS);
    const invite = inviteUrl(client.user.id);
    console.log(`✅ ${client.user.tag} đã sẵn sàng trong ${client.guilds.cache.size} server.\n🔗 Mời bot vào server: ${invite}`);
    if (process.env.DASHBOARD !== 'off') {
      ctx.web = await startWeb(ctx, { port: Number(process.env.PORT || 3000), host: process.env.HOST || '127.0.0.1', url: process.env.DASHBOARD_URL, clientSecret: process.env.DISCORD_CLIENT_SECRET })
        .catch((e) => (log.error(`⚠️ Không mở được trang web (${e.message}). Bot vẫn chạy bình thường.`), null));
      if (ctx.web) console.log(`🌐 Trang quản lý: ${ctx.web.url}`);
      if (ctx.web && process.env.DISCORD_CLIENT_SECRET?.trim()) console.log(`   Đăng nhập Discord: nhớ thêm địa chỉ này ở Developer Portal → OAuth2 → Redirects: ${ctx.web.url}/auth/callback`);
      else if (ctx.web) console.log('   Chưa có DISCORD_CLIENT_SECRET trong .env nên chỉ vào được bằng lệnh /web.');
    }
    if (!memberIntent) console.log('ℹ️ Muốn dùng /chua-bao-danh: vào Developer Portal → Bot → bật "Server Members Intent" rồi chạy lại.');
    scheduler.tick();
    scheduler.start();
  });
  client.on(Events.InteractionCreate, (i) => handleInteraction(ctx, i));
  client.on(Events.MessageDelete, (m) => {
    const e = db.eventByMessage(m.id);
    if (e) service.cancelEvent(e);
  });
  client.on(Events.Error, (e) => console.error('Lỗi kết nối:', e.message));
}
process.on('unhandledRejection', (e) => console.error('Lỗi chưa xử lý:', e));
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, async () => {
    await client.destroy();
    db.close();
    process.exit(0);
  });
}

try {
  wire();
  try {
    await client.login(token);
  } catch (e) {
    if (!/disallowed intents/i.test(e.message)) throw e;
    await client.destroy();
    memberIntent = false;
    wire();
    await client.login(token);
  }
} catch (e) {
  console.error(e.code === 'TokenInvalid' ? '❌ Token không đúng. Lấy token mới ở trang Discord Developer Portal rồi dán lại vào file .env.' : `❌ Không đăng nhập được: ${e.message}`);
  process.exit(1);
}
