# Bot báo danh sự kiện

Bot Discord tiếng Việt để tạo sự kiện và báo danh, cùng kiểu với Raid-Helper nhưng ít bước hơn.

## Cài đặt (làm một lần)

1. Vào <https://discord.com/developers/applications>, bấm **New Application**, đặt tên.
2. Vào mục **Bot**, bấm **Reset Token**, sao chép token. Kéo xuống bật **Server Members Intent** (để xem ai chưa báo danh), bấm **Save**.
3. Mở file `.env` trong thư mục này, dán token vào sau `DISCORD_TOKEN=` rồi lưu. Không gửi token cho ai.
4. Nhấp đúp `chay-bot.bat` (cần Node.js 24 trở lên). Cửa sổ đen hiện **link mời**: mở link, chọn server của bạn.
5. Trong Discord gõ `/cai-dat` để chọn ai được tạo sự kiện và kênh đăng mặc định.

Bot chỉ hoạt động khi cửa sổ đó đang mở. Muốn chạy 24/7, hãy đặt lên VPS và chạy `npm start`.

## Chạy bằng Docker

Điền `.env` như trên (chưa có thì chép từ `.env.example`), rồi:

| Việc | Lệnh |
|---|---|
| Chạy / cập nhật sau khi sửa code hoặc `.env` | `docker compose up -d --build` |
| Xem nhật ký (có link mời bot) | `docker compose logs -f bot` |
| Dừng | `docker compose down` |

Bot tự chạy lại khi lỗi hoặc khi Docker khởi động lại. Dữ liệu nằm trong volume `baodanh_data`, **không mất** khi `down` hay build lại. Đừng dùng `docker compose down -v`: lệnh đó xoá hết dữ liệu.

Không chạy `chay-bot.bat` và Docker cùng lúc với một token, nếu không bot sẽ trả lời hai lần. Hai cách chạy dùng dữ liệu riêng.

Sao lưu: `docker compose stop bot`, `docker compose cp bot:/app/data ./sao-luu`, `docker compose start bot`.

### VPS có tên miền (HTTPS tự động)

1. Trỏ tên miền về IP của VPS, mở cổng 80 và 443.
2. Thêm vào `.env`: `DOMAIN=baodanh.tenmien.com` và `DASHBOARD_URL=https://baodanh.tenmien.com`.
3. Ở Developer Portal → OAuth2 → Redirects, thêm `https://baodanh.tenmien.com/auth/callback`.
4. Chạy `docker compose --profile https up -d --build`.

## Lệnh

| Lệnh | Dùng để |
|---|---|
| `/menu` | Mở menu nút bấm, chỉ cần nhớ lệnh này |
| `/tao-su-kien` | Tạo sự kiện. Có thể điền nhanh tên, thời gian, loại, lặp lại |
| `/chua-bao-danh` | Xem thành viên của một vai trò chưa báo danh, có nút nhắc họ |
| `/lich-su-kien` | Xem sự kiện sắp tới và bạn đã báo danh chưa |
| `/web` | Lấy đường dẫn riêng vào trang web quản lý |
| `/huong-dan` | Hướng dẫn nhanh |
| `/cai-dat` | Cài đặt (cần quyền Quản lý máy chủ) |

## Trang web quản lý

### Đăng nhập bằng Discord

1. Developer Portal → **OAuth2** → **Reset Secret**, dán vào `.env` sau `DISCORD_CLIENT_SECRET=`. Không gửi cho ai.
2. Cũng ở trang OAuth2, mục **Redirects**, thêm đúng `http://localhost:3000/auth/callback` rồi **Save**. Nếu dùng tên miền: `https://ten-mien-cua-ban/auth/callback`.
3. Chạy lại bot, mở <http://localhost:3000> và bấm **Đăng nhập bằng Discord**.

Sau đó chọn server để quản lý. Server chưa có bot mà bạn được quyền thêm sẽ có nút **Thêm bot**. Mỗi server có sự kiện, lịch, vai trò, cài đặt và biệt danh bot riêng. Bot không lưu token Discord của người đăng nhập.

Không cấu hình bước trên thì vẫn vào được bằng `/web` (đường dẫn dùng một lần, hết hạn sau 10 phút).

### Quyền

Mọi thành viên xem được sự kiện ở kênh họ thấy; **chỉ người có quyền Quản trị viên (Administrator) mới thay đổi được**.

Các mục: Sự kiện, Lịch, Lịch lặp, Đã hoàn thành, Điểm danh, Vai trò (danh sách cố định), Cài đặt. Nút ◐ đổi nền đen hoặc trắng.

- Mặc định chỉ mở được trên **máy đang chạy bot** (`http://localhost:3000`).
- Muốn mở từ máy khác: đặt bot lên VPS, dùng Caddy hoặc Nginx có HTTPS trỏ về cổng 3000, rồi thêm vào `.env`: `DASHBOARD_URL=https://ten-mien-cua-ban`. Không nên mở thẳng cổng 3000 ra internet.
- Tắt trang web: thêm `DASHBOARD=off` vào `.env`. Các tuỳ chọn khác xem `.env.example`.
- Xem thử giao diện với dữ liệu giả, không cần token: `npm run demo` rồi mở <http://localhost:3001>.

## Lặp lại và nhắc giờ

- Lặp theo số ngày tuỳ chọn. Mục **Lịch lặp** trên web cho chỉnh giờ đăng, kênh, vai trò, tạm dừng hoặc đăng ngay.
- Sửa hoặc xoá một buổi chỉ ảnh hưởng buổi đó. Muốn đổi các buổi sau, sửa Lịch lặp.
- Mặc định bot nhắc tên người trong danh sách chính thức (kể cả người báo trễ) tại kênh đăng, trước **30** và **15** phút. Đổi được cho từng sự kiện hoặc cho cả server.

## Ghi chú

- Dữ liệu nằm trong `data/`. Sao lưu thư mục này (khi bot đã tắt) là đủ.
- Mẫu có sẵn nằm ở `src/core/templates.js`. Mẫu riêng của server tạo bằng nút **Lưu danh sách vai trò** hoặc trên web.
- Emoji của server: gõ `:ten_emoji:`, hoặc bấm nút emoji trên web. Danh sách Nghịch Thủy Hàn tự nhận emoji trùng tên phái (`tovan`, `thiety`, `huyetha`, `cuulinh`, `thantuong`, `longngam`, `toaimong`, `huyenco`).
- Tạo ở mục Sự kiện của Discord: bot cần quyền *Create Events* và *Manage Events*. Nếu bot được mời trước đó, mở lại link mời mới.
- Để gọi `@everyone` hoặc vai trò khi đăng, người tạo và bot cần quyền *Mention Everyone*.
- Xoá tin nhắn sự kiện trong Discord nghĩa là huỷ buổi đó. Lịch lặp vẫn chạy.
- Chạy kiểm thử: `npm test`.
