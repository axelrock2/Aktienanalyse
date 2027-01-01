"use strict";
/* Laedt den Programmtext der Seite in Node: fuer Pruefungen (ohne Netz) und fuer
   Datenlaeufe (mit Netz, ohne Zwischenwege). */
const fs = require("fs"), path = require("path"), vm = require("vm");
const WURZEL = path.join(__dirname, "..");
const lies = f => fs.readFileSync(path.join(WURZEL, f), "utf8");

/* In Stuecken wie aus dem Netz, damit auch der Ladeverlauf pruefbar ist. */
const haeppchen = b => new ReadableStream({ start(c) { for (let i = 0; i < b.length; i += 65536) c.enqueue(new Uint8Array(b.subarray(i, i + 65536))); c.close(); } });

exports.seite = (netz = false) => {
  const el = () => new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => "" : el(), apply: () => el(), set: () => true });
  const speicher = () => { const m = new Map(); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), key: () => null, length: 0 }; };
  const ctx = { console, setTimeout, clearTimeout, setInterval: () => 0, clearInterval, TextDecoder, AbortController, URL, Intl,
    localStorage: speicher(), sessionStorage: speicher(),
    fetch: async (u, o) => {
      if (!/^https?:/.test(u)) return new Response(haeppchen(Buffer.from(lies(String(u).split("?")[0]))));
      if (!netz) throw new Error("kein Netz");
      return fetch(u, { ...o, headers: { "User-Agent": "Mozilla/5.0" } });
    },
    document: { addEventListener() {}, querySelector: () => el(), querySelectorAll: () => [], getElementById: () => el(), createElement: () => el(), documentElement: el() },
    navigator: {}, location: { hash: "", search: "" }, addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }) };
  ctx.window = ctx;
  vm.createContext(ctx);
  for (const f of ["config.js", "fortschritt.js", "deutsch.js", "treffer.js", "kosten.js", "app.js", "marken.js", "depot.js", "depotkauf.js", "sicherung.js", "cockpit.js", "rundum.js", "bilanz.js", "buehne.js", "tagesblick.js", "valuation.js", "nischen.js", "suche.js", "depotbild.js", "berater.js", "stress.js", "vortrag.js", "ansicht.js"]) vm.runInContext(lies(f), ctx, { filename: f });
  vm.runInContext(`KURS_QUELLE = "";`, ctx);          // Datenlaeufe holen immer selbst
  if (netz) vm.runInContext(`fetchDurch = async (url, { alsText, validate } = {}) => {
      const r = await fetch(url); if (!r.ok) throw new Error("HTTP " + r.status);
      const d = alsText ? await r.text() : await r.json();
      if (validate && !validate(d)) throw new Error("Unerwartetes Format"); return d; };`, ctx);
  return vm.runInContext(`({ VT_EIGEN, vtEigene, vtText, vtSprich, vtSaetze, vtName, vtNamen, vtDeckel, vtSchwankung, vtStimmen, vtRund, stPhase, stLauf, stReihe, stDauer, spanneSeit, koPlan, koErtrag, koPruefe, koFix, koEuro, brStimme, brBelege, brPosition, brDepot, brVorauswahl, brAuswahl, brZusammen, brHtml, brDepotMonate, biZahl, biZeile, biKomma, biAbgleich, biVereine, biRechne, biFinde, biVorhaben, biFehlend, biZuschnitt, wertpapierArt, stilleTage, stilleTageHinweis, analyse, computeScores, dcfAbstand, dcfGesamt, wachstumImKurs, wachstumEinordnung, dcfImKursText, dcfBasisText, istFinanzwert, dsRisk, inWaehrung, Fundamentals, marktwertBilanz, cpCapm, cpAlphaBereich, cpAlphaNotiz, cpMonatsende, cpCape,
    loadChart: (...a) => loadChart(...a), setLoad: f => { loadChart = f; },
    siAbdruck, siLage, dpSumme, dpPlanTag, dpPlanKaeufe, dpJahresrendite, dpKaeufeSauber, dpKaeufePruefe, dpPlanNachtrag, Depot, tbKurs, tbTermine, tbInTagen, Termine, packeAus, kursSchnitt, KursDatei, setQuelle: q => { KURS_QUELLE = q; KursDatei.prom = null; }, fxFetchPair, AK_CONFIG, fxBase: (...a) => fxBase(...a), stand, standZahl, ladeJson, bhReihen, bhSatz, bhPlaetze, bhKurz, leseBilanz, bilanzHtml, biBefund, biTrefferSatz, biEichung, biPunkteStudie, trefferChance, rdKennzahlen, rdEintrag, rdBoersenwert, rdUrteil, rundum, rdFonds, rdLade, doRefresh, depotStats, depotSeries, DB,
    cpVola, cpPaare, cpPortfolio, cpFaktorRegression, cpFensterRendite, cpMomentum, cpRisiko, cpRegionWahl, cpKurzzins, cpZinsIm, cpRfFuer, cpMonate, boersenTag, renditeZwischen,
    schuldenBilanz, betaBlume, rsi14, dsBoll, vxCollect, buildValuationWorkbook, suchNorm, localSearch, dt, Marken, mkPruefe, mkZahl, cardZone, buildZoneBand, suBaue, suFinde, suOhneModell, suPutzePlan })`, ctx);
};
