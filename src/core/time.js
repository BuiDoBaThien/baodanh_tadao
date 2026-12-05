import { DateTime } from 'luxon';

const WEEKDAYS = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'];

export const stripAccents = (s) => s.toLowerCase().replace(/đ/g, 'd').normalize('NFD').replace(/\p{M}/gu, '');
export const nowIn = (tz, now = Date.now()) => DateTime.fromMillis(now, { zone: tz });

export function dayLabel(date, tz, now = Date.now()) {
  const d = DateTime.fromISO(date, { zone: tz });
  const diff = Math.round(d.startOf('day').diff(nowIn(tz, now).startOf('day'), 'days').days);
  const base = `${WEEKDAYS[d.weekday - 1]}, ${d.toFormat(diff > 300 || diff < 0 ? 'dd/MM/yyyy' : 'dd/MM')}`;
  return diff === 0 ? `Hôm nay (${base})` : diff === 1 ? `Ngày mai (${base})` : base;
}

export function dayOptions(selected, tz, now = Date.now()) {
  const today = nowIn(tz, now).startOf('day');
  const days = Array.from({ length: 24 }, (_, i) => today.plus({ days: i }).toISODate());
  if (selected && !days.includes(selected)) days.unshift(selected);
  return days.map((d) => ({ label: dayLabel(d, tz, now), value: d, default: d === selected }));
}

function partOfDay(t) {
  const h = Number(t.slice(0, 2));
  if (h < 5) return 'đêm';
  if (h < 11) return 'sáng';
  if (h < 13) return 'trưa';
  return h < 18 ? 'chiều' : 'tối';
}

/** Bước 1 chọn giờ: 00 → 23. */
export function hourOptions(selected) {
  const hh = selected?.slice(0, 2);
  return Array.from({ length: 24 }, (_, n) => {
    const h = String(n).padStart(2, '0');
    return { label: `${h} giờ (${partOfDay(`${h}:00`)})`, value: `h:${h}`, default: h === hh };
  });
}

/** Bước 2 chọn phút của giờ vừa chọn, cách nhau 5 phút. */
export function minuteOptions(hour, selected) {
  const list = Array.from({ length: 12 }, (_, n) => `${hour}:${String(n * 5).padStart(2, '0')}`);
  if (selected?.startsWith(`${hour}:`) && !list.includes(selected)) list.push(selected);
  return [
    { label: 'Chọn giờ khác', value: 'back', emoji: '↩️' },
    ...list.sort().map((t) => ({ label: t, value: t, default: t === selected })),
  ];
}

const UNITS = { ngay: 1440, d: 1440, tuan: 10080, w: 10080, gio: 60, g: 60, h: 60, tieng: 60, phut: 1, p: 1, m: 1 };
/** Đọc "2 ngày", "1 ngày 6 tiếng", "3h", "1h30", "90 phút" thành số phút. Thiếu đơn vị thì trả về null. */
export function parseDuration(input) {
  let s = stripAccents(String(input)).replace(/,/g, '.').trim();
  if (!s) return null;
  s = s.replace(/(\d+)\s*(?:h|g|gio|tieng)\s*(\d{1,2})\s*$/, '$1h $2p');
  let total = 0;
  let found = false;
  const rest = s.replace(/(\d+(?:\.\d+)?)\s*(ngay|tuan|gio|tieng|phut|d|w|g|h|p|m)\b/g, (_, n, unit) => {
    total += Number(n) * UNITS[unit];
    found = true;
    return ' ';
  });
  if (!found || /\d/.test(rest)) return null;
  return Math.round(total);
}

/** Mốc thời gian theo giây Unix, hoặc null nếu chưa đủ ngày/giờ. */
export function toUnix(date, time, tz) {
  if (!date || !time) return null;
  const d = DateTime.fromISO(`${date}T${time}`, { zone: tz });
  return d.isValid ? Math.floor(d.toSeconds()) : null;
}

export function fromUnix(sec, tz) {
  const d = DateTime.fromSeconds(sec, { zone: tz });
  return { date: d.toISODate(), time: d.toFormat('HH:mm') };
}

/** Hiểu: "20h30", "8h tối mai", "thứ 7 20:00", "CN 9h sáng", "25/12 20:30", "25/12/2026 20h". */
export function parseWhen(input, tz, { now = Date.now(), date: currentDate = null } = {}) {
  let s = ` ${stripAccents(input).replace(/\s+/g, ' ').trim()} `;
  const today = nowIn(tz, now);
  const take = (re) => {
    const m = s.match(re);
    if (m) s = s.replace(m[0], ' ');
    return m;
  };
  let day = null;
  let weekday = false;
  let m;
  if ((m = take(/\b(\d{1,2})[/\-.](\d{1,2})(?:[/\-.](\d{4}|\d{2}))?\b/))) {
    const year = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : today.year;
    day = DateTime.fromObject({ year, month: Number(m[2]), day: Number(m[1]) }, { zone: tz });
    if (!day.isValid) return null;
    if (!m[3] && day < today.startOf('day')) day = day.plus({ years: 1 });
  } else if ((m = take(/\b(?:(?:thu ?|t)([2-7])|(cn|chu nhat))\b( tuan (?:sau|toi))?/))) {
    const want = m[2] ? 7 : Number(m[1]) - 1;
    if (m[3]) day = today.startOf('week').plus({ weeks: 1, days: want - 1 });
    else {
      day = today.startOf('day').plus({ days: (want - today.weekday + 7) % 7 });
      weekday = true;
    }
  } else if (take(/\b(?:ngay )?mai\b/)) day = today.startOf('day').plus({ days: 1 });
  else if (take(/\b(?:ngay )?(?:mot|kia)\b/)) day = today.startOf('day').plus({ days: 2 });
  else if (take(/\b(?:hom )?nay\b/)) day = today.startOf('day');

  const t = s.match(/(?<!\d)(\d{1,2}) ?(?::|h|g(?:io)?)(?: ?(\d{2}))?(?!\d)/);
  if (!t) return null;
  let hour = Number(t[1]);
  const minute = Number(t[2] ?? 0);
  if (/\b(toi|chieu|dem)\b/.test(s)) {
    if (hour === 12) return null; // "12h đêm" không rõ là ngày nào, yêu cầu nhập 00:00
    if (hour < 12 && !(/\bdem\b/.test(s) && hour < 6)) hour += 12;
  } else if (/\btrua\b/.test(s) && hour < 4) hour += 12;
  if (hour > 23 || minute > 59) return null;

  const time = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  if (!day && currentDate) return { date: currentDate, time };
  let at = (day ?? today.startOf('day')).set({ hour, minute });
  if (at <= today) {
    if (weekday) at = at.plus({ weeks: 1 });
    else if (!day) at = at.plus({ days: 1 });
  }
  return { date: at.toISODate(), time };
}

/** Buổi kế tiếp (cùng giờ địa phương) sau mốc now, cách nhau everyDays ngày. */
export function nextStart(start, everyDays, tz, now = Date.now()) {
  if (!everyDays) return null;
  let d = DateTime.fromSeconds(start, { zone: tz });
  do d = d.plus({ days: everyDays }); while (d.toMillis() <= now);
  return Math.floor(d.toSeconds());
}

export function minutesText(min) {
  if (min === 0) return 'đúng giờ bắt đầu';
  if (min % 1440 === 0) return `${min / 1440} ngày`;
  if (min >= 60) return min % 60 ? `${Math.floor(min / 60)} giờ ${min % 60} phút` : `${min / 60} giờ`;
  return `${min} phút`;
}
