// Months for the home screen (IST). Keys are YYYY-MM.
export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export const monthLabel = (key) => `${MONTH_NAMES[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`;
export const monthShort = (key) => `${MONTH_NAMES[Number(key.slice(5, 7)) - 1].slice(0, 3)} ${key.slice(0, 4)}`;

/** This month and last month in IST, as YYYY-MM. */
export function monthChoices(now = new Date()) {
  const ist = new Date(now.getTime() + 330 * 60_000);
  const y = ist.getUTCFullYear();
  const m = ist.getUTCMonth(); // 0-11
  const key = (yy, mm) => `${yy}-${String(mm + 1).padStart(2, '0')}`;
  return { current: key(y, m), previous: m === 0 ? key(y - 1, 11) : key(y, m - 1) };
}
