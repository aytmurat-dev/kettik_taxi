import { DurableObject } from "cloudflare:workers";
import { LIMITS } from "../shared/rules";
import { covers, type ClientMsg, type Post, type Route, type ServerMsg } from "../shared/types";
import { nowSec, type Env } from "./env";
import { LISTED, SELECT_POST, toMine, toPost, type Row } from "./posts";

/** `at`: ulangan vaqt; `from`, `n`: shu 10 soniyada kelgan xabarlar */
interface Socket { u: number; r: Route | null; at: number; from: number; n: number }
const SOCKETS = 5; // bitta odamga: telefon, kompyuter va uzilgani hali bilinmagan eskilari
const SILENT = 40; // ilova har 25 soniyada `ping` yuboradi: shuncha jim tursa, u tomonda hech kim yo'q
const MESSAGES = 10; // bitta ulanishdan 10 soniyada
const matches = (r: Route, p: Post) => covers(r, { fd: p.fd, td: p.td, pass: p.kind === "pass" });
const ref = (v: unknown) => (typeof v === "number" && Number.isSafeInteger(v) ? v : null);
const parse = (s: string): unknown => { try { return s.length > 500 ? null : JSON.parse(s); } catch { return null; } };
const toRoute = (v: unknown): Route | null => {
  const r = v as Partial<Record<keyof Route, unknown>> | null;
  return r && typeof r === "object" ? { fd: ref(r.fd), td: ref(r.td), pass: typeof r.pass === "boolean" ? r.pass : undefined } : null;
};

/**
 * Jonli ro'yxat. Faol e'lonlarning nusxasi xotirada turadi, haqiqat manbai esa D1.
 * Obyekt uxlab uyg'onsa, ro'yxat D1 dan qayta olinadi.
 */
export class Hub extends DurableObject<Env> {
  private posts = new Map<number, Post>();
  /** Oxirgi ma'lum `rev` va qachon kelgani. Yopilgan e'lonniki ham bir oz turadi: kechikkan eski holat uni qaytarmaydi */
  private revs = new Map<number, { rev: number; at: number }>();
  private loading: Promise<void> | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Ping/pong obyektni uyg'otmaydi
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  private ready() {
    this.loading ??= this.load().catch((e) => { this.loading = null; throw e; });
    return this.loading;
  }
  private async query() {
    const q = `${SELECT_POST} WHERE ${LISTED} AND p.expires_at > ?`;
    return (await this.env.DB.prepare(q).bind(nowSec()).all<Row>()).results.map(toPost);
  }
  private fill(list: Post[]) {
    this.posts = new Map(list.map((p) => [p.id, p]));
    for (const p of list) this.revs.set(p.id, { rev: p.rev, at: nowSec() });
  }
  private async load() { this.fill(await this.query()); }

