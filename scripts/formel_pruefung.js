#!/usr/bin/env node
/* Prueft die Rechenfunktionen aus app.js gegen Aufgaben mit bekannter Loesung.
   Jede Pruefung steht fuer einen Fehler, der bis Dezember 2026 auf der Seite war.
   Ohne Netz, ohne Browser:  node scripts/formel_pruefung.js */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const WURZEL = path.join(__dirname, "..");
const lies = f => fs.readFileSync(path.join(WURZEL, f), "utf8");

const el = () => new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => "" : el(), apply: () => el(), set: () => true });
const ctx = { console, setTimeout, clearTimeout, setInterval: () => 0, fetch: async () => { throw new Error("kein Netz"); },
  localStorage: { getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: 0 },
  document: { addEventListener() {}, querySelector: () => el(), querySelectorAll: () => [], getElementById: () => el(), createElement: () => el(), documentElement: el() },
  navigator: {}, location: { hash: "", search: "" }, URL, AbortController, Intl };
ctx.window = ctx; ctx.addEventListener = () => {}; ctx.matchMedia = () => ({ matches: false, addEventListener() {} });
vm.createContext(ctx);
for (const f of ["config.js", "app.js", "cockpit.js"]) vm.runInContext(lies(f), ctx, { filename: f });
const M = vm.runInContext("({ analyse, saZahl, computeScores, dcfAbstand, istFinanzwert, dsRisk, inWaehrung, Fundamentals, marktwertBilanz, cpCapm, cpMonatsende, cpCape, setLoad: f => { loadChart = f; } })", ctx);

let fehler = 0;
const pruef = (txt, gut) => { if (!gut) fehler++; console.log(`  ${gut ? "ok  " : "FEHL"}  ${txt}`); };
const nah = (a, b, eps = 1e-9) => a != null && Math.abs(a - b) < eps;
const TAG = 86400000;
const reihe = (c, a, meta) => ({ meta: { currency: "USD", ...meta }, t: c.map((_, i) => Date.UTC(2024, 0, 1) + i * TAG),
  c, a: a || c, o: c, h: c.map(x => x * 1.01), l: c.map(x => x * 0.99), v: c.map(() => 1e6) });

