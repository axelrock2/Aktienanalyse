#!/usr/bin/env node
"use strict";
/* =====================================================================
   Taegliche Plausibilitaetspruefung

   Rechnet den Rundum-Blick fuer alle Titel der beiden Listen mit dem Programmtext
   der Seite und meldet, was nicht sein kann oder sich widerspricht. Anlass: Bei
   Autohome fehlten 95 % des Umsatzes, bei Vorzugsaktien stand ein KGV von 3,5 -
   beides fiel erst beim Nachsehen auf.

   Ergebnis 1 laesst den Lauf auf GitHub scheitern; GitHub schickt dann eine Mail.
   Geaendert wird nichts. Gepruefte Ausnahmen stehen in pruefung_bekannt.txt.
   ===================================================================== */
const fs = require("fs"), path = require("path");
const lies = f => fs.readFileSync(path.join(__dirname, f), "utf8").split("\n").map(z => z.replace(/#.*/, "").trim()).filter(Boolean);

/* Weit ausserhalb dessen, was echte Firmen zeigen: gemeldet werden Fehler, keine
   Extreme. AMDs zyklusbereinigtes KGV von 490 ist echt und bleibt still. */
const GRENZEN = {
  "KGV": [1.5, 1000], "EV/EBIT": [0.5, 1000], "KBV": [0.12, 400], "FCF-Rendite": [-60, 45], "DCF": [-99, 250], "Zyklusbereinigtes KGV": [1.5, 1500],
  "Analystenziel": [-70, 300], "Eigenkapitalrendite": [-300, 500], "Margentrend": [-50, 50], "Umsatz p. a.": [-70, 300], "Gewinn p. a.": [-95, 1000],
  "Kurs zur 200-Tage-Linie": [-85, 250], "Momentum 12-1": [-95, 900], "Schwankung": [2, 200], "Größter Rückgang": [-99.5, -2], "Beta": [-1.5, 5], "Sharpe": [-3, 4],
};
/* Anteil, um den sich SEC-Jahresabschluss und Marktquelle unterscheiden duerfen.
   Die eine rechnet ueber das Geschaeftsjahr, die andere ueber die letzten zwoelf Monate. */
const MARGE_MAX = 0.35;

function pruefeWerte(sym, werte, zahl) {
  const aus = [];
  for (const [name, [von, bis]] of Object.entries(GRENZEN)) {
    if (werte[name] == null || !/\d/.test(werte[name])) continue;      // "Verlust", "keine Nettoschuld"
    const v = zahl(werte[name]);
    if (v == null) aus.push({ sym, was: name, text: `nicht lesbar: ${werte[name]}` });
    else if (v < von || v > bis) aus.push({ sym, was: name, text: `${werte[name]} liegt ausserhalb von ${von} bis ${bis}` });
  }
  return aus;
}
function pruefeQuellen(sym, e) {
  const s = (e && e.sec) || {}, m = (e && e.markt) || {}, aus = [];
  if (!(s.revenue > 0)) return aus;
  const marge = s.netIncome / s.revenue;
  if (isFinite(marge) && marge > 1.2) aus.push({ sym, was: "Umsatz", text: `Gewinn ist das ${marge.toFixed(1)}-Fache des Umsatzes` });
  else if (isFinite(marge) && marge > 0 && m.profitMargin > 0 && Math.abs(marge - m.profitMargin) > MARGE_MAX)
    aus.push({ sym, was: "Umsatz", text: `Gewinnmarge ${(marge * 100).toFixed(0)} % laut SEC, ${(m.profitMargin * 100).toFixed(0)} % laut Marktquelle` });
  if (s.totalAssets > 0 && s.equity > s.totalAssets * 1.001) aus.push({ sym, was: "Bilanz", text: "Eigenkapital groesser als die Bilanzsumme" });
  if (s.grossProfit > s.revenue * 1.001) aus.push({ sym, was: "Umsatz", text: "Rohertrag groesser als der Umsatz" });
  return aus;
}
exports.pruefeWerte = pruefeWerte; exports.pruefeQuellen = pruefeQuellen;

async function lauf() {
  const M = require("./seite.js").seite(true);
  M.DB.rows = JSON.parse(fs.readFileSync(path.join(__dirname, "../data/tickers.json"), "utf8"));
  const daten = JSON.parse(fs.readFileSync(path.join(__dirname, "../data/fundamentals.json"), "utf8")).data;
  const titel = [...new Set([...lies("chancen_watchlist.txt"), ...lies("fundamentals_watchlist.txt")].map(z => z.split(/[\s;|]/)[0]))];
  const bekannt = new Set(lies("pruefung_bekannt.txt").map(z => z.split("|").slice(0, 2).map(x => x.trim()).join("|")));
  const funde = [], fehlt = [];
  let i = 0;
  await Promise.all(Array.from({ length: 5 }, async () => {
    while (i < titel.length) {
      const s = titel[i++];
      funde.push(...pruefeQuellen(s, daten[s]));
      for (let v = 0; ; v++) {
        try { const r = await M.rdLade({ s, n: s }); funde.push(...pruefeWerte(s, Object.fromEntries(r.methoden.map(m => [m.name, m.wert])), M.biZahl)); break; }
        catch (e) { if (v < 1) { await new Promise(f => setTimeout(f, 1500)); continue; } fehlt.push(`${s}: ${String(e.message).slice(0, 80)}`); break; }
      }
    }
  }));
  const neu = funde.filter(f => !bekannt.has(f.sym + "|" + f.was)), stumm = funde.length - neu.length;
  /* Einzelne Aussetzer der Kursquelle sind kein Datenfehler, ein breiter Ausfall schon. */
  const ausfall = fehlt.length > titel.length * 0.15;
  const zeilen = [`## Plausibilitaetspruefung: ${titel.length} Titel`, neu.length ? `**${neu.length} auffaellig**` : "Keine auffaelligen Werte.",
    ...neu.map(f => `- **${f.sym}** ${f.was}: ${f.text}`), stumm ? `\n${stumm} bekannte Ausnahme(n) uebergangen.` : "",
    fehlt.length ? `\n${fehlt.length} ohne Daten${ausfall ? " - das ist ein breiter Ausfall" : ""}:\n${fehlt.map(f => "- " + f).join("\n")}` : ""].filter(Boolean).join("\n");
  console.log(zeilen);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, zeilen + "\n");
  process.exit(neu.length || ausfall ? 1 : 0);
}
if (require.main === module) lauf().catch(e => { console.error(e); process.exit(1); });
