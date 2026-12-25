import { DurableObject } from "cloudflare:workers";
import { LIMITS } from "../shared/rules";
import { covers, type ClientMsg, type Post, type Route, type ServerMsg } from "../shared/types";
import { nowSec, type Env } from "./env";
import { LISTED, SELECT_POST, toMine, toPost, type Row } from "./posts";

interface Socket { u: number; r: Route | null }
const matches = (r: Route, p: Post) => covers(r, { fd: p.fd, td: p.td, pass: p.kind === "pass" });
const ref = (v: unknown) => (typeof v === "number" && Number.isSafeInteger(v) ? v : null);
const parse = (s: string): unknown => { try { return JSON.parse(s.slice(0, 500)); } catch { return null; } };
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
  private revs = new Map<number, number>();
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
  private async load() {
    const list = await this.query();
    this.posts = new Map(list.map((p) => [p.id, p]));
    for (const p of list) this.revs.set(p.id, p.rev);
  }

  /** Worker imzoni tekshirgandan keyin shu yerga yo'naltiradi */
  async fetch(req: Request): Promise<Response> {
    const u = Number(req.headers.get("x-user"));
    if (!u || req.headers.get("upgrade") !== "websocket") return new Response(null, { status: 400 });
    // Yo'nalish manzilda kelsa, ro'yxat ulanish bilan birga ketadi va javobdagi `snap` shuni bildiradi. Eski ilova uni alohida `sub` bilan so'raydi
    const r = toRoute(parse(new URL(req.url).searchParams.get("r") ?? ""));
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server, [`u:${u}`]);
    server.serializeAttachment({ u, r: null } satisfies Socket);
    if (r) {
      // Yuklashdan oldin qabul qilingan: shu orada kelgan blok va tenglashtirish bu ulanishni ham ko'radi
      try { await this.ready(); } catch (e) { client.accept(); client.close(); throw e; }
      server.serializeAttachment({ u, r } satisfies Socket);
      this.snap(server, r);
    }
    return new Response(null, { status: 101, webSocket: client, headers: { "sec-websocket-protocol": r ? "snap" : "kettik" } });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    const m = parse(String(raw)) as Partial<ClientMsg> | null, r = m?.t === "sub" ? toRoute(m.r) : null;
    if (!r) return;
    const s = ws.deserializeAttachment() as Socket;
    try {
      await this.ready();
    } catch {
      return ws.close(1013, "retry");
    }
    ws.serializeAttachment({ ...s, r });
    this.snap(ws, r);
  }
  private snap(ws: WebSocket, r: Route) {
    const now = nowSec();
    const list = [...this.posts.values()].filter((p) => p.exp > now && matches(r, p)).sort((a, b) => b.upd - a.upd).slice(0, LIMITS.list);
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
    const known = this.revs.get(p.id) ?? 0, before = this.posts.has(p.id);
    const visible = active && p.exp > nowSec();
    // So'rovlar turli tartibda kelishi mumkin: eskirgan holat yangisining ustiga yozilmaydi
    if (known > p.rev || (!force && known === p.rev && before === visible)) return;
    this.revs.set(p.id, p.rev);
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
    if (!this.ctx.getWebSockets().length) { this.loading = null; this.posts.clear(); this.revs.clear(); return; }
    if (!this.loading) {
      // Uyg'ongan obyekt ekranlarda nima turganini bilmaydi: farq o'rniga to'liq ro'yxat yuboriladi
      await this.ready();
      for (const ws of this.ctx.getWebSockets()) { const s = ws.deserializeAttachment() as Socket; if (s.r) this.snap(ws, s.r); }
      return;
    }
    await this.ready();
    const fresh = await this.query();
    const ids = new Set(fresh.map((p) => p.id));
    for (const p of fresh) this.put(p, true);
    for (const p of [...this.posts.values()]) {
      // So'rov ketayotganda qo'shilgan yangi e'lon tegilmaydi
      if (!ids.has(p.id) && p.upd < nowSec() - 60) this.put({ ...p, rev: p.rev + 1 }, false);
    }
    for (const id of this.revs.keys()) if (!this.posts.has(id)) this.revs.delete(id);
  }

  /** Berilgan odamlardan qaysi birining ilovasi hozir ochiq */
  online(ids: number[]) { return ids.filter((id) => this.ctx.getWebSockets(`u:${id}`).length > 0); }
  placesChanged() { for (const ws of this.ctx.getWebSockets()) this.send(ws, { t: "places" }); }
  kickOut(id: number) {
    for (const ws of this.ctx.getWebSockets(`u:${id}`)) { this.send(ws, { t: "blocked" }); ws.close(1008, "blocked"); }
  }
}
