import { render } from "preact";
import { useEffect, useReducer, useState } from "preact/hooks";
import { APP } from "../../shared/texts";
import { timeOf } from "../../shared/time";
import { isMember, isRegistered } from "../../shared/types";
import { Form } from "./form";
import { Dial, List } from "./list";
import { Bye, Mine } from "./mine";
import { Car, Profile, Register } from "./profile";
import { ApiErr, S, boot, followLink, go, openAds, set, startLive, t, useStore } from "./store";
import "./style.css";
import { app, earlyTheme, insideTelegram, loadTelegram, userKey } from "./tg";
import { Btn, Icon, Loader, Logo, Message, Square, btn } from "./ui";

/** Admin bo'limi alohida fayl: oddiy foydalanuvchi uni yuklamaydi */
function AdminLazy() {
  const [C, setC] = useState<null | (() => preact.JSX.Element)>(null);
  useEffect(() => { import("./admin").then((m) => setC(() => m.Admin), () => go({ name: "me" })); }, []);
  return C ? <C /> : <p role="status" aria-label={t("loading")} class="a-late grid flex-1 place-items-center"><Loader class="size-10" /></p>;
}

function Nav() {
  const { view, me } = useStore();
  const items = [["list", "list", me?.role === "driver" ? "passengers" : "taxis"], ["mine", openAds().length ? "car" : "ad", "nav_mine"], ["me", "me", "nav_me"]] as const;
  const at = view.name === "admin" ? "me" : view.name;
  return (
    <nav class="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-card pt-2">
      <div class="safe-b mx-auto flex max-w-lg px-3">{items.map(([v, i, k]) => (
        <button type="button" aria-current={at === v ? "page" : undefined} onClick={() => go({ name: v })} class={`flex min-h-13 min-w-0 flex-1 flex-col items-center justify-center gap-[3px] text-[13px] ${at === v ? "font-bold" : "font-medium text-dim"}`}>
          <span class={`rounded-[10px] px-[18px] py-[3px] ${at === v ? "bg-taxi text-navy" : ""}`}><Icon n={i} class="size-[22px]" w={2.2} /></span>{t(k)}
        </button>
      ))}</div>
    </nav>
  );
}

const Toast = () => {
  const { toast: m } = useStore();
  return m && <div role={m.bad ? "alert" : "status"} class="a-toast pointer-events-none fixed inset-x-4 bottom-[92px] z-40 mx-auto flex min-h-14 max-w-[480px] items-center gap-3 rounded-2xl bg-navy px-4 py-2.5 text-[17px] font-bold leading-tight text-white ring-1 ring-white/10"><Icon n={m.bad ? "warn" : "check"} class="size-6 text-taxi" w={3} />{m.text}</div>;
};
/** Saqlangan ro'yxat ustidagi xabar: aloqa yo'q yoki kunlik limit tugagan */
const Notice = ({ icon, title, text, onRetry }: { icon: "offline" | "clock"; title: string; text: string; onRetry?: () => void }) => (
  <section role="status" class="flex items-center gap-3 rounded-[18px] bg-navy px-3.5 py-3 text-white"><Icon n={icon} class="size-7 text-taxi" w={2.2} /><div class="min-w-0 flex-1"><div class="text-[17px] font-bold leading-tight">{title}</div><div class="text-sm">{text}</div></div>
    {onRetry && <Square n="redo" aria-label={t("retry")} class="size-12 rounded-[14px] bg-taxi text-navy" onClick={onRetry} />}</section>
);
const Splash = () => <div role="status" aria-label={APP.loading} class="on-taxi flex min-h-dvh flex-col items-center justify-center gap-[34px]"><Logo free class="logo-in h-[230px] w-[199px]" /><div class="text-[38px] font-black leading-none">Kettik</div></div>;

// Bir marta to'liq ro'yxatdan o'tgan odam keyin mashinasiz haydovchi bo'lib qolsa ham ilova ichida qoladi
const REG = `regdone:${userKey}`;
let entered = !!localStorage.getItem(REG);
const enter = (on: boolean) => { entered = on; try { if (on) localStorage.setItem(REG, "1"); else localStorage.removeItem(REG); } catch { /* joy yo'q */ } };

