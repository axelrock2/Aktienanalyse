#!/usr/bin/env node
"use strict";
/* =====================================================================
   Trefferbilanz: Was taugen die eigenen Einschaetzungen?

   Schreibt mit, was die Seite HEUTE sagt, und vergleicht spaeter mit dem Kurs.
   Nur so ist ausgeschlossen, dass Wissen von spaeter einfliesst.

     data/protokoll/plaene.json        Plaene aus dem Chancenraum
     data/protokoll/JJJJ-MM-TT.json    je Woche die Einzelurteile des Rundum-Blicks
     data/bilanz.json                  Auswertung, das Einzige, was die Seite laedt

   Das Protokoll wird nur ergaenzt, nie geaendert. Alle Ergebnisse entstehen bei
   jedem Lauf neu aus Protokoll und Kursen; die Versionsgeschichte belegt, wann
   welche Zeile dazukam.

   SO WIRD EIN PLAN NACHGESPIELT
     - Kauf erst in einer Sitzung, die NACH der Veroeffentlichung beginnt, und nur,
       wenn der Kurs die Einstiegszone erreicht. Zehn Sitzungen lang, dann verfaellt er.
     - Danach zaehlt, was zuerst kommt: Stop oder Ziel 1. Faellt beides auf einen Tag,
       zaehlt der Stop - aus Tageskursen ist die Reihenfolge nicht zu erkennen.
     - Kurssprung ueber die Marke: Es gilt die Eroeffnung, nicht der Wunschkurs.
     - Nach 60 Sitzungen wird zum Schlusskurs beendet.
     - Je Aktie laeuft immer nur ein Plan. Sonst zaehlte dieselbe Bewegung zwanzigmal.
     - Gebuehren und Steuern fehlen.
   Ergebnis in R: 1 R ist das geplante Risiko, der Abstand von der Zone zum Stop.

   DER MASSSTAB ist nicht null, sondern jede ANDERE Aktie der Liste, am selben Tag
   gekauft, mit denselben Abstaenden in Tagesspannen (ATR). In einem steigenden
   Markt gewinnt jeder Plan; gemessen wird, was die Auswahl darueber hinaus bringt.

   Aufruf:
     node scripts/build_bilanz.js                  taeglicher Lauf
     node scripts/build_bilanz.js --rueckwirkend   einmalig: Plaene aus der Git-Geschichte
   ===================================================================== */
const fs = require("fs"), path = require("path");
const WURZEL = path.join(__dirname, ".."), ORDNER = path.join(WURZEL, "data", "protokoll");
const PLAENE = path.join(ORDNER, "plaene.json"), ZIEL = path.join(WURZEL, "data", "bilanz.json");
const { trefferChance } = require("../treffer.js");
const TAG = 864e5, WARTEN = 10, HALTEN = 60, ATR_TAGE = 14;
const HORIZONTE = { monat: 20, quartal: 60 };   // 4 und 12 Wochen, passend zu den woechentlichen Aufnahmen
const MIN_WOCHEN = 8;        // so viele unabhaengige Kaufwochen oder Zeitraeume fuer ein Urteil
const MIN_BLOECKE = 6;       // Trefferchance: so viele Vierwochenbloecke, also ein halbes Jahr Kaeufe
const mittel = a => a.reduce((s, x) => s + x, 0) / a.length;

/* ---------- Rechenkern, ohne Netz pruefbar ---------- */

/** Mittlere Tagesspanne vor Kerze i. */
function atrVor(k, i) {
  if (i < ATR_TAGE + 1) return null;
  let s = 0;
  for (let j = i - ATR_TAGE; j < i; j++) s += Math.max(k.h[j], k.c[j - 1]) - Math.min(k.l[j], k.c[j - 1]);
  return s / ATR_TAGE;
}

/** Ab Kerze i gehalten: was kommt zuerst? `erster`: gilt das Ziel schon in Kerze i? */
function halte(k, i, ein, stop, ziel, erster) {
  for (let j = i; j < k.t.length; j++) {
    if (j > i && k.o[j] <= stop) return { art: "stop", aus: k.o[j], j };
    if (k.l[j] <= stop) return { art: "stop", aus: stop, j };
    if (j > i || erster) {
      if (j > i && k.o[j] >= ziel) return { art: "ziel", aus: k.o[j], j };
      if (k.h[j] >= ziel) return { art: "ziel", aus: ziel, j };
    }
    if (j - i >= HALTEN - 1) return { art: "zeit", aus: k.c[j], j };
  }
  return { art: "offen", aus: k.c[k.c.length - 1], j: k.t.length - 1 };
}

