#!/usr/bin/env node
"use strict";
/* =====================================================================
   Haelt die Punktzahl im Chancenraum, was sie verspricht?

   Rechnet die Punkte fuer jede Woche seit 2011 so aus, wie sie damals auf der
   Seite gestanden haetten - Zonen und Punkte brauchen nur Kurse bis zu diesem Tag -
   und spielt jeden Plan nach denselben Regeln nach wie die Trefferbilanz.

   VORHER FESTGELEGT
     - Entwickelt wird an 2011-2018. Bestaetigen muss es sich 2019 bis heute UND an
       einer zweiten, zufaellig gezogenen Gruppe von Firmen ausserhalb der Liste.
     - Massstab sind andere Aktien, am selben Tag mit denselben Abstaenden gekauft.
     - Die Unsicherheit kommt aus gezogenen QUARTALEN: Plaene laufen bis zu 60
       Sitzungen, benachbarte Wochen sind deshalb keine eigenen Beobachtungen.
   GRENZE: Beide Gruppen bestehen aus Firmen, die es heute noch gibt. Trefferquoten
   sind dadurch etwas zu schoen; der Vergleich untereinander leidet weniger.

   Aufruf: node scripts/punkte_kurse.js <ordner> <liste>     je Gruppe: chancen_watchlist.txt, punkte_fremde.txt
           node scripts/punkte_befund.js <liste> <fremde> [--schreibe]
   ===================================================================== */
const fs = require("fs"), path = require("path");
const { bereich } = require("./build_bilanz.js");
const WARTEN = 10, HALTEN = 60, VERGLEICHE = 25;
const mittel = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
const klemme = x => Math.max(0, Math.min(100, x * 100));

/* ---------- Zonen wie in chancen_core.py, fuer viele Tage schnell ---------- */
function bereite(k) {
  const n = k.c.length, sum = [0], tr = [0], ph = [], pt = [];
  for (let i = 0; i < n; i++) { sum.push(sum[i] + k.c[i]); tr.push(tr[i] + (i ? Math.max(k.h[i] - k.l[i], Math.abs(k.h[i] - k.c[i - 1]), Math.abs(k.l[i] - k.c[i - 1])) : 0)); }
  for (let i = 4; i < n - 4; i++) {
    let h = true, t = true;
    for (let j = i - 4; j <= i + 4; j++) { if (k.h[j] > k.h[i]) h = false; if (k.l[j] < k.l[i]) t = false; }
    if (h) ph.push(i); if (t) pt.push(i);
  }
  const still = [0]; for (let i = 1; i <= n; i++) still.push(still[i - 1] + (i > 1 && k.c[i - 1] === k.c[i - 2] ? 1 : 0));
  return { sum, tr, ph, pt, still };
}
/** Unterstuetzung am Tag d, samt allem, was plan() dafuer ohnehin braucht. */
function stuetze(k, v, d) {
  const kurs = k.c[d], sma = m => d + 1 < m ? null : (v.sum[d + 1] - v.sum[d + 1 - m]) / m;
  const von = Math.max(4, d + 1 - 140), bis = d - 4, im = (P, f) => { const a = []; for (let x = P.length - 1; x >= 0; x--) { if (P[x] > bis) continue; if (P[x] < von) break; a.push(f[P[x]]); } return a; };
  const s50 = sma(50), s200 = sma(200), tief = im(v.pt, k.l).filter(x => x < kurs * 0.995);
  const kand = [tief.length ? Math.max(...tief) : null, s50, s200].filter(x => x != null && x < kurs * 0.995);
  let hoch52 = -Infinity, tief52 = Infinity; for (let j = Math.max(0, d - 251); j <= d; j++) { hoch52 = Math.max(hoch52, k.h[j]); tief52 = Math.min(tief52, k.l[j]); }
  return { kurs, im, s50, s200, hoch52, basis: kand.length ? Math.max(...kand) : tief52 };
}
function plan(k, v, d) {
  const spanne = (v.tr[d + 1] - v.tr[d - 13]) / 14;
  if (!(spanne > 0)) return null;
  const { kurs, im, s50, s200, hoch52, basis } = stuetze(k, v, d), schwelle = kurs + spanne;
  const w = im(v.ph, k.h).filter(x => x > schwelle), ziel = w.length ? Math.min(...w) : hoch52 > schwelle ? hoch52 : null;
  if (ziel == null) return null;
  const ein = Math.min(kurs, basis * 1.035), stop = basis - 1.5 * spanne, mitte = (basis + ein) / 2;
  if (stop <= 0 || mitte <= stop || ziel <= mitte) return null;
  const crv = (ziel - mitte) / (mitte - stop), naehe = kurs / basis - 1, chance = ziel / mitte - 1;
  if (naehe > 0.2 || crv < 1 || chance < 0.025) return null;
  const pn = klemme((naehe - 0.2) / -0.2), pc = klemme((crv - 1) / 1.8), x = pn * 0.6 + pc * 0.4;
  return { kurs, basis, ein, stop, ziel, crv, naehe, chance, atr: spanne, s50, s200, hoch52, pn, pc, p: Math.round(x) };
}

