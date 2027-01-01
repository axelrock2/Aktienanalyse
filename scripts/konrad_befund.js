#!/usr/bin/env node
"use strict";
/* =====================================================================
   Taugen die Kursregeln von Konrad Kuehl (berater.js) etwas?

   Rechnet sie fuer jeden Monat seit 2011 aus Kursen bis zu diesem Tag nach und
   sieht, was danach kam. Massstab ist immer der Schnitt der uebrigen Firmen
   derselben Gruppe, am selben Tag.

   VORHER FESTGELEGT
     - Hauptfrist 6 Monate (126 Sitzungen); 3 und 12 Monate stehen nur daneben.
     - Ein Befund gilt als belegt, wenn der 95-%-Bereich ab 2019 in BEIDEN Gruppen
       (Liste und zufaellig gezogene Firmen) auf derselben Seite der Null liegt.
     - Gezogen werden ganze Jahre: Sechsmonatsrenditen benachbarter Monate sind
       fast dieselben, und Trends kippen fuer alle zugleich.
     - Gegenprobe: dieselbe Rechnung mit ausgelosten Firmen muss null ergeben.
   NICHT PRUEFBAR sind hier die Teile, die Bilanzen brauchen: Was Yahoo heute zeigt,
   stand damals nicht so da. Die prueft build_bilanz.js laufend (konrad).
   GRENZE: Beide Gruppen bestehen aus Firmen, die es heute noch gibt. Gerade unter den
   abwaerts laufenden fehlen die Pleiten; deren Zahlen sind also zu freundlich.

   Aufruf: node scripts/konrad_befund.js <liste> <fremde> [--schreibe]     (Kurse: punkte_kurse.js)
   ===================================================================== */
const fs = require("fs"), path = require("path");
const { bereich } = require("./build_bilanz.js"), { bereite, plan, stuetze, lade, stehtStill, mittel } = require("./punkte_befund.js");
const FRISTEN = { m3: 63, m6: 126, m12: 252 }, STURZ = -0.2, ZONE = 0.035, CRV = 1.5;

/** Die Regeln, jeweils mit der Menge, gegen die verglichen wird. */
const REGELN = {
  abwaerts: { name: "Abwärtstrend", ist: z => z.ab, gegen: () => true },
  aufwaerts: { name: "Aufwärtstrend", ist: z => z.auf, gegen: () => true },
  zone: { name: "In der Zone, Trend steigt", ist: z => z.auf && z.nah, gegen: () => true },
  zoneImTrend: { name: "In der Zone gegen andere mit steigendem Trend", ist: z => z.auf && z.nah, gegen: z => z.auf },
  auswahl: { name: "Vorschlag: Zone, Trend, Chance mindestens 1,5-mal Risiko", ist: z => z.vor, gegen: () => true },
  gegenprobe: { name: "Gegenprobe (ausgelost)", ist: z => z.los, gegen: () => true },
};

