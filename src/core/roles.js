// Đọc/ghi danh sách vai trò mà người dùng nhập, mỗi dòng một vai trò:
//   🛡️ Đỡ đòn: 2 | Kiếm, Thương
import { randomBytes } from 'node:crypto';

export const MAX_ROLES = 16;
const MAX_CLASSES = 24;
const CUSTOM_EMOJI = /^<a?:\w{2,32}:(\d{17,20})>/;
const UNICODE_EMOJI = /^(?:\p{RGI_Emoji}|\p{Extended_Pictographic}️?)/v;

const key = (s) => s.normalize('NFC').toLocaleLowerCase('vi').trim();
export const newId = () => randomBytes(4).toString('hex');

export function takeEmoji(text, knowsEmoji = () => true) {
  const custom = text.match(CUSTOM_EMOJI);
  if (custom) {
    return { emoji: knowsEmoji(custom[1]) ? custom[0] : null, rest: text.slice(custom[0].length).trim(), unknown: !knowsEmoji(custom[1]) };
  }
  const uni = text.match(UNICODE_EMOJI);
  if (uni) return { emoji: uni[0], rest: text.slice(uni[0].length).trim() };
  return { emoji: null, rest: text };
}

/** @returns {{roles: object[], errors: string[]}} */
export function parseRoles(text, knowsEmoji) {
  const roles = [];
  const errors = [];
  const seen = new Set();
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  lines.forEach((line, i) => {
    const fail = (msg) => errors.push(`Dòng ${i + 1}: ${msg}`);
    const { emoji, rest, unknown } = takeEmoji(line, knowsEmoji);
    if (unknown) return fail('bot không dùng được emoji này (emoji phải thuộc server có bot).');
    const bar = rest.indexOf('|');
    const head = (bar < 0 ? rest : rest.slice(0, bar)).trim();
    const classes = bar < 0 ? [] : [...new Map(rest.slice(bar + 1).split(',').map((c) => c.trim()).filter(Boolean).map((c) => [key(c), c])).values()];

    let name = head;
    let limit = 0;
    const colon = head.search(/[:：]/);
    if (colon >= 0) {
      name = head.slice(0, colon).trim();
      const raw = head.slice(colon + 1).trim();
      if (raw && !/^\d{1,3}$/.test(raw)) return fail(`số lượng "${raw.slice(0, 20)}" phải là số, ví dụ \`Đỡ đòn: 2\`. Bỏ trống nếu không giới hạn.`);
      limit = Number(raw || 0);
    } else {
      const x = head.match(/^(.+?)\s+x\s?(\d{1,3})$/i);
      if (x) [name, limit] = [x[1].trim(), Number(x[2])];
    }
    if (!name) return fail('thiếu tên vai trò.');
    if (name.length > 30) return fail('tên vai trò dài quá 30 ký tự.');
    if (seen.has(key(name))) return fail(`vai trò "${name}" bị trùng.`);
    if (classes.length > MAX_CLASSES) return fail(`tối đa ${MAX_CLASSES} lựa chọn phái.`);
    if (classes.some((c) => c.length > 30)) return fail('tên phái dài quá 30 ký tự.');
    seen.add(key(name));
    roles.push({ id: newId(), emoji, name, limit, classes });
  });
  if (!lines.length) errors.push('Cần ít nhất một vai trò.');
  if (roles.length > MAX_ROLES) errors.push(`Tối đa ${MAX_ROLES} vai trò.`);
  return { roles, errors };
}

export const formatRoles = (roles) =>
  roles.map((r) => `${r.emoji ? r.emoji + ' ' : ''}${r.name}${r.limit ? `: ${r.limit}` : ''}${r.classes.length ? ` | ${r.classes.join(', ')}` : ''}`).join('\n');

/** Giữ lại id cũ để người đã báo danh không mất chỗ khi sửa hoặc đổi tên vai trò. */
export function keepRoleIds(oldRoles, newRoles) {
  const used = new Set();
  const out = newRoles.map((r) => {
    const old = oldRoles.find((o) => key(o.name) === key(r.name));
    if (!old) return { ...r, id: null };
    used.add(old.id);
    return { ...r, id: old.id };
  });
  return out.map((r, i) => {
    if (r.id) return r;
    const same = oldRoles.length === newRoles.length ? oldRoles[i] : null;
    if (same && !used.has(same.id)) {
      used.add(same.id);
      return { ...r, id: same.id };
    }
    return { ...r, id: newId() };
  });
}