/* ---------- Nachspielen wie in build_bilanz.js ---------- */
/* Selten gehandelt wie in chancen_core.py; ohne Tagesspanne haben Abstaende in ATR keinen Sinn. */
const stehtStill = (v, d) => (v.still[d + 1] - v.still[d - 251]) / 252 >= 0.1;
const atrVor = (v, i) => (v.tr[i] - v.tr[i - 14]) / 14;
function halte(k, i, stop, ziel, erster) {
  const n = k.c.length;
  for (let j = i; j < n; j++) {
    if (j > i && k.o[j] <= stop) return { art: "stop", aus: k.o[j], j };
    if (k.l[j] <= stop) return { art: "stop", aus: stop, j };
    if (j > i || erster) { if (j > i && k.o[j] >= ziel) return { art: "ziel", aus: k.o[j], j }; if (k.h[j] >= ziel) return { art: "ziel", aus: ziel, j }; }
    if (j - i >= HALTEN - 1) return { art: "zeit", aus: k.c[j], j };
  }
  return null;                                          // laeuft noch
}
function spiele(p, k, v, d) {
  if (d + WARTEN >= k.c.length) return null;
  for (let i = d + 1; i <= d + WARTEN; i++) {
    if (k.o[i] <= p.stop) return { art: "verfallen" };
    if (k.l[i] > p.ein) continue;
    const auf = k.o[i] <= p.ein, ein = auf ? k.o[i] : p.ein, e = halte(k, i, p.stop, p.ziel, auf), atr = atrVor(v, i), risiko = p.ein - p.stop;
    return e && { ...e, i, ein, auf, r: (e.aus - ein) / risiko, geo: { stop: (ein - p.stop) / atr, ziel: (p.ziel - ein) / atr, risiko: risiko / atr } };
  }
  return { art: "verfallen" };
}
function vergleich(e, tag, k, v) {
  let a = 0, b = k.t.length; while (a < b) { const m = (a + b) >> 1; if (k.t[m] < tag) a = m + 1; else b = m; }
  if (a < 260 || a + 1 >= k.t.length || k.t[a] - tag > 7) return null;
  const atr = atrVor(v, a); if (!(atr / k.c[a - 1] > 0.002) || stehtStill(v, a - 1)) return null;
  const ein = e.auf ? k.o[a] : k.c[a], x = halte(k, e.auf ? a : a + 1, ein - e.geo.stop * atr, ein + e.geo.ziel * atr, true);
  return x && { z: x.art === "ziel" ? 1 : 0, proz: x.aus / ein - 1, r: (x.aus - ein) / (e.geo.risiko * atr) };
}

function lade(ordner) {
  return fs.readdirSync(ordner).filter(f => f.endsWith(".json")).map(f => { const k = JSON.parse(fs.readFileSync(path.join(ordner, f))); return { s: f.slice(0, -5), k, v: bereite(k) }; }).filter(x => x.k.c.length > 520)
    /* Mehr als drei Tagessprünge auf fast das Doppelte oder die Haelfte: kaputte Reihe, kein Kursverlauf. */
    .filter(({ k }) => k.c.filter((c, i) => i && (c / k.c[i - 1] > 1.8 || c / k.c[i - 1] < 0.55)).length <= 3);
}
function panel(ordner) {
  const K = lade(ordner);
  const Z = []; let saat = 7; const zuf = () => (saat = saat * 16807 % 2147483647) / 2147483647;
  const START = Math.floor(Date.parse("2011-01-01") / 864e5);
  for (const { s, k, v } of K) {
    let woche = -1;
    for (let d = 260; d < k.c.length - 1; d++) {
      const w = Math.floor((k.t[d] + 3) / 7); if (w === woche || k.t[d] < START) continue; woche = w;     // erster Handelstag der Woche
      const p = plan(k, v, d); if (!p) continue;
      const e = spiele(p, k, v, d); if (!e) continue;
      if (stehtStill(v, d)) continue;
      const dt = new Date(k.t[d] * 864e5), z = { s, w, t: k.t[d], jahr: dt.getUTCFullYear(), q: dt.getUTCFullYear() * 4 + Math.floor(dt.getUTCMonth() / 3), p: p.p, pn: p.pn, pc: p.pc, crv: p.crv, naehe: p.naehe,
        trend: p.kurs / p.s200 - 1, kreuz: p.s50 / p.s200 - 1, hoch: p.kurs / p.hoch52 - 1, atrp: p.atr / p.kurs, mom: k.a[d - 21] / k.a[d - 252] - 1, m1: k.a[d] / k.a[d - 21] - 1,
        zielAtr: (p.ziel - p.ein) / p.atr, stopAtr: (p.ein - p.stop) / p.atr, art: e.art };
      if (e.geo) {
        const V = []; for (let n = 0; n < VERGLEICHE * 2 && V.length < VERGLEICHE; n++) { const x = K[Math.floor(zuf() * K.length)]; if (x.s === s) continue; const y = vergleich(e, k.t[e.i], x.k, x.v); if (y) V.push(y); }
        if (V.length < 8) continue;
        /* Gegenprobe: ein Vergleich spielt den Plan. Seine Punktzahl hat er nicht verdient, also muss ueberall null herauskommen. */
        const g = V.pop();
        Object.assign(z, { r: e.r, proz: e.aus / e.ein - 1, vproz: mittel(V.map(x => x.proz)), dauer: e.j - e.i + 1, vr: mittel(V.map(x => x.r)), vz: mittel(V.map(x => x.z)), gr: g.r });
      }
      Z.push(z);
    }
  }
  return Z;
}

