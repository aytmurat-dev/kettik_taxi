import { describe, expect, it } from "vitest";
import { fitPlate, normPlate, showPhone, showPlate, showSum } from "../shared/rules";
import { ADMIN, APP, BOT, colorText, tr, whenText } from "../shared/texts";
import { dateOf, timeOf, toTs } from "../shared/time";
import { toCyr } from "../shared/translit";
import { freshMine, type MyPost } from "../shared/types";

describe("vaqt", () => {
  it("faqat Toshkent bo'yicha", () => {
    const ts = toTs("2026-12-24", "07:30")!;
    expect(new Date(ts * 1000).toISOString()).toBe("2026-12-24T02:30:00.000Z");
    expect([dateOf(ts), timeOf(ts)]).toEqual(["2026-12-24", "07:30"]);
    // UTC bo'yicha hali 23-dekabr, Toshkentda 24-dekabr
    expect(dateOf(Date.parse("2026-12-23T20:00:00Z") / 1000)).toBe("2026-12-24");
  });
  it("noto'g'ri sana va soat rad etiladi", () => {
    for (const [d, t] of [["2026-02-30", "07:30"], ["2026-12-24", "24:00"], ["2026-12-24", "7:30"], ["x", "07:30"]]) expect(toTs(d, t)).toBeNull();
  });
  it("Búgin, Erteń, Házir", () => {
    const now = toTs("2026-12-23", "23:50")!, w = { now: "Házir", today: "Búgin", tomorrow: "Erteń" };
    expect(whenText(toTs("2026-12-24", "07:30"), now, w)).toBe("Erteń 07:30");
    expect(whenText(toTs("2026-12-23", "23:55"), now, w)).toBe("Búgin 23:55");
    expect(whenText(null, now, w)).toBe("Házir");
  });
});
describe("qoidalar", () => {
  it("davlat raqami", () => {
    expect(normPlate("95 a 123 bc")).toBe("95A123BC");
    expect(normPlate("95 А 123 ВС")).toBe("95A123BC"); // kirill harflar
    expect(normPlate("95 123 abc")).toBe("95123ABC");
    for (const x of ["A123BC", "95A12BC", "95 A 123 B", ""]) expect(normPlate(x)).toBeNull();
    expect([showPlate("95A123BC"), showPlate("95123ABC")]).toEqual(["95 A 123 BC", "95 123 ABC"]);
  });
  it("raqam yozilayotganda shaklga tushadi", () => {
    expect([fitPlate("a482kb", false), fitPlate("а 482", false), fitPlate("482", false), fitPlate("a", false)]).toEqual(["A 482 KB", "A 482", "", "A"]);
    expect([fitPlate("123abc9", true), fitPlate("a12", true)]).toEqual(["123 ABC", "12"]);
  });
  it("zavod rangi oddiy nomga aylanadi, o'zi yozgani o'zgarmaydi", () =>
    expect([colorText("Summit White", "cyr"), colorText("red", "lat"), colorText("Kók-jasıl", "cyr")]).toEqual(["Ақ", "Qızıl", "Kók-jasıl"]));
  it("summa va telefon", () => {
    expect(showSum(1250000)).toBe("1 250 000");
    expect(showPhone("+998901234567")).toBe("+998 90 123 45 67");
  });
});
describe("mening e'lonlarim", () => {
  const p = (id: number, rev: number, free: number, status = "active") => ({ id, rev, free, status }) as MyPost;
  it("kechikkan javob yangi sonni bosib ketmaydi", () => {
    expect(freshMine([p(1, 3, 3)], [p(1, 4, 2), null]).open[0].free).toBe(2);
    expect(freshMine([p(1, 5, 1)], [p(1, 4, 2), null]).open[0].free).toBe(1);
  });
  it("hozirgina yopilgan e'lon qayta ochilib qolmaydi", () =>
    expect(freshMine([p(1, 3, 3), p(2, 1, 4)], [p(2, 1, 4), p(1, 4, 0, "closed")])).toMatchObject({ open: [{ id: 2 }], closed: { id: 1, rev: 4 } }));
});
describe("alifbo", () => {
  it("lotindan kirillga", () => {
    expect(toCyr("Nókis Kegeyli Shımbay Qońırat Tórtkúl Ámiwdárya")).toBe("Нөкис Кегейли Шымбай Қоңырат Төрткүл Әмиўдәрья".replace("рья", "ря"));
    expect(toCyr("Jolawshı, Aydawshı, qayta ashıń")).toBe("Жолаўшы, Айдаўшы, қайта ашың");
  });
  it("o'zgaruvchi va ismlar o'zgarmaydi", () => expect(tr("{to}: {n} adam", "cyr", { to: "Cobalt", n: 3 })).toBe("Cobalt: 3 адам"));
  it("HTML teglar o'zgarmaydi: aks holda Telegram xabarni rad etadi", () => expect(tr(BOT.start, "cyr")).toContain("<b>Кеттик</b>"));
  it("kirill matnlarda lotin harf qolmaydi", () => {
    for (const [k, v] of Object.entries({ ...APP, ...BOT, ...ADMIN })) {
      const s = toCyr(v).replace(/\{\w+\}|<\/?\w+>/g, "");
      expect(s, k).not.toMatch(k === "e_plate" ? /$^/ : /[a-zıǵńóúá]/i);
    }
  });
});