/** Einen Plan nachspielen. p: { s, am, k, stop, ein, ziel, p }, am in Millisekunden. */
function spiele(p, k) {
  const ab = k.t.findIndex(t => t > p.am);
  if (ab < 0) return { art: "wartet" };
  if (ab < ATR_TAGE + 1) return { art: "ungueltig" };
  /* Aktiensplit seit der Veroeffentlichung: Yahoo rechnet alte Kurse um, der Plan
     nicht. Zu erkennen daran, dass der notierte Kurs nicht mehr passt. */
  const f = k.c[ab - 1] / p.k, faktor = f > 0.75 && f < 1.33 ? 1 : f;
  const stop = p.stop * faktor, zone = p.ein * faktor, ziel = p.ziel * faktor, risiko = zone - stop;
  if (!(risiko > 0) || !(ziel > zone)) return { art: "ungueltig" };
  for (let i = ab; i < k.t.length && i < ab + WARTEN; i++) {
    if (k.o[i] <= stop) return { art: "verfallen", j: i };
    if (k.l[i] > zone) continue;
    const eroeffnung = k.o[i] <= zone, ein = eroeffnung ? k.o[i] : zone;
    const e = halte(k, i, ein, stop, ziel, eroeffnung), atr = atrVor(k, i);
    return { ...e, i, ein, eroeffnung, r: (e.aus - ein) / risiko,
      geo: { stop: (ein - stop) / atr, ziel: (ziel - ein) / atr, risiko: risiko / atr } };
  }
  return ab + WARTEN <= k.t.length ? { art: "verfallen", j: ab + WARTEN - 1 } : { art: "wartet" };
}

/** Dieselben Abstaende auf eine andere Aktie, gekauft am Tag von `t`. */
function vergleich(e, t, k) {
  const i = k.t.findIndex(x => Math.floor(x / TAG) >= Math.floor(t / TAG)), atr = i < 0 ? null : atrVor(k, i);
  /* Kaum gehandelte Aktien: Bei fast keiner Tagesspanne wird jede Bewegung zum Tausendfachen. */
  if (!(atr > 0) || atr / k.c[i - 1] < 0.002) return null;
  /* Lief der Plan ueber eine Marke im Tagesverlauf, war der Tag schon schwach. Der
     Vergleich kauft dann zum Schluss, sonst haette er diese Schwaeche mit drin. */
  const ein = e.eroeffnung ? k.o[i] : k.c[i], start = e.eroeffnung ? i : i + 1;
  if (start >= k.t.length) return { art: "offen", r: 0 };
  const a = halte(k, start, ein, ein - e.geo.stop * atr, ein + e.geo.ziel * atr, true);
  return { art: a.art, r: (a.aus - ein) / (e.geo.risiko * atr) };
}

/** 95-%-Bereich einer Kennzahl (sonst des Mittels); gezogen werden ganze Wochen, weil Kaeufe einer Woche zusammen laufen. */
function bereich(werte, wochen, kennzahl = mittel, ziehungen = 4000) {
  const je = {}; werte.forEach((w, i) => (je[wochen[i]] ||= []).push(w));
  const W = Object.values(je); let saat = 1;
  if (W.length < 2) return null;
  const z = () => (saat = (saat * 16807) % 2147483647) / 2147483647, m = [];
  for (let d = 0; d < ziehungen; d++) {
    const zug = [];
    for (let i = 0; i < W.length; i++) for (const x of W[Math.floor(z() * W.length)]) zug.push(x);
    const v = kennzahl(zug); if (v != null) m.push(v);
  }
  m.sort((a, b) => a - b);
  return m.length < ziehungen / 2 ? null : [m[Math.floor(m.length * 0.025)], m[Math.floor(m.length * 0.975)]];
}

/** Vorteil der Plaene ab 80 Punkten minus Vorteil der uebrigen: Taugt die Punktzahl als Rangfolge?
    Beide Gruppen werden gemeinsam gezogen, weil sie dieselben Wochen durchlaufen. */
