// Chạy khi nhấp đúp chay-bot.bat: kiểm tra không có bot nào khác đang chạy rồi mới khởi động bot.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
if (!existsSync('.env') && existsSync('.env.example')) copyFileSync('.env.example', '.env');

const quiet = (cmd, args) => spawnSync(cmd, args, { encoding: 'utf8', shell: false });

// Bot đang chạy bằng Docker trên máy này (ví dụ chạy tay docker compose) thì không chạy thêm.
if (quiet('docker', ['info']).status === 0 && quiet('docker', ['compose', 'ps', '--status', 'running', '-q', 'bot']).stdout?.trim()) {
  console.log('⚠️ Bot đang chạy bằng Docker trên máy này. Tắt bằng lệnh "docker compose down" rồi chạy lại.');
  process.exit(1);
}

// Một cửa sổ chay-bot.bat khác đang mở thì không chạy thêm, tránh bot trả lời hai lần.
const other = quiet('powershell', ['-NoProfile', '-Command',
  `Get-CimInstance Win32_Process -Filter "name='node.exe'" | Where-Object { $_.ProcessId -ne ${process.pid} -and $_.CommandLine -match 'src[\\\\/](index|start)\\.js' } | Select-Object -ExpandProperty ProcessId`]);
if (other.stdout?.trim()) {
  console.log('⚠️ Bot đang chạy ở một cửa sổ khác. Đóng cửa sổ đó trước rồi chạy lại.');
  process.exit(1);
}

await import('./index.js');
