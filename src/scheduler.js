import { dueReminder, phaseOf } from './core/roster.js';
import { nextStart } from './core/time.js';
import { insertEvent } from './publish.js';

const RETRY_MS = 5 * 60_000;

/** Tạo buổi tiếp theo của lịch lặp và dời lịch sang buổi kế. Trả về sự kiện mới (chưa đăng). */
export function spawnNext(db, series, now = Date.now()) {
  const tz = db.settings(series.guildId).tz;
  return db.tx(() => {
    const event = insertEvent(db, series, { start: series.start, seriesId: series.id });
    db.updateSeries(series.id, { start: nextStart(series.start, series.everyDays, tz, Math.max(now, series.start * 1000)) });
    return event;
  });
}

export function createScheduler({ db, service, log = console }) {
  let running = false;
  const retryAt = new Map();

  function stepSeries(series, now) {
    if (now / 1000 >= series.start) {
      // Bot tắt qua mất buổi này: bỏ qua, chuyển sang buổi còn ở tương lai.
      db.updateSeries(series.id, { start: nextStart(series.start, series.everyDays, db.settings(series.guildId).tz, now) });
    } else if (now / 1000 >= series.start - series.ahead * 60) spawnNext(db, series, now);
  }

  async function step(event, now) {
    // Buổi lặp lại vừa tạo nhưng chưa đăng (hoặc lần đăng trước bị lỗi).
    if (!event.messageId) {
      if (now / 1000 >= event.start) return db.updateEvent(event.id, { status: 'cancelled' });
      if (event.postAt && now / 1000 < event.postAt) return undefined; // chưa tới giờ mở báo danh
      if ((retryAt.get(event.id) ?? 0) > now) return undefined;
      retryAt.set(event.id, now + RETRY_MS);
      await service.post(event.id);
      retryAt.delete(event.id);
      return undefined;
    }
    const phase = phaseOf(event, now);
    if (phase === 'ended') {
      db.updateEvent(event.id, { status: 'ended' });
      return service.refresh(event.id);
    }
    if (phase !== event.phase) {
      db.updateEvent(event.id, { phase });
      service.refreshSoon(event.id);
    }
    const due = dueReminder(event, now);
    if (due) {
      // Đánh dấu trước khi gửi để lỗi mạng không làm bot nhắc lặp.
      db.updateEvent(event.id, { sent: [...event.sent, ...due.mark] });
      await service.remind(event, due.minutes ? `bắt đầu <t:${event.start}:R>!` : 'bắt đầu rồi, vào thôi!');
    }
    return undefined;
  }

  async function tick(now = Date.now()) {
    if (running) return;
    running = true;
    try {
      db.cleanDrafts();
      for (const series of db.activeSeries()) {
        try {
          stepSeries(series, now);
        } catch (e) {
          log.error(`Lịch lặp ${series.id}:`, e.message);
        }
      }
      for (const event of db.openEvents()) {
        if (event.messageId === 'posting') continue; // đang được đăng từ bảng tạo
        try {
          await step(event, now);
        } catch (e) {
          log.error(`Lịch sự kiện ${event.id}:`, e.message);
        }
      }
    } finally {
      running = false;
    }
  }

  return { tick, start: () => setInterval(tick, 20_000) };
}
