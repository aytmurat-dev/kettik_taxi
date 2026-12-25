/** Telegram WebApp bilan ishlash. Skript fonda yuklanadi: saqlangan ro'yxat uni kutmaydi. */
interface WebApp {
  initData: string;
  initDataUnsafe: { user?: { allows_write_to_pm?: boolean }; start_param?: string };
  colorScheme: "light" | "dark"; platform: string;
  ready(): void; expand(): void; close(): void;
  isVersionAtLeast(v: string): boolean;
  disableVerticalSwipes?(): void;
  requestContact(cb: (ok: boolean) => void): void;
  requestWriteAccess(cb: (ok: boolean) => void): void;
  openTelegramLink?(url: string): void;
  showConfirm(text: string, cb: (ok: boolean) => void): void;
  onEvent(e: string, cb: () => void): void;
  BackButton: { show(): void; hide(): void; onClick(cb: () => void): void; offClick(cb: () => void): void };
  HapticFeedback: { impactOccurred(s: string): void; notificationOccurred(s: string): void };
}
declare global { interface Window { Telegram?: { WebApp: WebApp } } }

export let app: WebApp | null = null;

const hash = new URLSearchParams(location.hash.slice(1));
const saved = () => { try { return JSON.parse(sessionStorage.getItem("__telegram__initParams") ?? "{}") as Record<string, string>; } catch { return {}; } };
/** SDK ham aynan shu qiymatni beradi, lekin uni kutish shart emas */
export const initData = hash.get("tgWebAppData") || saved().tgWebAppData || "";
export const insideTelegram = !!initData;
/** Telegram'ga SDK'siz xabar */
const post = (e: string) => { try { (window as { TelegramWebviewProxy?: { postEvent(e: string, d: string): void } }).TelegramWebviewProxy?.postEvent(e, "{}"); } catch { /* SDK kelgach o'zi qiladi */ } };
/** Telegram'ning kutish ekranini SDK'ni kutmay yopadi */
export const shown = () => post("web_app_ready");
export const closeApp = () => (app ? app.close() : post("web_app_close"));

/** Bitta telefonda bir nechta Telegram hisobi bo'lishi mumkin: saqlangan ma'lumot har biriga alohida */
export const userKey = (() => {
  try { return String(JSON.parse(new URLSearchParams(initData).get("user") ?? "{}").id ?? 0); } catch { return "0"; }
})();

/** Yorug' yoki qorong'i mavzu Telegram'niki. Skript yuklanguncha uni manzildan bilib olamiz: ekran miltillamaydi */
export function earlyTheme() {
  let dark = matchMedia("(prefers-color-scheme: dark)").matches;
  try {
    const t = JSON.parse(hash.get("tgWebAppThemeParams") ?? saved().tgWebAppThemeParams ?? "{}") as Record<string, string>;
    const bg = t.bg_color && /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(t.bg_color);
    if (bg) dark = parseInt(bg[1], 16) * 0.3 + parseInt(bg[2], 16) * 0.6 + parseInt(bg[3], 16) * 0.1 < 128;
  } catch { /* odatiy ranglar */ }
  document.documentElement.toggleAttribute("data-dark", dark);
}

let ready = () => {}, loading: Promise<boolean> | null = null;
/** Skript har yuklanganda: kechikib kelsa ham «Orqaga» tugmasi ulanadi */
export const onTelegram = (f: () => void) => { ready = f; };
/** Bitta yuklash: parallel chaqiruvlar shuni kutadi, xatodan keyin qayta urinsa bo'ladi */
export const loadTelegram = () => (loading ??= inject().then((ok) => { if (!ok) loading = null; return ok; }));
function inject(): Promise<boolean> {
  return new Promise((done) => {
    const s = document.createElement("script");
    s.src = "https://telegram.org/js/telegram-web-app.js";
    setTimeout(done, 10_000, false); // osilib qolsa kutilmaydi: kech kelsa ham ishlatiladi, keyingi urinish yangidan yuklaydi
    s.onerror = () => done(false);
    s.onload = () => {
      const w = window.Telegram?.WebApp;
      if (!w?.initData) return done(false);
      app = w;
      w.ready(); w.expand();
      if (w.isVersionAtLeast("7.7")) w.disableVerticalSwipes?.();
      const theme = () => document.documentElement.toggleAttribute("data-dark", w.colorScheme === "dark");
      theme(); w.onEvent("themeChanged", theme);
      ready(); done(true);
    };
    document.head.append(s);
  });
}

export const haptic = (k: "tap" | "ok" | "err") => {
  if (!app?.isVersionAtLeast("6.1")) return;
  if (k === "tap") app.HapticFeedback.impactOccurred("light"); else app.HapticFeedback.notificationOccurred(k === "ok" ? "success" : "error");
};
export const ask = (text: string) => new Promise<boolean>((r) => {
  if (app?.isVersionAtLeast("6.2")) app.showConfirm(text, r); else r(confirm(text));
});
/** "net": skript kelmadi, "old": Telegram bu so'rovni bilmaydi. Javob umuman kelmasa, bir daqiqadan keyin rad etilgan hisoblanadi */
const request = async (name: "requestContact" | "requestWriteAccess"): Promise<"ok" | "no" | "old" | "net"> => {
  if (!app) await loadTelegram();
  return new Promise((r) => {
    if (!app) return r("net");
    if (!app.isVersionAtLeast("6.9")) return r("old");
    setTimeout(r, 60_000, "no");
    try { app[name]((ok) => r(ok ? "ok" : "no")); } catch { r("no"); }
  });
};
export const shareContact = () => request("requestContact");
export const allowWrite = async () => !!app?.initDataUnsafe.user?.allows_write_to_pm || (await request("requestWriteAccess")) === "ok";

export const openChat = (url: string) => { if (app?.isVersionAtLeast("6.1") && app.openTelegramLink) app.openTelegramLink(url); else open(url); };

export async function copyText(s: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(s); return true; } catch { /* eski usul */ }
  const t = document.createElement("textarea");
  t.value = s; t.style.cssText = "position:fixed;opacity:0"; t.readOnly = true;
  document.body.append(t); t.select(); t.setSelectionRange(0, s.length);
  const ok = document.execCommand("copy"); t.remove();
  return ok;
}
/** Bot tugmasidan kelgan manzil: ?go=repeat-12 yoki return-12 */
export function startLink(): { how: "repeat" | "return"; id: number } | null {
  const m = /^(repeat|return)-(\d+)$/.exec(new URLSearchParams(location.search).get("go") ?? "");
  return m ? { how: m[1] as "repeat", id: Number(m[2]) } : null;
}