function punkteUnterschied(zeilen) {
  const k = Z => { const h = Z.filter(z => z.punkte >= 80), n = Z.filter(z => z.punkte < 80), v = X => mittel(X.map(z => z.r - z.vr));
    return h.length && n.length ? v(h) - v(n) : null; };
  const wert = k(zeilen), w = X => new Set(X.map(z => z.w)).size;
  return wert == null ? null : { wert, bereich: bereich(zeilen, zeilen.map(z => z.w), k),
    wochen: Math.min(w(zeilen.filter(z => z.punkte >= 80)), w(zeilen.filter(z => z.punkte < 80))) };
}

/** Kam so oft das Ziel zuerst, wie links in der Liste stand? Nur Plaene, deren 60 Sitzungen um sind:
    Schnelle Treffer und Fehlschlaege allein ergaeben ein schiefes Bild. */
const EICH_BAENDER = [[0, 0.3], [0.3, 0.45], [0.45, 0.55], [0.55, 1]];
function eichung(zeilen) {
  const R = zeilen.filter(z => z.reif && z.q != null), d = R.map(z => +(z.art === "ziel") - z.q), block = R.map(z => Math.floor(z.w / 4)), n = new Set(block).size;
  if (!R.length) return { n: 0, bloecke: 0, urteil: "zu frueh" };
  const b = n > 1 ? bereich(d, block) : null, teil = T => ({ n: T.length, soll: mittel(T.map(z => z.q)), ist: mittel(T.map(z => +(z.art === "ziel"))) });
  return { ...teil(R), bloecke: n, abweichung: mittel(d), bereich: b,
    baender: EICH_BAENDER.map(([u, o]) => { const T = R.filter(z => z.q >= u && z.q < o); return { von: u, bis: o, ...(T.length ? teil(T) : { n: 0 }) }; }),
    urteil: n < MIN_BLOECKE || !b ? "zu frueh" : b[0] > 0 ? "zu niedrig" : b[1] < 0 ? "zu hoch" : "passt" };
}

const woche = t => Math.floor((t / TAG + 3) / 7);            // Montag bis Sonntag
const datum = t => new Date(t).toISOString().slice(0, 10);

function werteChancenAus(plaene, kurse) {
  const zeilen = [], zahl = { plaene: plaene.length, wartet: 0, verfallen: 0, ungueltig: 0, ohneKurse: 0 };
  for (const p of plaene) {
    const k = kurse[p.s]; if (!k) { zahl.ohneKurse++; continue; }
    const e = spiele(p, k);
    if (!e.geo) { zahl[e.art]++; continue; }
    const andere = Object.entries(kurse).filter(([s]) => s !== p.s).map(([, x]) => vergleich(e, k.t[e.i], x)).filter(Boolean);
    if (!andere.length) { zahl.ungueltig++; continue; }
    const zu = andere.filter(a => a.art !== "offen");
    /* Die Chance steht aus dem Plan selbst fest, wie er am Tag der Veroeffentlichung war. */
    const ab = k.t.findIndex(t => t > p.am), f = k.c[ab - 1] / p.k, fak = f > 0.75 && f < 1.33 ? 1 : f;
    const q = trefferChance({ ein: p.ein * fak, stop: p.stop * fak, ziel: p.ziel * fak, atr: atrVor(k, ab) });
    zeilen.push({ s: p.s, punkte: p.p, q, reif: e.i + HALTEN <= k.t.length, art: e.art, r: e.r, w: woche(k.t[e.i]), auf: k.t[e.i], ab: k.t[e.j],
      vr: mittel(andere.map(a => a.r)), vZiel: zu.length ? zu.filter(a => a.art === "ziel").length / zu.length : null });
  }
  const gruppe = Z => {
    if (!Z.length) return null;
    const zu = Z.filter(z => z.art !== "offen"), mitV = zu.filter(z => z.vZiel != null), d = Z.map(z => z.r - z.vr), w = Z.map(z => z.w);
    return { n: Z.length, offen: Z.length - zu.length, wochen: new Set(w).size,
      ziel: zu.length ? zu.filter(z => z.art === "ziel").length / zu.length : null,
      stop: zu.length ? zu.filter(z => z.art === "stop").length / zu.length : null,
      zielVergleich: mitV.length ? mittel(mitV.map(z => z.vZiel)) : null,
      r: mittel(Z.map(z => z.r)), rVergleich: mittel(Z.map(z => z.vr)), vorteil: mittel(d), bereich: bereich(d, w) };
  };
  return { ...zahl, von: plaene.length ? datum(Math.min(...plaene.map(p => p.am))) : null,
    alle: gruppe(zeilen), hoch: gruppe(zeilen.filter(z => z.punkte >= 80)), niedrig: gruppe(zeilen.filter(z => z.punkte < 80)), punkte: punkteUnterschied(zeilen), eichung: eichung(zeilen),
    letzte: zeilen.filter(z => z.art !== "offen").sort((a, b) => b.ab - a.ab).slice(0, 10)
      .map(z => ({ s: z.s, art: z.art, r: z.r, auf: datum(z.auf), ab: datum(z.ab) })) };
}