/* ---------- Auswertung ---------- */
const BAENDER = [[0, 50], [50, 60], [60, 70], [70, 80], [80, 90], [90, 101]];
const f2 = x => x == null ? "   –" : (x >= 0 ? "+" : "−") + Math.abs(x).toFixed(3), pr = x => x == null ? "–" : (x * 100).toFixed(1) + " %";
function baender(Z, feld = "p") {
  return BAENDER.map(([a, b]) => {
    const A = Z.filter(z => z[feld] >= a && z[feld] < b), G = A.filter(z => z.r != null); if (G.length < 30) return { a, b, n: G.length };
    const d = G.map(z => z.r - z.vr);
    return { a, b, n: G.length, ausgeloest: G.length / A.length, ziel: mittel(G.map(z => +(z.art === "ziel"))), vziel: mittel(G.map(z => z.vz)), stop: mittel(G.map(z => +(z.art === "stop"))), r: mittel(G.map(z => z.r)), vorteil: mittel(d), gegenprobe: mittel(G.map(z => z.gr - z.vr)), bereich: bereich(d, G.map(z => z.q), mittel, 500) };
  });
}
/* Eine Rangkorrelation steht hier absichtlich nicht: Bei so schiefen Ergebnissen (oft -1 R,
   selten +4 R) schlug sie auch in der Gegenprobe an, wo nichts sein kann. */

/** Logistische Regression nach Newton. */
function lerne(X, y) {
  const m = X[0].length; let b = Array(m).fill(0);
  for (let it = 0; it < 30; it++) {
    const g = Array(m).fill(0), H = Array.from({ length: m }, () => Array(m + 1).fill(0));
    X.forEach((x, n) => { const p = 1 / (1 + Math.exp(-x.reduce((s, v, i) => s + v * b[i], 0))), w = p * (1 - p); for (let i = 0; i < m; i++) { g[i] += x[i] * (y[n] - p); for (let j = 0; j < m; j++) H[i][j] += w * x[i] * x[j]; } });
    for (let i = 0; i < m; i++) { H[i][i] += 1e-6; H[i][m] = g[i]; }
    for (let i = 0; i < m; i++) { let pz = i; for (let r = i + 1; r < m; r++) if (Math.abs(H[r][i]) > Math.abs(H[pz][i])) pz = r; [H[i], H[pz]] = [H[pz], H[i]];
      for (let r = 0; r < m; r++) if (r !== i) { const q = H[r][i] / H[i][i]; for (let c = i; c <= m; c++) H[r][c] -= q * H[i][c]; } }
    b = b.map((v, i) => v + H[i][m] / H[i][i]);
  }
  return b;
}
/** Was ein Plan in Prozent brachte, vor Kosten. Die zieht erst die Seite ab, mit den Angaben des Nutzers. */
function ertrag(Z) {
  const G = Z.filter(z => z.r != null), d = G.map(z => z.dauer).sort((a, b) => a - b);
  return { proz: mittel(G.map(z => z.proz)), bereich: bereich(G.map(z => z.proz), G.map(z => z.q), mittel, 500), andere: mittel(G.map(z => z.vproz)), dauer: d[d.length >> 1] };
}
/** Vorteil der Plaene ab `grenze` minus Vorteil der uebrigen; gezogen werden Quartale. */
function abstand(Z, grenze, r = z => z.r) {
  const G = Z.filter(z => z.r != null), k = A => { let a = 0, n = 0, b = 0, m = 0; for (const z of A) z.p >= grenze ? (a += r(z) - z.vr, n++) : (b += r(z) - z.vr, m++); return n && m ? a / n - b / m : null; };
  return { wert: k(G), bereich: bereich(G, G.map(z => z.q), k, 400) };
}
function eichung(Z, chance) {
  const G = Z.filter(z => z.r != null).map(z => ({ p: chance(z), y: +(z.art === "ziel"), q: z.q })).sort((a, b) => a.p - b.p), d = G.map(g => g.y - g.p);
  return { n: G.length, abweichung: mittel(d), bereich: bereich(d, G.map(g => g.q), mittel, 500),
    zehntel: Array.from({ length: 10 }, (_, i) => { const T = G.slice(Math.floor(i * G.length / 10), Math.floor((i + 1) * G.length / 10)); return { soll: mittel(T.map(t => t.p)), ist: mittel(T.map(t => t.y)) }; }) };
}

