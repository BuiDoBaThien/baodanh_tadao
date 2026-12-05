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
    console.log(`✅ ${client.user.tag} đã online, đang ở ${client.guilds.cache.size} server.\n🔗 Mời bot vào server: ${inviteUrl(client.user.id)}`);
    try {
      await client.application.commands.set(COMMANDS);
    } catch (e) {
      log.error(`⚠️ Không đăng ký được lệnh / (${e.message}). Bot vẫn online, thử chạy lại sau.`);
    }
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
  client.on(Events.Invalidated, () => {
    console.error('❌ Discord đã ngắt phiên của bot, thường do token vừa bị Reset. Dán token mới vào .env rồi chạy lại bot.');
    process.exit(1);
  });
  client.on(Events.ShardDisconnect, (e) => console.warn(`⚠️ Mất kết nối tới Discord (mã ${e.code}). Bot sẽ tự kết nối lại…`));
  client.on(Events.ShardResume, () => console.log('✅ Đã kết nối lại với Discord.'));
}
process.on('unhandledRejection', (e) => console.error('Lỗi chưa xử lý:', e));
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, async () => {
    await client.destroy();
    db.close();
    process.exit(0);
  });
}

console.log('⏳ Đang kết nối tới Discord…');
try {
  wire();
  try {
    await client.login(token);
  } catch (e) {
    if (e.code !== 'DisallowedIntents' && !/disallowed intents|privileged intent/i.test(e.message)) throw e;
    console.warn('ℹ️ Server Members Intent chưa bật, bot chạy tiếp nhưng không dùng được /chua-bao-danh.');
    await client.destroy();
    memberIntent = false;
    wire();
    await client.login(token);
  }
} catch (e) {
  const why = {
    TokenInvalid: 'Token không đúng. Lấy token mới ở Discord Developer Portal → Bot → Reset Token, dán lại vào .env.',
    DisallowedIntents: 'Discord từ chối quyền đọc danh sách thành viên. Vào Developer Portal → Bot → bật Server Members Intent → Save.',
  }[e.code];
  console.error(`❌ ${why ?? `Không đăng nhập được: ${e.message}`}`);
  process.exit(1);
}