/** Rendite samt Ausschuettungen ueber n Sitzungen ab der ersten nach `am`. */
function renditeAb(k, am, n) {
  const i = k.t.findIndex(t => t > am);
  return i < 0 || i + n >= k.t.length ? null : k.a[i + n] / k.a[i] - 1;
}

/** Fasst woechentliche Unterschiede zusammen. */
function spannenUrteil(spannen, n) {
  /* Nur Zeitraeume, die sich nicht ueberschneiden, sind eigene Beobachtungen. Ein Tag
     Spielraum, weil der Lauf nicht jede Woche zur selben Stunde startet. */
  const frei = []; for (const x of spannen) if (!frei.length || x.am - frei[frei.length - 1].am >= (n * 7 / 5 - 1) * TAG) frei.push(x);
  if (!spannen.length) return null;
  const d = frei.map(x => x.d), m = mittel(d), sd = d.length > 1 ? Math.sqrt(d.reduce((s, x) => s + (x - m) ** 2, 0) / (d.length - 1)) : null;
  const t = sd > 0 ? m / (sd / Math.sqrt(d.length)) : null;
  /* Bei 26 Methoden schlaegt eine Schwelle von 2 staendig zufaellig an, deshalb 3. */
  return { spanne: mittel(spannen.map(x => x.d)), n: spannen.length, frei: frei.length, t,
    urteil: frei.length < MIN_WOCHEN ? "zu frueh" : t > 3 ? "trennt" : t < -3 ? "verkehrt" : "nicht belegt" };
}

/** Je Methode: Rendite der Titel mit "dafuer" minus der mit "dagegen", je Woche. */
function werteUrteileAus(protokolle, kurse) {
  const namen = [...new Set(protokolle.flatMap(p => p.methoden))];
  const aus = { wochen: protokolle.length, von: protokolle.length ? protokolle[0].datum : null, methoden: [] };
  for (const name of namen) {
    const zeile = { name };
    for (const [h, n] of Object.entries(HORIZONTE)) {
      const spannen = [];
      for (const p of protokolle) {
        const i = p.methoden.indexOf(name); if (i < 0) continue;
        const g = { "+": [], "-": [] };
        for (const [s, u] of Object.entries(p.titel)) {
          if (!g[u[i]] || !kurse[s]) continue;
          const r = renditeAb(kurse[s], p.am, n); if (r != null) g[u[i]].push(r);
        }
        if (g["+"].length >= 5 && g["-"].length >= 5) spannen.push({ am: p.am, d: mittel(g["+"]) - mittel(g["-"]) });
      }
      const e = spannenUrteil(spannen, n); if (e) zeile[h] = e;
    }
    aus.methoden.push(zeile);
  }
  return aus;
}

/* Konrads Regeln (berater.js) brauchen Bilanzurteile, und die gibt es nur ab Beginn des
   Protokolls. Deshalb werden seine Einordnungen hier aus Protokoll und Kursen nachgebildet. */