module.exports = { bereite, stuetze, plan, lade, stehtStill, spiele, vergleich, panel, baender, abstand, eichung, ertrag, lerne, mittel };
if (require.main === module) {
  const [liste, fremde] = process.argv.slice(2, 4).map(panel), jung = z => z.jahr < 2019, alt = z => !jung(z);
  const T = require("../treffer.js"), alleG = [...liste, ...fremde], dev = alleG.filter(z => jung(z) && z.r != null);
  const qu = (f, p) => { const a = dev.map(f).sort((x, y) => x - y); return Math.round(a[Math.floor(p * a.length)] * 100) / 100; };
  T.TREFFER.ziel = [qu(z => z.zielAtr, .01), qu(z => z.zielAtr, .99)]; T.TREFFER.stop = [qu(z => z.stopAtr, .01), qu(z => z.stopAtr, .99)];
  T.TREFFER.b = lerne(dev.map(z => T.trefferMerkmale(z.zielAtr, z.stopAtr)), dev.map(z => +(z.art === "ziel"))).map(x => Math.round(x * 1e4) / 1e4);
  console.log("Fuer treffer.js:", JSON.stringify(T.TREFFER));
  const chance = z => T.trefferChance({ ein: 0, atr: 1, ziel: z.zielAtr, stop: -z.stopAtr });
  for (const [name, Z] of [["Liste 2011-2018", liste.filter(jung)], ["Liste ab 2019", liste.filter(alt)], ["Fremde 2011-2018", fremde.filter(jung)], ["Fremde ab 2019", fremde.filter(alt)]]) {
    console.log(`\n${name}: ${new Set(Z.map(z => z.s)).size} Titel\nPunkte   Plaene  ausgel.  Ziel zuerst (andere)   Ergebnis  Vorteil  95 %-Bereich`);
    for (const b of baender(Z)) console.log(`${b.a}-${Math.min(100, b.b - 1)}`.padEnd(8), String(b.n).padStart(6), b.r == null ? "" : `${pr(b.ausgeloest).padStart(8)} ${pr(b.ziel).padStart(8)} (${pr(b.vziel)})   ${f2(b.r)} R ${f2(b.vorteil)}  ${b.bereich ? b.bereich.map(f2).join(" bis ") : ""}`);
    for (const g of [80, 90]) for (const [n, r] of [["", undefined], [" GEGENPROBE", z => z.gr]]) { const x = abstand(Z, g, r); console.log(`  ab ${g} minus Rest${n}: ${f2(x.wert)} (${x.bereich.map(f2).join(" bis ")})`); }
    const er = ertrag(Z); console.log(`  Ertrag je Plan vor Kosten ${(er.proz * 100).toFixed(2)} % (${er.bereich.map(x => (x * 100).toFixed(2)).join(" bis ")}), andere ${(er.andere * 100).toFixed(2)} %, Dauer ${er.dauer} Sitzungen`);
    const e = eichung(Z, chance); console.log(`  Trefferchance vorhergesagt>eingetroffen: ${e.zehntel.map(t => (t.soll * 100).toFixed(0) + ">" + (t.ist * 100).toFixed(0)).join(" ")} · Abweichung ${f2(e.abweichung)} (${e.bereich.map(f2).join(" bis ")})`);
  }
  const test = alleG.filter(alt), ziel = process.argv.indexOf("--schreibe");
  if (ziel > 0) fs.writeFileSync(path.join(__dirname, "..", "data", "punkte_studie.json"), JSON.stringify({ stand: new Date().toISOString().slice(0, 10), von: 2011,
    titel: { liste: new Set(liste.map(z => z.s)).size, fremde: new Set(fremde.map(z => z.s)).size }, plaene: alleG.filter(z => z.r != null).length,
    baender: baender(alleG).map(({ gegenprobe, ...b }) => b), ab80: abstand(alleG, 80), ab90: abstand(alleG, 90), eichung: eichung(test, chance), ertrag: ertrag(alleG) }, (k, v) => typeof v === "number" ? Math.round(v * 1e4) / 1e4 : v));
}
