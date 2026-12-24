// Qoraqalpoq lotinini kirillga o'giradi. Matnlar bitta joyda, lotinda yoziladi,
// kirill varianti shundan olinadi: ikki alifbo hech qachon bir-biridan farq qilib qolmaydi.
const TWO: Record<string, string> = {
  sh: "ш", ch: "ч", ya: "я", yu: "ю",
};
const ONE: Record<string, string> = {
  a: "а", á: "ә", b: "б", c: "ц", d: "д", e: "е", f: "ф", g: "г", ǵ: "ғ", h: "ҳ", x: "х",
  ı: "ы", i: "и", j: "ж", k: "к", q: "қ", l: "л", m: "м", n: "н", ń: "ң", o: "о", ó: "ө",
  p: "п", r: "р", s: "с", t: "т", u: "у", ú: "ү", v: "в", w: "ў", y: "й", z: "з",
};
const isUp = (c: string) => c !== c.toLowerCase();

export function toCyr(s: string): string {
  let out = "";
  for (let i = 0; i < s.length; i++) {
    // {n} ko'rinishidagi o'rinbosarlar va <b> kabi teglar o'zgarmaydi
    if (s[i] === "{" || s[i] === "<") {
      const end = s.indexOf(s[i] === "{" ? "}" : ">", i);
      if (end > 0) { out += s.slice(i, end + 1); i = end; continue; }
    }
    const c = s[i];
    // Qoraqalpoq alifbosida bosh harflar: I = ы, İ = и
    const low = c === "I" ? "ı" : c === "İ" ? "i" : c.toLowerCase();
    const two = TWO[low + (s[i + 1] ?? "").toLowerCase()];
    if (two) { out += isUp(c) ? two.toUpperCase() : two; i++; continue; }
    const one = ONE[low];
    out += one ? (isUp(c) ? one.toUpperCase() : one) : c;
  }
  return out;
}