const GRUPPEN = {
  "Bewertung": ["KGV", "EV/EBIT", "KBV", "FCF-Rendite", "DCF", "Zyklusbereinigtes KGV", "Analystenziel"],
  "Qualität": ["Eigenkapitalrendite", "Margentrend", "Piotroski", "Altman Z", "Schulden"],
  "Wachstum": ["Umsatz p. a.", "Gewinn p. a.", "Ausschüttungsquote"],
};
/** "pruefen", "zone" oder "rest"; null ohne genug Kursgeschichte oder Bilanz. */
function konradLage(urteile, methoden, k, am, stimme) {
  const { bereite, stuetze } = require("./punkte_befund.js"), bis = k.t.findIndex(t => t + TAG / 2 > am), d = (bis < 0 ? k.t.length : bis) - 1;
  if (d < 200) return null;
  const s = Object.fromEntries(Object.entries(GRUPPEN).map(([g, namen]) => { const u = namen.map(n => urteile[methoden.indexOf(n)]), z = x => u.filter(y => y === x).length;
    return [g, stimme({ fuer: z("+"), neutral: z("0"), gegen: z("-") })]; }));
  if (s["Qualität"] == null && s["Bewertung"] == null) return null;
  const a = stuetze(k, bereite(k), d), schwach = Object.values(s).includes(-1);
  if (a.kurs < a.s200 && a.s50 < a.s200 && schwach) return "pruefen";
  return a.kurs <= a.basis * 1.035 && a.kurs > a.s200 && a.s50 > a.s200 * 0.985 && !schwach ? "zone" : "rest";
}
/** Je Einordnung: Rendite und tiefster Stand der Titel minus die aller uebrigen, je Woche. */
function werteKonradAus(protokolle, kurse, stimme) {
  const aus = { von: protokolle.length ? protokolle[0].datum : null, heute: null };
  const reihen = protokolle.map(p => ({ am: p.am, lagen: Object.entries(p.titel).filter(([s]) => kurse[s]).map(([s, u]) => [s, konradLage(u, p.methoden, kurse[s], p.am, stimme)]).filter(x => x[1]) }));
  if (reihen.length) aus.heute = Object.fromEntries(["pruefen", "zone", "rest"].map(l => [l, reihen.at(-1).lagen.filter(x => x[1] === l).length]));
  const tief = (k, am, n) => { const i = k.t.findIndex(t => t > am); return i < 0 || i + n >= k.t.length ? null : Math.min(...k.a.slice(i, i + n + 1)) / k.a[i] - 1; };
  for (const l of ["pruefen", "zone"]) {
    aus[l] = {};
    for (const [h, n] of Object.entries(HORIZONTE)) for (const [was, f] of [["rendite", renditeAb], ["tief", tief]]) {
      const sp = [];
      for (const r of reihen) {
        const w = r.lagen.map(([s, x]) => [x, f(kurse[s], r.am, n)]).filter(x => x[1] != null), A = w.filter(x => x[0] === l).map(x => x[1]), B = w.filter(x => x[0] !== l).map(x => x[1]);
        if (A.length >= 3 && B.length >= 5) sp.push({ am: r.am, d: mittel(A) - mittel(B) });
      }
      const e = spannenUrteil(sp, n); if (e) (aus[l][h] ||= {})[was] = e;
    }
  }
  return aus;
}

/** Neue Plaene nur fuer Aktien, deren letzter Plan zum Zeitpunkt der Liste beendet war. */
function neuePlaene(plaene, liste, kurse) {
  const am = liste.generated * 1000, letzter = {};
  for (const p of plaene) if (!letzter[p.s] || p.am > letzter[p.s].am) letzter[p.s] = p;
  const neu = [];
  for (const t of liste.titel || []) {
    const l = letzter[t.sym], k = kurse[t.sym];
    if (!k || !(t.kurs > 0) || !(t.ziel1 > t.einstieg_hoch)) continue;
    if (l) {
      if (l.am >= am) continue;
      const bis = k.t.findIndex(x => x + TAG / 2 > am), n = bis < 0 ? k.t.length : bis;      // nur damals fertige Kerzen
      const damals = Object.fromEntries(["t", "o", "h", "l", "c"].map(f => [f, k[f].slice(0, n)]));
      if (["offen", "wartet"].includes(spiele(l, damals).art)) continue;
    }
    neu.push({ s: t.sym, am, k: t.kurs, stop: t.stop, ein: t.einstieg_hoch, ziel: t.ziel1, p: t.punkte });
  }
  return neu;
}

module.exports = { spiele, halte, vergleich, bereich, punkteUnterschied, eichung, werteChancenAus, werteUrteileAus, werteKonradAus, konradLage, GRUPPEN, neuePlaene, renditeAb, atrVor };

