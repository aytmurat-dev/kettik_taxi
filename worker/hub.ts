import { DurableObject } from "cloudflare:workers";
import type { ClientMsg, Demand, Post, Route, ServerMsg } from "../shared/types";
import { nowSec, type Env } from "./env";
import { LISTED, SELECT_POST, toMine, toPost, type Row } from "./posts";

interface Socket { u: number; driver: boolean; r: Route | null }
const MAX_LIST = 300;
const matches = (r: Route, p: Post) => (r.fd === null || r.fd === p.fd) && (r.td === null || r.td === p.td);
const ref = (v: unknown) => (typeof v === "number" && Number.isSafeInteger(v) ? v : null);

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
    for (const p of await this.query()) { this.posts.set(p.id, p); this.revs.set(p.id, p.rev); }
  }

  /** Worker imzoni tekshirgandan keyin shu yerga yo'naltiradi */
  async fetch(req: Request): Promise<Response> {
    const u = Number(req.headers.get("x-user"));
    if (!u || req.headers.get("upgrade") !== "websocket") return new Response(null, { status: 400 });
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server, [`u:${u}`]);
    server.serializeAttachment({ u, driver: req.headers.get("x-role") === "driver", r: null } satisfies Socket);
    return new Response(null, { status: 101, webSocket: client, headers: { "sec-websocket-protocol": "kettik" } });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    let m: ClientMsg;
    try { m = JSON.parse(String(raw).slice(0, 500)); } catch { return; }
    if (m?.t !== "sub" || typeof m.r !== "object" || !m.r) return;
    const s = ws.deserializeAttachment() as Socket;
    const r: Route = { fd: ref(m.r.fd), td: ref(m.r.td) };
    try {
      await this.ready();
    } catch {
      return ws.close(1013, "retry");
    }
    ws.serializeAttachment({ ...s, r });
    const now = nowSec();
    const list = [...this.posts.values()].filter((p) => p.exp > now && matches(r, p)).sort((a, b) => b.upd - a.upd).slice(0, MAX_LIST);
    const msg: ServerMsg = { t: "snap", posts: list, demand: s.driver ? this.demand() : {}, now };
    if (typeof m.focus === "number") {
      const f = this.posts.get(m.focus);
      msg.focus = f && f.exp > now ? f : null;
    }
    this.send(ws, msg);
    // Oxirgi yo'nalish faqat odam filtrni o'zi o'zgartirganda yoziladi
    if (m.save) await this.env.DB.prepare("UPDATE users SET last_from = ?, last_to = ? WHERE id = ?").bind(r.fd, r.td, s.u).run().catch(() => {});
  }
  webSocketClose(ws: WebSocket, code: number) { try { ws.close(code === 1005 || code === 1006 ? 1000 : code); } catch { /* yopilgan */ } }
  webSocketError() { /* ulanish o'zi yopiladi */ }

  private send(ws: WebSocket, m: ServerMsg) { try { ws.send(JSON.stringify(m)); } catch { /* yopilgan */ } }

  /** Yo'nalish bo'yicha kutayotgan odamlar soni (e'lonlar emas) */
  private demand(): Demand {
    const d: Demand = {}, now = nowSec();
    for (const p of this.posts.values()) if (p.kind === "pass" && p.exp > now) d[`${p.fd}-${p.td}`] = (d[`${p.fd}-${p.td}`] ?? 0) + p.people;
    return d;
  }

  async apply(rows: Row[]) {
    await this.ready();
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
    const demand = p.kind === "pass" ? JSON.stringify({ t: "demand", d: this.demand() } satisfies ServerMsg) : null;
    for (const ws of this.ctx.getWebSockets()) {
      const s = ws.deserializeAttachment() as Socket;
      if (!s.r) continue;
      try {
        if (matches(s.r, p)) ws.send(msg);
        if (demand && s.driver) ws.send(demand);
      } catch { /* yopilgan */ }
    }
  }

  /** Xotiradagi nusxani D1 bilan tenglashtiradi */
  async resync() {
    if (!this.ctx.getWebSockets().length) { this.loading = null; this.posts.clear(); this.revs.clear(); return; }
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
