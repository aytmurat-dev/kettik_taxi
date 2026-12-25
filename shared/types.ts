export type Alphabet = "lat" | "cyr";
export type Role = "passenger" | "driver";
export type PostKind = "now" | "sched" | "pass";
export type PostStatus = "active" | "full" | "closed";
export type Op = "take" | "free" | "join" | "part" | "fill" | "extend" | "depart" | "found" | "close";

export interface Car { type: string; brand: string; color: string; plate: string }
export interface Vehicle extends Car { seats: number }

/** Hammaga ko'rinadigan e'lon. Telefon raqami bu yerda hech qachon bo'lmaydi. */
export interface Post {
  id: number; kind: PostKind; name: string;
  fd: number; fs: number; td: number; ts: number;
  price: number | null; at: number | null;
  free: number; total: number; people: number;
  note: string; door: boolean;
  exp: number; upd: number; rev: number;
  car: Car | null;
}
/** Egasiga ko'rinadigan qo'shimcha maydonlar */
export interface MyPost extends Post { status: PostStatus; key: string | null }

/** off = yashirilgan: yangi e'londa tanlanmaydi, lekin eski e'londa nomi ko'rinadi */
export interface District { id: number; lat: string; cyr: string; off?: 1 }
export interface Stop extends District { d: number }
export interface Places { v: number; districts: District[]; stops: Stop[] }

export interface Me {
  name: string; phone: string | null; role: Role | null; alphabet: Alphabet | null;
  botOk: boolean; lastFrom: number | null; lastTo: number | null;
  vehicle: Vehicle | null;
}
export interface Boot {
  me: Me; mine: MyPost[]; last: MyPost | null; places: Places | null;
  admin: boolean; bot: string; now: number; duration: number; warn: number;
}

/** Jonli obuna. Server tuman va tur (`pass`: faqat yo'lovchilar yoki faqat taksilar) bo'yicha saralaydi, qolgani telefonda */
export interface Route { fd: number | null; td: number | null; pass?: boolean }
/** `a` obunasi `b` ga kerakli hamma e'lonni qamraydimi */
export const covers = (a: Route, b: Route) => (a.fd === null || a.fd === b.fd) && (a.td === null || a.td === b.td) && (a.pass === undefined || a.pass === b.pass);
export type ClientMsg = { t: "sub"; r: Route };
export type ServerMsg =
  | { t: "snap"; posts: Post[]; now: number }
  | { t: "up"; p: Post }
  | { t: "del"; id: number }
  | { t: "mine"; p: MyPost }
  | { t: "places" }
  | { t: "blocked" };

/** Serverdan kelgan o'z e'lonlarim. Javob yo'ldaligida son o'zgargan bo'lsa, telefondagi yangiroq nusxa (`rev`) qoladi */
export function freshMine(server: MyPost[], local: (MyPost | null)[]) {
  const all = server.map((p) => local.find((x) => x?.id === p.id && x.rev > p.rev) ?? p);
  return { open: all.filter((p) => p.status !== "closed"), closed: all.find((p) => p.status === "closed") };
}

/** Ro'yxatni ko'ra oladi. E'lon berish va raqam ochish uchun haydovchiga mashina ham kerak (isRegistered) */
export const isMember = (m: Pick<Me, "alphabet" | "role" | "phone">) => !!(m.alphabet && m.phone && m.role);
export const isRegistered = (m: Pick<Me, "alphabet" | "role" | "phone" | "vehicle">) => isMember(m) && !!(m.role === "passenger" || m.vehicle);