/* ---------- Lauf ---------- */
async function lauf() {
  const { seite } = require("./seite.js"), S = seite(true);
  const lies = f => JSON.parse(fs.readFileSync(f, "utf8")), schlaf = ms => new Promise(r => setTimeout(r, ms));
  const korb = fs.readFileSync(path.join(__dirname, "chancen_watchlist.txt"), "utf8").split("\n").map(z => z.trim())
    .filter(z => z && !z.startsWith("#")).map(z => z.split(/\s+/)[0].toUpperCase());
  const plaene = fs.existsSync(PLAENE) ? lies(PLAENE) : [];
  const syms = [...new Set([...korb, ...plaene.map(p => p.s)])], kurse = {}; let i = 0;
  fs.mkdirSync(ORDNER, { recursive: true });
  const drei = f => Promise.all([f(), f(), f()]);
  await drei(async () => {
    while (i < syms.length) {
      const s = syms[i++];
      for (let v = 1; v <= 3; v++) {
        try {
          const c = await S.loadChart(s, "5y"), n = c.t.filter(t => t + TAG / 2 < Date.now()).length;   // laufende Sitzung weglassen
          kurse[s] = Object.fromEntries(["t", "o", "h", "l", "c", "a"].map(f => [f, c[f].slice(0, n)])); break;
        } catch (e) { if (v === 3) console.error(`  ${s}: ${e.message}`); else await schlaf(1500 * v); }
      }
      await schlaf(100);
    }
  });
  const da = Object.keys(kurse).length;
  if (da < syms.length * 2 / 3) { console.error(`Nur ${da} von ${syms.length} Kursreihen - alles bleibt, wie es ist.`); process.exit(1); }

  const listen = [];
  if (process.argv.includes("--rueckwirkend")) {
    const { execFileSync } = require("child_process");
    const git = (...a) => execFileSync("git", a, { cwd: WURZEL, maxBuffer: 1e8 }).toString();
    for (const h of git("log", "--reverse", "--format=%h", "--", "data/chancen.json").trim().split("\n")) {
      try { listen.push(JSON.parse(git("show", h + ":data/chancen.json"))); } catch (e) { console.error(`  Stand ${h} unlesbar`); }
    }
  } else listen.push(lies(path.join(WURZEL, "data", "chancen.json")));
  const vorher = plaene.length;
  for (const l of listen) if (l.generated) plaene.push(...neuePlaene(plaene, l, kurse));
  if (plaene.length > vorher) fs.writeFileSync(PLAENE, "[\n" + plaene.map(p => JSON.stringify(p)).join(",\n") + "\n]\n");

  const dateien = () => fs.readdirSync(ORDNER).filter(f => /^\d{4}-\d\d-\d\d\.json$/.test(f)).sort();
  const letzte = dateien().pop();
  if (!letzte || Date.now() - Date.parse(letzte.slice(0, 10)) >= 6.5 * TAG) {
    const titel = {}, methoden = []; let q = 0;
    await drei(async () => {
      while (q < korb.length) {
        const s = korb[q++];
        try {
          const e = await S.rdLade({ s, sec: "" }); if (e.typ !== "EQUITY") continue;
          for (const m of e.methoden) if (!methoden.includes(m.name)) methoden.push(m.name);
          titel[s] = Object.fromEntries(e.methoden.map(m => [m.name, m.urteil == null ? "." : m.urteil > 0 ? "+" : m.urteil < 0 ? "-" : "0"]));
        } catch (e) { console.error(`  Urteile ${s}: ${e.message}`); }
        await schlaf(100);
      }
    });
    if (Object.keys(titel).length >= korb.length * 2 / 3) {
      const p = { datum: datum(Date.now()), am: Date.now(), methoden, titel: Object.fromEntries(Object.entries(titel).sort().map(([s, u]) => [s, methoden.map(m => u[m] || ".").join("")])) };
      fs.writeFileSync(path.join(ORDNER, p.datum + ".json"), JSON.stringify(p).replace(/"titel":\{/, '"titel":{\n').replace(/",(?="[^"]+":"[-+0.]+")/g, '",\n') + "\n");
    } else console.error("Zu wenige Urteile - diese Woche wird beim naechsten Lauf nachgeholt.");
  }
  const protokolle = dateien().map(f => lies(path.join(ORDNER, f)));
  const bilanz = { stand: datum(Date.now()), regeln: { warten: WARTEN, halten: HALTEN, minWochen: MIN_WOCHEN, minBloecke: MIN_BLOECKE },
    chancen: werteChancenAus(plaene, kurse), urteile: werteUrteileAus(protokolle, kurse), konrad: werteKonradAus(protokolle, kurse, S.brStimme) };
  fs.writeFileSync(ZIEL, JSON.stringify(bilanz, (k, v) => typeof v === "number" ? Math.round(v * 1e4) / 1e4 : v));
  console.log(`${da} Kursreihen, ${plaene.length} Plaene (${plaene.length - vorher} neu), ${bilanz.urteile.wochen} Wochen Urteile`);
}
if (require.main === module) lauf().catch(e => { console.error(e); process.exit(1); });
