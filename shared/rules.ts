// Ilova ham, server ham shu qoidalardan foydalanadi.
export const LIMITS = {
  postsPerHour: 5,
  phonesPerHour: 30,
  opsPerMinute: 20, // bitta e'longa: yozish limitini tugatib bo'lmasin
  matchGap: 600, // bir odamga mos e'lon xabari orasidagi eng kam vaqt, soniya
  botPerDay: 5000,
  matchPerDay: 4000, // qolgan 1000 tasi muhimroq xabarlar uchun
  noteLen: 140,
  nameLen: 40,
  maxSeats: 20,
  priceMin: 1000,
  priceMax: 10_000_000,
  initDataAge: 86400,
} as const;

export const CAR_TYPES = ["sedan", "minivan", "bus"] as const;
export const BRANDS: Record<(typeof CAR_TYPES)[number], string[]> = {
  sedan: ["Cobalt", "Gentra", "Nexia", "Lacetti", "Spark", "Matiz", "Onix", "Monza", "Malibu", "Tracker", "Captiva", "Kia K5", "Hyundai Elantra", "BYD"],
  minivan: ["Damas", "Labo", "Kia Carnival", "Hyundai Staria", "Mercedes Vito"],
  bus: ["Mercedes Sprinter", "Ford Transit", "Hyundai H350", "Isuzu", "GAZel"],
};
export const DEFAULT_SEATS: Record<(typeof CAR_TYPES)[number], number> = { sedan: 4, minivan: 6, bus: 14 };
export const COLORS = ["white", "black", "silver", "grey", "blue", "red", "green", "yellow", "brown", "beige"] as const;
export const COLOR_HEX: Record<string, string> = {
  white: "#ffffff", black: "#1a1a1a", silver: "#c5cad0", grey: "#7c828a", blue: "#2f66c4",
  red: "#c7332e", green: "#2e8050", yellow: "#f2c318", brown: "#74492f", beige: "#dccba6",
};
export const REASONS = ["fake", "phone", "rude", "other"] as const;

const LOOKALIKE: Record<string, string> = {
  А: "A", В: "B", С: "C", Е: "E", Н: "H", К: "K", М: "M", О: "O", Р: "P", Т: "T", Х: "X", У: "Y",
};
/** "95 a 123 bc" → "95A123BC"; format noto'g'ri bo'lsa null */
export function normPlate(raw: string): string | null {
  const s = raw.toUpperCase().replace(/[\s\-_.]/g, "").replace(/[А-Я]/g, (c) => LOOKALIKE[c] ?? c);
  return /^\d{2}(?:[A-Z]\d{3}[A-Z]{2}|\d{3}[A-Z]{3})$/.test(s) ? s : null;
}
/** "95A123BC" → "95 A 123 BC" */
export function showPlate(p: string): string {
  const m = /^(\d{2})(?:([A-Z])(\d{3})([A-Z]{2})|(\d{3})([A-Z]{3}))$/.exec(p);
  return m ? m.slice(1).filter(Boolean).join(" ") : p;
}
export function normPhone(raw: string): string | null {
  const d = raw.replace(/\D/g, "");
  return d.length >= 9 && d.length <= 15 ? `+${d}` : null;
}
export function showPhone(p: string): string {
  const m = /^\+998(\d{2})(\d{3})(\d{2})(\d{2})$/.exec(p);
  return m ? `+998 ${m[1]} ${m[2]} ${m[3]} ${m[4]}` : p;
}
/** 20000 → "20 000" */
export const showSum = (n: number) => String(n).replace(/\B(?=(\d{3})+$)/g, " ");
export const clean = (s: unknown, max: number) =>
  typeof s === "string" ? s.replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";
export const int = (v: unknown): number | null => (typeof v === "number" && Number.isSafeInteger(v) ? v : null);
