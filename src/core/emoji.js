import { stripAccents } from './time.js';

const plain = (s) => stripAccents(s).replace(/[^a-z0-9]/g, '');

/** Đổi :ten_emoji: người dùng gõ thành emoji riêng của server. */
export function fixEmojis(text, guild) {
  return text.replace(/(?<!<a?):(\w{2,32}):(?!\d)/g, (raw, name) => {
    const e = guild.emojis.cache.find((x) => x.name === name);
    return e ? `<${e.animated ? 'a' : ''}:${e.name}:${e.id}>` : raw;
  });
}

/** Bỏ emoji riêng ở nơi Discord không hiển thị được (tên sự kiện Discord, chủ đề, lịch Google). */
export const noCustomEmoji = (text) => text.replace(/<a?:\w+:\d+>/g, '').replace(/\s+/g, ' ').trim();

/** Server có emoji trùng tên vai trò (ví dụ :tovan: cho "Tố Vấn") thì dùng luôn. */
export function matchEmojis(roles, guild) {
  return roles.map((r) => {
    const want = plain(r.name);
    const e = guild.emojis.cache.find((x) => plain(x.name) === want);
    return e ? { ...r, emoji: `<${e.animated ? 'a' : ''}:${e.name}:${e.id}>` } : r;
  });
}