  /** Worker imzoni tekshirgandan keyin shu yerga yo'naltiradi */
  async fetch(req: Request): Promise<Response> {
    const u = Number(req.headers.get("x-user"));
    if (!u || req.headers.get("upgrade") !== "websocket") return new Response(null, { status: 400 });
    // Yo'nalish manzilda kelsa, ro'yxat ulanish bilan birga ketadi va javobdagi `snap` shuni bildiradi. Eski ilova uni alohida `sub` bilan so'raydi
    const r = toRoute(parse(new URL(req.url).searchParams.get("r") ?? ""));
    if (!this.room(u)) return new Response(null, { status: 429 });
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server, [`u:${u}`]);
    const s: Socket = { u, r: null, at: nowSec(), from: 0, n: 0 };
    server.serializeAttachment(s);
    if (r) {
      // Yuklashdan oldin qabul qilingan: shu orada kelgan blok va tenglashtirish bu ulanishni ham ko'radi
      try { await this.ready(); } catch (e) { client.accept(); client.close(); throw e; }
      server.serializeAttachment({ ...s, r } satisfies Socket);
      this.snap(server, r);
    }
    return new Response(null, { status: 101, webSocket: client, headers: { "sec-websocket-protocol": r ? "snap" : "kettik" } });
  }

  /**
   * Shu odamga yana bitta ulanishga joy bormi. Aloqasi uzilgani uzilmagan bo'lib ko'rinayotgan eng eskisi yopiladi.
   * Hammasi tirik bo'lsa, eskisi emas, yangisi rad etiladi: ilova borgan sari sekinroq urinadi. Eskisi yopilsa, u darhol
   * qayta ulanib boshqasini siqib chiqarar va almashish to'xtamas edi.
   */
  private room(u: number) {
    const all = this.ctx.getWebSockets(`u:${u}`).filter((ws) => ws.readyState === WebSocket.OPEN);
    if (all.length < SOCKETS) return true;
    const seen = (ws: WebSocket) => Math.max((ws.deserializeAttachment() as Socket).at, (this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0) / 1000);
    const old = all.reduce((a, b) => (seen(b) < seen(a) ? b : a));
    if (seen(old) > nowSec() - SILENT) return false;
    old.close(1001, "silent");
    return true;
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    if (typeof raw !== "string" || raw.length > 500) return ws.close(1009, "big");
    const s = ws.deserializeAttachment() as Socket, now = nowSec();
    if (now - s.from >= 10) { s.from = now; s.n = 0; }
    if (++s.n > MESSAGES) return ws.close(1008, "rate");
    ws.serializeAttachment(s);
    const m = parse(raw) as Partial<ClientMsg> | null, r = m?.t === "sub" ? toRoute(m.r) : null;
    if (!r) return;
    try {
      await this.ready();
    } catch {
      return ws.close(1013, "retry");
    }
    ws.serializeAttachment({ ...(ws.deserializeAttachment() as Socket), r } satisfies Socket);
    this.snap(ws, r);
  }
  private snap(ws: WebSocket, r: Route) {
    const now = nowSec();
    // Chegara taksi va yo'lovchilarga alohida: turini aytmaydigan eski ilovada biri ikkinchisini siqib chiqarmaydi
    const n = { pass: 0, taxi: 0 };
    const list = [...this.posts.values()].filter((p) => p.exp > now && matches(r, p)).sort((a, b) => b.upd - a.upd).filter((p) => ++n[p.kind === "pass" ? "pass" : "taxi"] <= LIMITS.list);
    this.send(ws, { t: "snap", posts: list, now });
  }
  webSocketClose(ws: WebSocket, code: number) { try { ws.close(code === 1005 || code === 1006 ? 1000 : code); } catch { /* yopilgan */ } }
  webSocketError() { /* ulanish o'zi yopiladi */ }

  private send(ws: WebSocket, m: ServerMsg) { try { ws.send(JSON.stringify(m)); } catch { /* yopilgan */ } }

  async apply(rows: Row[]) {
    // Ro'yxat xotirada bo'lmasa, uni o'qish shart emas: tarqatish uchun kelgan qatorning o'zi yetarli,
    // to'liq ro'yxatni keyingi `sub` yuklaydi
    if (this.loading) await this.ready();
    for (const r of rows) {
      this.put(toPost(r), r.status === "active", true);
      const mine: ServerMsg = { t: "mine", p: toMine(r) };
      for (const ws of this.ctx.getWebSockets(`u:${r.owner_id}`)) this.send(ws, mine);
    }
  }

  /**
   * `force`: o'zgarish haqida aniq xabar keldi. Obyekt hozirgina uyg'ongan bo'lsa, ro'yxat D1 dan
   * allaqachon yangi holatda o'qilgan bo'ladi, lekin ochiq ekranlar uni hali bilmaydi: baribir tarqatiladi.
   */
  private put(p: Post, active: boolean, force = false) {
    const known = this.revs.get(p.id)?.rev ?? 0, before = this.posts.has(p.id);
    const visible = active && p.exp > nowSec();
    // So'rovlar turli tartibda kelishi mumkin: eskirgan holat yangisining ustiga yozilmaydi
    if (known > p.rev || (!force && known === p.rev && before === visible)) return;
    this.revs.set(p.id, { rev: p.rev, at: nowSec() });
    if (visible) this.posts.set(p.id, p); else this.posts.delete(p.id);
    if (!visible && !before && !force) return;
    const msg = JSON.stringify((visible ? { t: "up", p } : { t: "del", id: p.id }) satisfies ServerMsg);
    for (const ws of this.ctx.getWebSockets()) {
      const s = ws.deserializeAttachment() as Socket;
      if (!s.r || !matches(s.r, p)) continue;
      try { ws.send(msg); } catch { /* yopilgan */ }
    }
  }

  /** Xotiradagi nusxani D1 bilan tenglashtiradi */
  async resync() {
    // Imzo faqat ulanishda tekshiriladi: ilovani bir kundan ortiq yopmagan odam yangi imzo bilan qayta ulanadi
    for (const ws of this.ctx.getWebSockets()) if ((ws.deserializeAttachment() as Socket).at < nowSec() - LIMITS.initDataAge) ws.close(1008, "old");
    if (!this.ctx.getWebSockets().length) { this.loading = null; this.posts.clear(); this.revs.clear(); return; }
    if (!this.loading) {
      // Uyg'ongan obyekt ekranlarda nima turganini bilmaydi: farq o'rniga to'liq ro'yxat yuboriladi
      await this.ready();
      return this.snapAll();
    }
    await this.ready();
    const was = new Map([...this.revs].map(([id, x]) => [id, x.rev]));
    const fresh = await this.query();
    if (fresh.some((p) => p.rev < (was.get(p.id) ?? 0))) {
      // `rev` faqat o'sadi. Kamaygan bo'lsa, baza eski nusxadan tiklangan: xotiradagi hamma narsa eskirgan
      this.revs.clear(); this.fill(fresh);
      this.snapAll();
      return this.placesChanged(); // ilova shu xabardan keyin o'z e'lonlari va bekatlarni qayta oladi
    }
    const ids = new Set(fresh.map((p) => p.id));
    for (const p of fresh) this.put(p, true);
    for (const p of [...this.posts.values()]) {
      // So'rov ketayotganda qo'shilgan yangi e'lon tegilmaydi
      if (!ids.has(p.id) && p.upd < nowSec() - 60) this.put({ ...p, rev: p.rev + 1 }, false);
    }
    for (const [id, x] of this.revs) if (!this.posts.has(id) && x.at < nowSec() - 300) this.revs.delete(id);
  }
  private snapAll() { for (const ws of this.ctx.getWebSockets()) { const s = ws.deserializeAttachment() as Socket; if (s.r) this.snap(ws, s.r); } }

  /** Berilgan odamlardan qaysi birining ilovasi hozir ochiq */
  online(ids: number[]) { return ids.filter((id) => this.ctx.getWebSockets(`u:${id}`).length > 0); }
  placesChanged() { for (const ws of this.ctx.getWebSockets()) this.send(ws, { t: "places" }); }
  /** Odamning ulanishlarini uzadi. "gone": hisobi yo'q yoki raqami boshqaga o'tgan, qayta ulansa rad etiladi */
  kickOut(id: number, why: "blocked" | "gone" = "blocked") {
    for (const ws of this.ctx.getWebSockets(`u:${id}`)) { if (why === "blocked") this.send(ws, { t: "blocked" }); ws.close(1008, why); }
  }
}