(async () => {
  console.log("Kurse und Zahlen");
  const c = Array.from({ length: 300 }, (_, i) => 100 + i * 0.1);
  const a = M.analyse(reihe(c, null, { chartPreviousClose: 50 }), null, null);
  pruef("Tagesveraenderung gegen den Vortag, nicht gegen den Beginn des Zeitraums",
    nah(a.dayChg ?? a.chg ?? a.day, c[299] / c[298] - 1));
  pruef('"-$1.2B" ist minus 1,2 Milliarden', M.saZahl("-$1.2B") === -1.2e9);
  pruef('"$3.5T", "12.5%", "1,234" und "n/a" unveraendert', M.saZahl("$3.5T") === 3.5e12 && M.saZahl("1,234") === 1234 && M.saZahl("n/a") === null);

  console.log("Zuordnung der Bilanzen");
  M.Fundamentals.data = { MRK: { sec: {} }, AAPL: { sec: {} } };
  M.Fundamentals.notierung = { "APC.DE": "AAPL" };
  pruef("MRK.DE (Merck KGaA) bekommt nicht die Bilanz von Merck & Co.", M.Fundamentals.get("MRK.DE") === null);
  pruef("APC.DE bekommt die Bilanz von Apple", M.Fundamentals.schluessel("APC.DE") === "AAPL");

  console.log("Waehrung");
  const toyota = { fx: 1 / 150, markt: { marketCap: 300e9, kursWaehrung: "USD" }, sec: { waehrung: "JPY" } };
  pruef("Marktwert Toyota in Yen", nah(M.marktwertBilanz(toyota), 45e12, 1));
  pruef("ohne Wechselkurs kein Wert", M.marktwertBilanz({ ...toyota, fx: undefined }) === null);
  M.setLoad(async s => reihe(c.map(() => s === "EUR=X" ? 0.8 : 0.5)));
  const euro = await M.inWaehrung(reihe([80, 88]), "EUR");
  pruef("80 Dollar sind bei 0,8 Euro je Dollar 64 Euro", nah(euro.c[0], 64));
  const pence = await M.inWaehrung(reihe([500, 600], null, { currency: "GBp" }), "USD");
  pruef("500 Pence sind bei 0,5 Pfund je Dollar 10 Dollar", nah(pence.c[0], 10));

  console.log("Altman Z");
  const bilanz = { waehrung: "USD", totalAssets: 1000, totalLiabilities: 500, currentAssets: 400, currentLiabilities: 200,
    retainedEarnings: 300, ebit: 100, revenue: 900, equity: 500 };
  const mitSic = (sic, extra) => M.computeScores({ sec: { ...bilanz, sic, ...extra }, markt: { marketCap: 1500, kursWaehrung: "USD" } });
  pruef("Industrie: Z = 1,2·0,2 + 1,4·0,3 + 3,3·0,1 + 0,6·3 + 0,9 = 3,69", nah(mitSic("3711").altmanZ, 3.69, 1e-6));
  pruef("Dienstleister: Z″ = 6,56·0,2 + 3,26·0,3 + 6,72·0,1 + 1,05·1 = 4,012", nah(mitSic("7372").altmanZ, 4.012, 1e-6));
  pruef("Bank: kein Z", mitSic("6021").altmanZ == null);
  pruef("fehlt ein Glied, gibt es keinen Wert", mitSic("7372", { retainedEarnings: undefined }).altmanZ == null);

  console.log("Piotroski");
  const ser = (x, y, z) => ({ 2025: x, 2024: y, 2023: z });
  const pio = M.computeScores({ sec: { ...bilanz, sic: "7372", _series: {
    netIncome: ser(100, 80, 70), cashFlowOps: ser(150, 100, 90), totalAssets: ser(1000, 950, 900), revenue: ser(900, 800, 700),
    grossProfit: { 2009: 50, 2008: 10 }, longTermDebt: ser(100, 120, 130), currentAssets: ser(400, 300, 200),
    currentLiabilities: ser(200, 200, 200), sharesOutstanding: ser(10, 10, 10) } } });
  pruef("Bruttogewinn von 2009 wird nicht mit Umsatz von 2025 verglichen (8 statt 9 Kriterien)", pio.piotroskiMax === 8);

  console.log("DCF");
  const je = {}; for (let w = 10; w <= 32; w++) je[(w / 2).toFixed(1)] = { je_anteil: 1000 / (w / 2) };
  const firma = { sec: { waehrung: "USD", longTermDebt: 0 }, markt: { marketCap: 100e6, kursWaehrung: "USD" },
    dcf: { je_wacc: je, anteile_mio: 1, beta: 1, wachstum_phase1: 5, wachstum_phase2: 3, terminal_wachstum: 2 } };
  const d = M.dcfAbstand(firma, 0.045);
  pruef("Zins 4,5 % + Beta 1 · 5,5 % = WACC 10 %, Modellwert gleich Marktwert", nah(d.wacc, 0.1) && nah(d.abstand, 0, 1e-6));
  pruef("ohne passenden Zins kein Ergebnis, sondern ein Grund", !!M.dcfAbstand(firma, null).grund);
  pruef("Spanne umschliesst den Wert", d.tief < d.abstand && d.hoch > d.abstand);

  console.log("Rendite und Risiko");
  let s = 7; const w = () => (s = (s * 16807) % 2147483647) / 2147483647 - 0.5;
  const kurs = [100], ber = [80]; for (let i = 1; i < 1500; i++) { const r = w() * 0.02; kurs.push(kurs[i - 1] * (1 + r)); ber.push(ber[i - 1] * (1 + r + 0.0001)); }
  const titel = reihe(kurs, ber), markt = reihe(kurs);
  const cm = M.cpCapm(titel, markt, 0.03);
  pruef("Ausschuettungen erscheinen als Alpha gegen einen Index ohne sie", cm.alphaJahr > 0.015 && nah(cm.beta, 1, 0.02));
  const heute = Date.UTC(2026, 11, 29);
  pruef("der laufende Monat zaehlt nicht", ![...M.cpMonatsende([heute - 40 * TAG, heute], [1, 2], heute).keys()].includes("2026-12"));
  const rk = M.dsRisk(titel, 0.03, null, null);
  pruef("CVaR ist mindestens so schlecht wie VaR", rk.cvar95 <= rk.var95 && rk.var95 < 0);

  console.log(fehler ? `\n${fehler} Pruefung(en) fehlgeschlagen.` : "\nAlle Pruefungen bestanden.");
  process.exit(fehler ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