function monate(K) {
  const T = new Map(); let saat = 11; const zuf = () => (saat = saat * 16807 % 2147483647) / 2147483647;
  const START = Math.floor(Date.parse("2011-01-01") / 864e5);
  for (const { s, k, v } of K) {
    const sma = (d, m) => (v.sum[d + 1] - v.sum[d + 1 - m]) / m; let monat = null;
    for (let d = 260; d < k.c.length; d++) {
      const dt = new Date(k.t[d] * 864e5), m = dt.getUTCFullYear() * 12 + dt.getUTCMonth();
      if (m === monat || k.t[d] < START) continue; monat = m;                       // erster Handelstag des Monats
      if (stehtStill(v, d)) continue;
      const kurs = k.c[d], s50 = sma(d, 50), s200 = sma(d, 200), basis = stuetze(k, v, d).basis, p = plan(k, v, d);
      const z = { s, m, jahr: dt.getUTCFullYear(), ab: kurs < s200 && s50 < s200, auf: kurs > s200 && s50 > s200 * 0.985, nah: kurs <= basis * (1 + ZONE), los: zuf() < 0.25 };
      z.vor = !!p && kurs > s200 && z.nah && p.crv >= CRV;
      /* Kauf erst zum Schluss des naechsten Tages: Der heutige Schluss steckt schon in der Regel. */
      const e = d + 1;
      for (const [f, n] of Object.entries(FRISTEN)) if (e + n < k.c.length) z[f] = k.a[e + n] / k.a[e] - 1;
      if (e + 126 < k.c.length) {
        let tief = Infinity, q = 0; for (let j = e + 1; j <= e + 126; j++) { tief = Math.min(tief, k.a[j]); q += Math.log(k.a[j] / k.a[j - 1]) ** 2; }
        z.sturz = +(tief / k.a[e] - 1 <= STURZ); z.schwank = Math.sqrt(q / 126 * 252);
      }
      (T.get(m) || T.set(m, []).get(m)).push(z);
    }
  }
  return T;
}
/** Je Monat: Schnitt der Aktien mit Regel minus Schnitt der uebrigen. Dann ueber die Monate gemittelt. */
function messe(T, regel, feld, von = 0, bis = 9999) {
  const U = [], A = [], B = []; let faelle = 0;
  for (const L of T.values()) {
    if (L[0].jahr < von || L[0].jahr > bis) continue;
    const da = L.filter(z => z[feld] != null), a = da.filter(regel.ist), b = da.filter(z => !regel.ist(z) && regel.gegen(z));
    if (a.length < 3 || b.length < 3) continue;
    const x = mittel(a.map(z => z[feld])), y = mittel(b.map(z => z[feld]));
    U.push({ d: x - y, j: L[0].jahr }); A.push(x); B.push(y); faelle += a.length;
  }
  return { faelle, monate: U.length, mit: mittel(A), ohne: mittel(B), d: mittel(U.map(u => u.d)), bereich: bereich(U.map(u => u.d), U.map(u => u.j)) };
}
const seiteVon = b => !b ? 0 : b[0] > 0 ? 1 : b[1] < 0 ? -1 : 0;
/** Belegt nur, wenn ab 2019 beide Gruppen dasselbe sagen. */
function urteil(gruppen, regel, feld) {
  const s = gruppen.map(T => seiteVon(messe(T, regel, feld, 2019).bereich));
  return s[0] && s[0] === s[1] ? s[0] : 0;
}
module.exports = { REGELN, monate, messe, urteil };

if (require.main === module) {
  const G = process.argv.slice(2, 4).map(o => lade(o)), T = G.map(monate), pr = x => x == null ? "–" : (x * 100).toFixed(1);
  const zeit = [["2011-2018", 2011, 2018], ["ab 2019", 2019, 9999]], felder = ["m3", "m6", "m12", "sturz", "schwank"];
  for (const [id, r] of Object.entries(REGELN)) {
    console.log("\n" + r.name);
    for (const f of felder) console.log("  " + f.padEnd(8) + ["Liste", "Fremde"].flatMap((g, i) => zeit.map(([n, a, b]) => { const x = messe(T[i], r, f, a, b); return `${g} ${n}: ${pr(x.mit)}/${pr(x.ohne)} ${pr(x.d)} (${x.bereich ? x.bereich.map(pr).join(" bis ") : "–"}) n${x.faelle}`; })).join(" | ") + "  => " + urteil(T, r, f));
  }
  /* Zusammen: beide Gruppen, jede fuer sich gegen ihren eigenen Schnitt. */
  if (process.argv.includes("--schreibe")) {
    const alle = (r, f) => { const x = T.map(t => messe(t, r, f)), n = x[0].faelle + x[1].faelle; return { faelle: n, mit: mittel(x.map(y => y.mit)), ohne: mittel(x.map(y => y.ohne)), belegt: urteil(T, r, f), ab2019: T.map(t => { const y = messe(t, r, f, 2019); return [y.d, ...y.bereich]; }) }; };
    fs.writeFileSync(path.join(__dirname, "..", "data", "konrad_studie.json"), JSON.stringify({ stand: new Date().toISOString().slice(0, 10), von: 2011, titel: { liste: G[0].length, fremde: G[1].length },
      regeln: Object.fromEntries(Object.entries(REGELN).filter(([id]) => id !== "gegenprobe").map(([id, r]) => [id, { name: r.name, ...Object.fromEntries(["m6", "sturz", "schwank"].map(f => [f, alle(r, f)])) }])) }, (k, v) => typeof v === "number" ? Math.round(v * 1e4) / 1e4 : v));
  }
}
