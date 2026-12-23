// Butun tizim Toshkent vaqti bilan ishlaydi (GMT+5, yozgi vaqt yo'q).
// Telefonning soat mintaqasi hech qayerda ishlatilmaydi: faqat UTC metodlari.
export const TZ = 5 * 3600;
export const DAY = 86400;
const pad = (n: number) => String(n).padStart(2, "0");

/** Toshkentdagi sana: "2026-12-24" */
export function dateOf(ts: number): string {
  const d = new Date((ts + TZ) * 1000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** Toshkentdagi soat: "07:30" */
export function timeOf(ts: number): string {
  const d = new Date((ts + TZ) * 1000);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/** Sana va soatni (Toshkent) unix soniyaga aylantiradi; noto'g'ri bo'lsa null */
export function toTs(date: string, time: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const ms = Date.parse(`${date}T${time}:00Z`);
  if (Number.isNaN(ms)) return null;
  const ts = ms / 1000 - TZ;
  return dateOf(ts) === date ? ts : null;
}

export type DayRef = "today" | "tomorrow" | "past" | "later";
export function dayRef(ts: number, now: number): DayRef {
  const d = dateOf(ts);
  if (d === dateOf(now)) return "today";
  if (d === dateOf(now + DAY)) return "tomorrow";
  return ts < now ? "past" : "later";
}

/** Cloudflare limitlari UTC bo'yicha yangilanadi (Toshkentda 05:00) */
export const utcDay = (ts: number) => new Date(ts * 1000).toISOString().slice(0, 10);
