import { going, statusOf } from './status.js';

/** Ai vào chính thức, ai chờ: xét theo thứ tự đăng ký, nên có người rút là người chờ tự được lên. */
export function buildRoster(event, signups) {
  const sorted = [...signups].sort((a, b) => a.joined_at - b.joined_at);
  const roles = event.roles.map((role) => {
    const all = sorted.filter((s) => going(s) && s.role_id === role.id);
    return { role, main: role.limit ? all.slice(0, role.limit) : all, wait: role.limit ? all.slice(role.limit) : [] };
  });
  const others = sorted.filter((s) => !going(s));
  const keys = new Set([...event.statuses.map((s) => s.key).filter((k) => k !== 'late'), ...others.map((s) => s.status)]);
  return {
    roles,
    groups: [...keys].map((key) => ({ status: statusOf(event, key), list: others.filter((s) => s.status === key) })),
    main: roles.flatMap((r) => r.main),
    wait: roles.flatMap((r) => r.wait),
    bench: others.filter((s) => s.status === 'bench'),
    /** Số thứ tự báo danh chung của cả sự kiện. */
    number: new Map(sorted.map((s, i) => [s.user_id, i + 1])),
  };
}

/** open: báo danh tự do · locked: đã khoá sổ · started: đang diễn ra · ended */
export function phaseOf(event, now = Date.now()) {
  if (event.status !== 'open') return 'ended';
  const sec = now / 1000;
  if (sec >= event.start + event.duration * 60) return 'ended';
  if (sec >= event.start) return 'started';
  if (event.closed || sec >= event.start - event.closeMin * 60) return 'locked';
  return 'open';
}

/** Giây Unix lúc báo danh bị khoá (khoá tay hoặc tới giờ khoá sổ). */
export const lockedAt = (event) => {
  const auto = event.start - event.closeMin * 60;
  return event.closed && event.closedAt ? Math.min(event.closedAt, auto) : auto;
};

/** Mốc nhắc đến hạn. Nếu bot tắt lâu và lỡ nhiều mốc thì chỉ gửi mốc gần nhất. */
export function dueReminder(event, now = Date.now()) {
  const sec = now / 1000;
  const due = event.reminders.filter((m) => !event.sent.includes(m) && sec >= event.start - m * 60 && sec < event.start + (m === 0 ? 600 : 0));
  return due.length ? { minutes: Math.min(...due), mark: due } : null;
}

export const pastReminders = (event, now = Date.now()) => event.reminders.filter((m) => m > 0 && now / 1000 >= event.start - m * 60);

/** Câu từ chối nếu thành viên không thuộc vai trò Discord được báo danh, ngược lại null. */
export function blockedFrom(event, memberRoles) {
  if (event.deniedRoles.some((r) => memberRoles.has(r))) return '🚫 Vai trò của bạn không được báo danh sự kiện này.';
  if (event.allowedRoles.length && !event.allowedRoles.some((r) => memberRoles.has(r))) {
    return `🚫 Sự kiện này chỉ dành cho: ${event.allowedRoles.map((r) => `<@&${r}>`).join(', ')}.`;
  }
  return null;
}
