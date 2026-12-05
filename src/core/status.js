// Các mục báo danh ngoài vai trò. Sự kiện có thể đổi tên, emoji hoặc thêm mục riêng.
export const STATUS = {
  late: { emoji: '⏰', label: 'Đến trễ' },
  bench: { emoji: '🪑', label: 'Dự bị' },
  maybe: { emoji: '❔', label: 'Chưa chắc' },
  no: { emoji: '🚫', label: 'Vắng mặt' },
};
export const MAX_STATUSES = 5;

export const defaultStatuses = () => ['bench', 'no'].map((key) => ({ key, ...STATUS[key] }));
export const statusOf = (event, key) =>
  event.statuses.find((s) => s.key === key) ?? { key, ...(STATUS[key] ?? { emoji: null, label: 'Khác' }) };
export const going = (s) => Boolean(s) && (s.status === 'go' || s.status === 'late');
