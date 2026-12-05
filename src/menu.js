// Menu khi nhấp đúp chay-bot.bat: chạy bot trên máy này, chạy kèm tên miền (Docker + HTTPS), hoặc tắt bản Docker.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
process.chdir(root);
if (!existsSync('.env') && existsSync('.env.example')) copyFileSync('.env.example', '.env');

const run = (cmd, args, opts = {}) => spawnSync(cmd, args, { stdio: 'inherit', shell: false, ...opts });
const quiet = (cmd, args) => spawnSync(cmd, args, { encoding: 'utf8', shell: false });
const dockerOn = () => quiet('docker', ['info']).status === 0;
const dockerBotRunning = () => dockerOn() && quiet('docker', ['compose', 'ps', '--status', 'running', '-q', 'bot']).stdout?.trim();

/** Có bot Node khác (chạy kiểu 1) đang mở ở cửa sổ khác không. */
function otherNodeBot() {
  const ps = quiet('powershell', ['-NoProfile', '-Command',
    `Get-CimInstance Win32_Process -Filter "name='node.exe'" | Where-Object { $_.ProcessId -ne ${process.pid} -and $_.CommandLine -match 'src[\\\\/](index|menu)\\.js' } | Select-Object -ExpandProperty ProcessId`]);
  return Boolean(ps.stdout?.trim());
}

console.log(`
  BOT BÁO DANH TÀ ĐẠO
  1. Chạy bot trên máy này        (web: http://localhost:3000)
  2. Chạy bot với tên miền         (web: https://bdtd.xyz, cần Docker Desktop)
  3. Tắt bot đang chạy bằng Docker
`);
const rl = createInterface({ input: process.stdin, output: process.stdout });
let pick = '';
while (!['1', '2', '3'].includes(pick)) {
  pick = (await rl.question('Chọn 1, 2 hoặc 3 rồi bấm Enter: ').catch(() => '3')).trim();
  if (process.stdin.readableEnded && !['1', '2', '3'].includes(pick)) pick = '0';
  if (pick === '0') break;
}
rl.close();

if (pick === '1') {
  if (dockerBotRunning()) {
    console.log('⚠️ Bot đang chạy bằng Docker. Mở lại file này, chọn 3 để tắt trước.');
    process.exit(1);
  }
  if (otherNodeBot()) {
    console.log('⚠️ Bot đang chạy ở một cửa sổ khác. Đóng cửa sổ đó trước.');
    process.exit(1);
  }
  await import('./index.js');
} else if (pick === '2') {
  if (!dockerOn()) {
    console.log('❌ Docker Desktop chưa chạy. Mở Docker Desktop, đợi hiện "Engine running" rồi chạy lại.');
    process.exit(1);
  }
  if (otherNodeBot()) {
    console.log('⚠️ Bot đang chạy ở cửa sổ khác (cách 1). Đóng cửa sổ đó trước rồi chạy lại.');
    process.exit(1);
  }
  if (run('docker', ['compose', '--profile', 'https', 'up', '-d', '--build']).status !== 0) {
    console.log('❌ Không chạy được. Xem thông báo lỗi ở trên.');
    process.exit(1);
  }
  console.log('\n✅ Bot đang chạy nền bằng Docker. Trang web: https://bdtd.xyz');
  console.log('   Đóng cửa sổ này KHÔNG tắt bot. Muốn tắt: mở lại chay-bot.bat, chọn 3.\n');
  run('docker', ['compose', 'logs', '-f', '--tail', '40', 'bot']);
} else if (pick === '3') {
  if (!dockerOn()) console.log('Docker Desktop chưa chạy nên không có bot nào chạy bằng Docker.');
  else if (run('docker', ['compose', '--profile', 'https', 'down']).status === 0) console.log('✅ Đã tắt bot chạy bằng Docker. Dữ liệu vẫn còn.');
}