function App() {
  const s = useStore();
  const [, tick] = useReducer((n: number) => n + 1, 0);
  useEffect(() => { const i = setInterval(() => tick(0), 20_000); return () => clearInterval(i); }, []);
  const member = !!s.me && isMember(s.me);
  const inside = member && (entered || (isRegistered(s.me!) && (s.phase !== "ready" || s.me!.botOk)));
  // Ro'yxatdan o'tish qaysi qadamda tugashidan qat'i nazar, jonli ulanish shu yerda ochiladi
  useEffect(() => { if (inside && s.phase === "ready") { if (!entered) enter(true); connect(); } }, [inside, s.phase]);

  if (s.phase === "outside") return <Message icon="send" title={APP.outside_t} text={APP.outside_d}><a class={`press ${btn()}`} href={s.bot ? `https://t.me/${s.bot}` : "https://t.me"}><Icon n="send" class="size-[21px] text-accent" />{APP.outside_b}</a></Message>;
  if (s.phase === "blocked") return <Message icon="lock" red title={t("blocked_t")} text={t("blocked_d")} />;
  if (s.phase === "auth") return <Message icon="redo" title={t("auth_t")} text={t("auth_d")}><Btn icon="x" onClick={() => app?.close()}>{t("auth_b")}</Btn></Message>;
  const saved = inside && !!s.places;
  if (s.phase === "limit" && !saved) return <Message icon="clock" title={t("limit_t")} text="" />;
  if (s.phase === "offline" && !saved) return <Message icon="offline" title={t("offline_t")} text={t("offline_d")}><Btn icon="redo" onClick={start}>{t("retry")}</Btn></Message>;
  if (!s.me || !s.places) return <Splash />;
  if (!inside) return <><Register onDone={() => { enter(true); set({}); }} /><Toast /></>;
  const v = s.view, bare = v.name === "form" || v.name === "car" || v.name === "bye";
  const notice = s.phase === "limit" ? <Notice icon="clock" title={t("limit_t")} text={t("limit_d")} />
    : s.phase === "offline" ? <Notice icon="offline" title={t("offline_t")} text={t("offline_at", { t: timeOf(s.savedAt) })} onRetry={start} /> : undefined;
  return <>
    <div class="flex min-h-dvh flex-col" key={v.name}>
      {v.name === "list" ? <List notice={notice} /> : v.name === "mine" ? <Mine /> : v.name === "me" ? <Profile onDelete={() => enter(false)} /> : v.name === "admin" ? <AdminLazy />
        : v.name === "car" ? <Car next={v.next} /> : v.name === "bye" ? <Bye p={v.p} /> : <Form pre={v.pre} />}
    </div>
    {!bare && <Nav />}
    <Dial />
    <Toast />
  </>;
}

function connect() { if (S.me && isMember(S.me)) { startLive(); followLink(); } }

let again = 0, tries = 0;
/** Aloqa bo'lmasa saqlangan ro'yxat ko'rinib turadi va o'zi qayta urinadi: 10 soniyadan 5 daqiqagacha, xato server limitini yeb qo'ymasin */
const offline = () => { set({ phase: "offline" }); clearTimeout(again); again = window.setTimeout(start, Math.min(300_000, 10_000 * 2 ** tries++) * (0.8 + Math.random() * 0.4)); };
addEventListener("online", () => { if (S.phase === "offline") void start(); });
async function start() {
  clearTimeout(again);
  if (!S.me) set({ phase: "load" });
  if (!(await loadTelegram())) return insideTelegram ? offline() : set({ phase: "outside" });
  // Avval kirgan odamda profil va jonli ro'yxat bir vaqtda so'raladi
  if (S.me && isMember(S.me) && entered) connect();
  try { await boot(); tries = 0; } catch (e) {
    if (e instanceof ApiErr && !["blocked", "limit", "auth"].includes(e.code)) offline();
  }
}

earlyTheme();
if (insideTelegram) void start(); else set({ phase: "outside" });
render(<App />, document.getElementById("app")!);
