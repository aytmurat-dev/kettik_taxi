import { sql } from "drizzle-orm";
import { check, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

// DIQQAT: kompozit kalitli jadvallar migratsiyada WITHOUT ROWID bilan yaratiladi (drizzle buni bilmaydi).
// Vaqtlar unix soniyada. Har indeks yozish limitini yeydi, shuning uchun faqat keraklisi bor.
const id = () => integer("id").primaryKey({ autoIncrement: true });

export const users = sqliteTable("users", {
  id: integer("id").primaryKey(), // Telegram ID
  name: text("name").notNull().default(""),
  phone: text("phone").unique(),
  role: text("role", { enum: ["passenger", "driver"] }),
  alphabet: text("alphabet", { enum: ["lat", "cyr"] }),
  notify: integer("notify").notNull().default(1),
  botOk: integer("bot_ok").notNull().default(0),
  lastFrom: integer("last_from"),
  lastTo: integer("last_to"),
  lastMatchAt: integer("last_match_at").notNull().default(0),
  createdAt: integer("created_at").notNull(),
  deletedAt: integer("deleted_at"),
});

export const vehicles = sqliteTable("vehicles", {
  userId: integer("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  type: text("type").notNull(),
  brand: text("brand").notNull(),
  color: text("color").notNull(),
  plate: text("plate").notNull(),
  seats: integer("seats").notNull(),
}, (t) => [check("vehicle_seats", sql`${t.seats} BETWEEN 1 AND 20`)]);

export const districts = sqliteTable("districts", {
  id: id(),
  lat: text("name_lat").notNull(),
  cyr: text("name_cyr").notNull(),
  sort: integer("sort").notNull().default(0),
  enabled: integer("enabled").notNull().default(0),
});

export const stops = sqliteTable("stops", {
  id: id(),
  districtId: integer("district_id").notNull().references(() => districts.id),
  lat: text("name_lat").notNull(),
  cyr: text("name_cyr").notNull(),
  sort: integer("sort").notNull().default(0),
  hidden: integer("hidden").notNull().default(0),
});

export const posts = sqliteTable("posts", {
  id: id(),
  ownerId: integer("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  kind: text("kind", { enum: ["now", "sched", "pass"] }).notNull(),
  fromDistrict: integer("from_district").notNull(),
  fromStop: integer("from_stop").notNull(),
  toDistrict: integer("to_district").notNull(),
  toStop: integer("to_stop").notNull(),
  price: integer("price"),
  departAt: integer("depart_at"),
  seatsTotal: integer("seats_total").notNull().default(0),
  seatsFree: integer("seats_free").notNull().default(0),
  people: integer("people").notNull().default(0),
  note: text("note").notNull().default(""),
  hidePhone: integer("hide_phone").notNull().default(0),
  // "To'ldi" saqlanmaydi: seats_free = 0 dan hisoblanadi. Aks holda har +1 da uchta indeks qayta yoziladi.
  status: text("status", { enum: ["active", "closed"] }).notNull().default("active"),
  closeReason: text("close_reason"),
  expiresAt: integer("expires_at").notNull(),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
  rev: integer("rev").notNull().default(1),
  lastKey: text("last_key"),
}, (t) => [
  check("seats_range", sql`${t.seatsFree} >= 0 AND ${t.seatsFree} <= ${t.seatsTotal}`),
  check("two_stops", sql`${t.fromStop} <> ${t.toStop}`),
  // Haydovchida 1 ta "Hozir" va 1 ta rejalashtirilgan, yo'lovchida 1 ta ochiq e'lon
  uniqueIndex("posts_open").on(t.ownerId, t.kind).where(sql`status <> 'closed'`),
  index("posts_owner").on(t.ownerId, t.createdAt),
  index("posts_route").on(t.fromDistrict, t.toDistrict).where(sql`status <> 'closed'`),
  index("posts_expiry").on(t.expiresAt).where(sql`status <> 'closed'`),
]);

export const postEvents = sqliteTable("post_events", {
  postId: integer("post_id").notNull().references(() => posts.id, { onDelete: "cascade" }),
  key: text("key").notNull(),
  actorId: integer("actor_id").notNull(),
  action: text("action").notNull(),
  createdAt: integer("created_at").notNull(),
}, (t) => [primaryKey({ columns: [t.postId, t.key] })]);

export const groups = sqliteTable("groups", {
  chatId: integer("chat_id").primaryKey(),
  title: text("title").notNull(),
  status: text("status", { enum: ["pending", "active", "off", "removed"] }).notNull().default("pending"),
  alphabet: text("alphabet", { enum: ["lat", "cyr"] }).notNull().default("lat"),
  createdAt: integer("created_at").notNull(),
});

export const groupRoutes = sqliteTable("group_routes", {
  chatId: integer("chat_id").notNull().references(() => groups.chatId, { onDelete: "cascade", onUpdate: "cascade" }),
  fromDistrict: integer("from_district").notNull(),
  toDistrict: integer("to_district").notNull(),
}, (t) => [primaryKey({ columns: [t.chatId, t.fromDistrict, t.toDistrict] })]);

// E'lonning Telegramdagi nusxalari: guruh posti va egasining bot chatidagi +1/−1 xabari.
// want_rev > shown_rev bo'lsa xabar eskirgan, Sender uni oxirgi holatga tahrirlaydi.
export const groupMessages = sqliteTable("group_messages", {
  postId: integer("post_id").notNull().references(() => posts.id, { onDelete: "cascade" }),
  chatId: integer("chat_id").notNull(),
  isGroup: integer("is_group").notNull(),
  messageId: integer("message_id"), // null = hali yuborilmagan, -1 = yuborilmoqda
  wantRev: integer("want_rev").notNull(),
  shownRev: integer("shown_rev").notNull().default(0),
  nextAt: integer("next_at").notNull().default(0),
}, (t) => [
  primaryKey({ columns: [t.postId, t.chatId] }),
  index("gm_dirty").on(t.nextAt).where(sql`want_rev > shown_rev`),
]);

export const reports = sqliteTable("reports", {
  postId: integer("post_id").notNull().references(() => posts.id, { onDelete: "cascade" }),
  reporterId: integer("reporter_id").notNull(),
  reason: text("reason").notNull(),
  done: integer("done").notNull().default(0),
  createdAt: integer("created_at").notNull(),
}, (t) => [primaryKey({ columns: [t.postId, t.reporterId] })]);

export const outbox = sqliteTable("outbox", {
  id: id(),
  userId: integer("user_id").notNull(),
  kind: text("kind", { enum: ["ask", "expired", "match", "text"] }).notNull(),
  prio: integer("prio").notNull(), // 0 admin, 1 "Hali joy bormi?", 2 yopildi, 3 mos e'lon
  payload: text("payload").notNull(),
  dedupe: text("dedupe").notNull().unique(),
  status: text("status", { enum: ["pending", "sent", "failed", "dropped"] }).notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  notBefore: integer("not_before").notNull(),
  expiresAt: integer("expires_at").notNull(),
  createdAt: integer("created_at").notNull(),
}, (t) => [
  index("outbox_due").on(t.prio).where(sql`status = 'pending'`),
  // Kutib turgan mos e'lonlar bitta xabarga jamlanadi
  uniqueIndex("outbox_match").on(t.userId).where(sql`kind = 'match' AND status = 'pending'`),
]);

export const settings = sqliteTable("settings", { key: text("key").primaryKey(), value: text("value").notNull() });
/** 'tg:123' va 'ph:+998...' alohida qator: hisob o'chirilsa ham blok qoladi */
export const blocks = sqliteTable("blocks", {
  value: text("value").primaryKey(), adminId: integer("admin_id").notNull(), createdAt: integer("created_at").notNull(),
});
export const phoneViews = sqliteTable("phone_views", {
  userId: integer("user_id").notNull(), postId: integer("post_id").notNull(), createdAt: integer("created_at").notNull(),
}, (t) => [primaryKey({ columns: [t.userId, t.postId] })]);
export const adminLog = sqliteTable("admin_log", {
  id: id(), adminId: integer("admin_id").notNull(), action: text("action").notNull(),
  detail: text("detail").notNull().default(""), createdAt: integer("created_at").notNull(),
});
export const counters = sqliteTable("counters", {
  day: text("day").notNull(), name: text("name").notNull(), value: integer("value").notNull().default(0),
}, (t) => [primaryKey({ columns: [t.day, t.name] })]);
