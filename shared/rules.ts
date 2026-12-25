// Ilova ham, server ham shu qoidalardan foydalanadi.
export const LIMITS = {
  postsPerHour: 5,
  phonesPerHour: 30,
  phonesPerDay: 100,
  phonesNewDriver: 10, // yo'lovchi raqamlari, mashina kiritilgan birinchi sutkada soatiga
  opsPerMinute: 20, // bitta e'longa: yozish limitini tugatib bo'lmasin
  changesPerDay: 500, // bitta odamga: e'londagi amallar va profil o'zgarishlari birga
  reportsPerDay: 10,
  botPerDay: 5000,
  list: 300, // bitta obunaga yuboriladigan e'lonlar
  noteLen: 140,
  nameLen: 40,
  maxSeats: 20,
  priceMin: 1000,
  priceMax: 10_000_000,
  initDataAge: 86400,
  adminAge: 2 * 3600, // admin bo'limi uchun qisqaroq
  phoneAge: 90 * 86400, // raqam shundan keyin qayta tasdiqlanadi
  bodyBytes: 16 * 1024,
} as const;

export const CAR_TYPES = ["sedan", "minivan", "bus"] as const;
export const BRANDS: Record<(typeof CAR_TYPES)[number], string[]> = {
  sedan: ["Cobalt", "Gentra", "Nexia 3", "Nexia", "Lacetti", "Spark", "Matiz", "Onix", "Monza", "Malibu", "Tracker", "Captiva", "Kia K5", "Hyundai Elantra", "BYD"],
  minivan: ["Damas", "Labo", "Kia Carnival", "Hyundai Staria", "Mercedes Vito"],
  bus: ["Mercedes Sprinter", "Ford Transit", "Hyundai H350", "Isuzu", "GAZel"],
};
export const DEFAULT_SEATS: Record<(typeof CAR_TYPES)[number], number> = { sedan: 4, minivan: 6, bus: 14 };
export const COLORS = ["white", "black", "silver", "grey", "blue", "red", "green", "yellow", "brown", "beige"] as const;
export const COLOR_HEX: Record<string, string> = {
  white: "#ffffff", black: "#1a1a1a", silver: "#c5cad0", grey: "#7c828a", blue: "#2f66c4",
  red: "#c7332e", green: "#2e8050", yellow: "#f2c318", brown: "#74492f", beige: "#dccba6",
};
/** Zavod ranglari: nomi → umumiy rang va ko'rinishi. Bazada nomi saqlanadi. */
export const PAINT: Record<string, [(typeof COLORS)[number], string]> = {
  "Summit White": ["white", "#F4F5F3"], "Smoke Beige": ["beige", "#D6CCB4"], "Switchblade Silver": ["silver", "#B6BABE"],
  "Misty Lake": ["grey", "#929A9D"], "Satin Steel Grey": ["grey", "#7B8085"], "Son of a Gun Gray": ["grey", "#54585B"], "Artemis Grey": ["grey", "#5E6367"],
  "Carbon Flash": ["black", "#24272B"], "Black Meet Kettle": ["black", "#17181A"], Midnight: ["black", "#0B0C0E"],
  Zeus: ["brown", "#8A7866"], "Burnt Coconut": ["brown", "#4A332A"], "Super Red": ["red", "#C4161C"], "Spinel Red": ["red", "#7E1A22"], "Red-E or Not": ["red", "#6E1420"],
  "Some Kinda Blue": ["blue", "#4F83B5"], "Darkmoon Blue": ["blue", "#1C2B45"], Seeker: ["blue", "#1F5C73"], "Moroccan Blue": ["blue", "#233F7A"], "Pow Zinga": ["blue", "#1FA3A8"],
};
export const PAINTS: Record<string, string[]> = {
  Cobalt: ["Summit White", "Smoke Beige", "Switchblade Silver", "Misty Lake", "Satin Steel Grey", "Son of a Gun Gray", "Black Meet Kettle", "Midnight", "Zeus", "Burnt Coconut", "Red-E or Not", "Some Kinda Blue", "Darkmoon Blue", "Seeker"],
  Gentra: ["Summit White", "Switchblade Silver", "Satin Steel Grey", "Son of a Gun Gray", "Black Meet Kettle", "Zeus", "Burnt Coconut", "Some Kinda Blue", "Darkmoon Blue", "Seeker"],
  Onix: ["Summit White", "Switchblade Silver", "Satin Steel Grey", "Black Meet Kettle", "Red-E or Not", "Seeker"],
  Tracker: ["Summit White", "Switchblade Silver", "Satin Steel Grey", "Black Meet Kettle", "Red-E or Not", "Darkmoon Blue", "Pow Zinga"],
  "Nexia 3": ["Summit White", "Smoke Beige", "Switchblade Silver", "Misty Lake", "Artemis Grey", "Carbon Flash", "Black Meet Kettle", "Burnt Coconut", "Super Red", "Spinel Red", "Red-E or Not", "Moroccan Blue"],
};
export const colorHex = (c: string): string | undefined => COLOR_HEX[c] ?? PAINT[c]?.[1];
export const REASONS = ["fake", "phone", "rude", "other"] as const;

const LOOKALIKE: Record<string, string> = {
  А: "A", В: "B", С: "C", Е: "E", Н: "H", К: "K", М: "M", О: "O", Р: "P", Т: "T", Х: "X", У: "Y",
};
/** "95 a 123 bc" → "95A123BC"; format noto'g'ri bo'lsa null */
export function normPlate(raw: string): string | null {
  const s = raw.toUpperCase().replace(/[\s\-_.]/g, "").replace(/[А-Я]/g, (c) => LOOKALIKE[c] ?? c);
  return /^\d{2}(?:[A-Z]\d{3}[A-Z]{2}|\d{3}[A-Z]{3})$/.test(s) ? s : null;
}
/** Yozilayotgan raqamni shaklga soladi: "a482kb" → "A 482 KB", davlat raqami bo'lsa "123 ABC" */
export function fitPlate(raw: string, state: boolean): string {
  const chars = [...raw.toUpperCase()].map((c) => LOOKALIKE[c] ?? c).filter((c) => /[A-Z0-9]/.test(c));
  let out = "";
  for (const m of state ? "000 AAA" : "A 000 AA") {
    if (m === " ") { out += " "; continue; }
    while (chars.length && !(m === "A" ? /[A-Z]/ : /\d/).test(chars[0])) chars.shift();
    if (!chars.length) break;
    out += chars.shift();
  }
  return out.trim();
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
  typeof s === "string" ? s.replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max).replace(/[\ud800-\udbff]$/, "").trim() : ""; // emoji o'rtasidan kesilmasin
export const int = (v: unknown): number | null => (typeof v === "number" && Number.isSafeInteger(v) ? v : null);
