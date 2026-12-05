// Danh sách vai trò có sẵn. Mỗi dòng trong phần vai trò là một vai trò; không ghi số = không giới hạn.
import { matchEmojis } from './emoji.js';
import { parseRoles } from './roles.js';

const make = (id, emoji, name, hint, text) => ({ id, emoji, name, hint, roles: parseRoles(text).roles });

export const BUILTIN = [
  make('nth', '⚔️', 'Nghịch Thủy Hàn: 8 phái', 'Tố Vấn, Thiết Y, Huyết Hà, Cửu Linh, Thần Tương, Long Ngâm, Toái Mộng, Huyền Cơ',
    '🌸 Tố Vấn\n🛡️ Thiết Y\n🩸 Huyết Hà\n🐍 Cửu Linh\n🔷 Thần Tương\n🐉 Long Ngâm\n🌙 Toái Mộng\n⚙️ Huyền Cơ'),
  make('simple', '📋', 'Điểm danh đơn giản', 'Chỉ cần bấm Tham gia, không chia vai trò', '✅ Tham gia'),
  make('party5', '🗡️', 'Tổ đội 5 người', '1 đỡ đòn, 1 hồi máu, 3 sát thương', '🛡️ Đỡ đòn: 1\n💚 Hồi máu: 1\n⚔️ Sát thương: 3'),
  make('raid10', '🐉', 'Phó bản 10 người', '2 đỡ đòn, 2 hồi máu, 6 sát thương', '🛡️ Đỡ đòn: 2\n💚 Hồi máu: 2\n⚔️ Sát thương: 6'),
  make('raid20', '🏰', 'Phó bản 20 người', '2 đỡ đòn, 4 hồi máu, 14 sát thương', '🛡️ Đỡ đòn: 2\n💚 Hồi máu: 4\n⚔️ Cận chiến: 7\n🏹 Tầm xa: 7'),
  make('war', '🚩', 'Bang chiến 30 người', 'Tấn công, phòng thủ, đi rừng, hỗ trợ', '⚔️ Tấn công: 10\n🛡️ Phòng thủ: 10\n🌲 Đi rừng: 5\n💚 Hỗ trợ: 5'),
];

/** Mọi danh sách vai trò dùng được ở server (tối đa 24, chừa một chỗ cho "Tự tạo"). */
export const allTemplates = (db, guildId) => {
  const hidden = new Set(db.settings(guildId).hiddenTemplates);
  return [...BUILTIN.filter((t) => !hidden.has(t.id)), ...db.templates(guildId)].slice(0, 24);
};

/** Xoá danh sách. Danh sách có sẵn không nằm trong cơ sở dữ liệu nên được đánh dấu bỏ đi (khôi phục được). */
export function deleteTemplate(db, guildId, id) {
  const s = db.settings(guildId);
  if (BUILTIN.some((t) => t.id === id)) db.saveSettings(guildId, { hiddenTemplates: [...new Set([...s.hiddenTemplates, id])] });
  else db.removeTemplate(guildId, id);
  if (s.defaultTemplate === id) db.saveSettings(guildId, { defaultTemplate: null });
}
export const restoreTemplates = (db, guildId) => db.saveSettings(guildId, { hiddenTemplates: [] });

/** Vai trò của danh sách; danh sách có sẵn sẽ tự nhận emoji riêng trùng tên của server. */
export const templateRoles = (t, guild) => (t.custom ? t.roles : matchEmojis(t.roles, guild));
