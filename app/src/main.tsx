import { render } from "preact";
import { useEffect, useReducer, useRef, useState } from "preact/hooks";
import { isRegistered } from "../../shared/types";
import { APP } from "../../shared/texts";
import { Form } from "./form";
import { List } from "./list";
import { Mine } from "./mine";
import { Profile, Register } from "./profile";
import { ApiErr, S, boot, followLink, go, set, startLive, t, useStore } from "./store";
import "./style.css";
import { earlyTheme, insideTelegram, loadTelegram, userKey } from "./tg";
import { Btn, Icon, Message } from "./ui";

/** Admin bo'limi alohida fayl: oddiy foydalanuvchi uni yuklamaydi */
function AdminLazy() {
  const [C, setC] = useState<null | (() => preact.JSX.Element)>(null);
  useEffect(() => { import("./admin").then((m) => setC(() => m.Admin), () => go({ name: "me" })); }, []);
  return C ? <C /> : <p class="py-12 text-center text-dim">{t("loading")}</p>;
}

function Nav() {
  const { view, mine } = useStore();
  const items = [["list", "list", "nav_list"], ["mine", mine.length ? "car" : "ad", "nav_mine"], ["me", "me", "nav_me"]] as const;
  const at = view.name === "form" ? "mine" : view.name === "admin" ? "me" : view.name;
  return (
    <nav class="safe-b fixed inset-x-0 bottom-0 z-20 border-t border-line bg-card pt-1">
      <div class="mx-auto flex max-w-lg">{items.map(([v, i, k]) => (
        <button type="button" aria-current={at === v ? "page" : undefined} onClick={() => go({ name: v })} class={`flex min-h-13 flex-1 flex-col items-center justify-center gap-0.5 text-xs ${at === v ? "font-semibold" : "text-dim"}`}>
          <span class={`rounded-full px-4 py-0.5 ${at === v ? "bg-taxi text-tar" : ""}`}><Icon n={i} class="size-6" /></span>{t(k)}
        </button>
      ))}</div>
    </nav>
  );
}

let regDone = false;
const REG = `regdone:${userKey}`;
function App() {
  const s = useStore();
  const [, tick] = useReducer((n: number) => n + 1, 0);
  useEffect(() => { const i = setInterval(() => tick(0), 20_000); return () => clearInterval(i); }, []);
  // Ro'yxatdan o'tish qaysi qadamda tugashidan qat'i nazar, jonli ulanish shu yerda ochiladi
  const reg = !!s.me && isRegistered(s.me);
  const inside = reg && (s.phase !== "ready" || s.me!.botOk || regDone || !!localStorage.getItem(REG));
  const was = useRef(reg);
  useEffect(() => {
    if (!reg) { was.current = false; return; }
    if (!inside || s.phase !== "ready") return;
    if (!was.current) { was.current = true; set({ tab: s.me!.role === "driver" ? "pass" : "taxi" }); }
    connect();
  }, [reg, inside, s.phase]);
  const toast = s.toast && <div role="status" class="fixed inset-x-4 bottom-24 z-40 mx-auto max-w-md rounded-xl bg-[#2a2823] px-4 py-3 text-center text-white shadow-lg">{s.toast}</div>;

  if (s.phase === "outside") return <Message title={APP.outside_t} text={APP.outside_d}><a class="text-link" href={s.bot ? `https://t.me/${s.bot}` : "https://t.me"}>{APP.outside_b}</a></Message>;
  if (s.phase === "blocked") return <Message title={t("blocked_t")} text={t("blocked_d")} />;
  if (s.phase === "auth") return <Message title={t("e_auth")} />;
  if (s.phase === "limit") return <main class="mx-auto max-w-lg px-3 pb-6"><Message title={t("limit_t")} text={t("limit_d")} />{s.places && <List />}</main>;
  if (s.phase === "offline" && !(s.me && isRegistered(s.me))) return <Message title={t("offline_t")} text={t("offline_d")}><Btn class="w-full" onClick={start}>{t("retry")}</Btn></Message>;
  if (!s.me || !s.places) return <p class="py-24 text-center text-dim">{t("loading")}</p>;
  if (!inside) return <><Register onDone={() => { try { localStorage.setItem(REG, "1"); } catch { /* */ } regDone = true; set({}); }} />{toast}</>;
  return (
    <>
      <main class="mx-auto max-w-lg px-3 pb-28 pt-3">
        {s.view.name === "list" ? <List /> : s.view.name === "mine" ? <Mine /> : s.view.name === "me" ? <Profile /> : s.view.name === "admin" ? <AdminLazy /> : <Form pre={s.view.pre} />}
      </main>
      <Nav />
      {toast}
    </>
  );
}

function connect() { if (S.me && isRegistered(S.me)) { startLive(); followLink(); } }

let again = 0;
/** Aloqa bo'lmasa saqlangan ro'yxat ko'rinib turadi va o'zi qayta urinadi */
const offline = () => { set({ phase: "offline" }); clearTimeout(again); again = window.setTimeout(start, 10_000); };
async function start() {
  clearTimeout(again);
  if (!S.me) set({ phase: "load" });
  if (!(await loadTelegram())) return insideTelegram ? offline() : set({ phase: "outside" });
  // Avval kirgan odamda profil va jonli ro'yxat bir vaqtda so'raladi
  if (S.me && isRegistered(S.me)) connect();
  try { await boot(); } catch (e) {
    if (e instanceof ApiErr && !["blocked", "limit", "auth"].includes(e.code)) offline();
  }
}

earlyTheme();
if (insideTelegram) void start(); else set({ phase: "outside" });
render(<App />, document.getElementById("app")!);
