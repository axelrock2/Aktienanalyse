#!/usr/bin/env node
/* Prueft die Rechenfunktionen aus app.js gegen Aufgaben mit bekannter Loesung.
   Jede Pruefung steht fuer einen Fehler, der bis Dezember 2026 auf der Seite war.
   Ohne Netz, ohne Browser:  node scripts/formel_pruefung.js */
"use strict";
const M = require("./seite.js").seite();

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

  console.log("Rundum-Blick");
  const ts = (typ, werte, waehrung = "EUR") => ({ meta: { type: [typ] }, [typ]: werte.map(([d, v]) => ({ asOfDate: d, currencyCode: waehrung, reportedValue: { raw: v } })) });
  const roh = zusatz => ({ timeseries: { result: [ts("annualTotalAssets", [["2024-12-31", 900], ["2025-12-31", 1000]]), ts("annualStockholdersEquity", [["2025-12-31", 500]]),
    ts("annualCurrentAssets", [["2025-12-31", 400]]), ts("annualOrdinarySharesNumber", [["2025-12-31", 100]]), ts("annualNetIncome", [["2025-12-31", 80]]),
    ts("annualEBIT", [["2025-12-31", 90]]), ts("annualReconciledDepreciation", [["2025-12-31", 10]]), ts("annualTotalDebt", [["2025-12-31", 200]]), ts("annualCashAndCashEquivalents", [["2025-12-31", 200]]), ...zusatz] } });
  const evb = v => ts("trailingEnterprisesValueEBITDARatio", [["2026-11-20", v]]);
  const b1 = M.leseBilanz(roh([evb(12)]));
  pruef("Boersenwert = Aktien mal Kurs, wenn EV/EBITDA ihn bestaetigt", M.rdBoersenwert(b1, 12, 1) === 1200);
  pruef("KGV 1.200 / 80 = 15", nah(M.rdKennzahlen(b1, 12, "EUR", 1).trailingPE, 15));
  pruef("Hinterlegungsschein ueber sechs Aktien wird erkannt und verworfen", M.rdBoersenwert(b1, 72, 1) === null);
  pruef("auch bei Verlust pruefbar (EBITDA und EV/EBITDA negativ)", M.rdBoersenwert(M.leseBilanz(roh([ts("annualEBIT", [["2025-12-31", -110]]), evb(-12)])), 12, 1) === 1200);
  pruef("Kurs in Pence, Bilanz in Pfund", nah(M.rdKennzahlen(b1, 1200, "GBp", 100).trailingPE, 15));
  pruef("Stichtag 2. Januar zaehlt zum Vorjahr", M.leseBilanz(roh([ts("annualOperatingRevenue", [["2026-01-02", 5]])])).reihen.revenue[2025] === 5);
  pruef("KGV 10 guenstig, 20 neutral, 40 teuer, ohne Wert kein Urteil",
    [10, 20, 40, null].map(v => M.rdUrteil("kgv", v)).join() === "1,0,-1,");
  pruef("Rueckgang um 60 % spricht dagegen, um 10 % dafuer", M.rdUrteil("dd", -0.6) === -1 && M.rdUrteil("dd", -0.1) === 1);
  const lang = reihe(Array.from({ length: 1300 }, (_, i) => 100 * Math.exp(i * 0.0004 + 0.02 * Math.sin(i / 9))), null);
  const btc = M.rundum({ lang, bench: lang, eintrag: null, fund: null, rf: 0.03, rfBilanz: null, typ: "CRYPTOCURRENCY" });
  pruef("Krypto: nur Trend und Risiko, keine Bilanzkennzahlen", Object.keys(btc.gruppen).join() === "Trend,Risiko");
  const verlust = M.rundum({ lang, bench: lang, eintrag: null, fund: { verlust: true }, rf: 0.03, rfBilanz: null, typ: "EQUITY" }).methoden[0];
  pruef("Verlust ergibt kein KGV, sondern das Wort Verlust", verlust.wert === "Verlust" && verlust.urteil === -1);
  const f = M.rdFonds(lang, lang);
  pruef("Fonds gleich Weltindex: Abweichung 0, Gleichlauf 1", nah(f.abweichung, 0) && nah(f.korr, 1) && f.r5 === null);

  console.log("Aktualisieren");
  let laeuft = true; try { await M.doRefresh(false); await M.doRefresh(true); } catch (e) { laeuft = false; console.log("       " + e.message); }
  pruef("beide Arten laufen durch (im Dezember 2026 brach der Knopf mit einem Fehler ab)", laeuft);

  console.log("Kursmarken");
  pruef("deutsche Zahlen", M.mkZahl("1.234,50") === 1234.5 && M.mkZahl("200") === 200 && M.mkZahl("12.5") === 12.5 && M.mkZahl("abc") === null && M.mkZahl("1.234", 1100) === 1234 && M.mkZahl("1.234", 1.1) === 1.234);
  { const t = { s: "TEST", n: "Test" }, z = { entryLow: 90, entryHigh: 95, stop: 85, t1: null, t2: null };
    M.Marken.setze("TEST", { art: "kurs", p: 110, auf: true }); M.Marken.setze("TEST", { art: "zone" });
    pruef("dazwischen bleibt es still", M.mkPruefe(t, { price: 105, zones: z }, "EUR").length === 0);
    pruef("Kurs erreicht", M.mkPruefe(t, { price: 110, zones: z }, "EUR").length === 1);
    pruef("nur einmal gemeldet", M.mkPruefe(t, { price: 112, zones: z }, "EUR").length === 0);
    pruef("Einstiegszone erreicht", M.mkPruefe(t, { price: 95, zones: z }, "EUR").length === 1);
    pruef("Zone auch ohne Ziel auf der Karte", M.cardZone({ price: 100, zones: z }).includes("kein Widerstand"));
    pruef("Band ohne Ziel hat keine kaputten Zahlen", !/NaN|Infinity|null/.test(M.buildZoneBand({ price: 100, zones: z }, "EUR"))); }

  console.log("Depot");
  { const st = M.depotStats([{ value: 110, costConv: 50, tag: .1 }, { value: 90, costConv: 100, tag: -.1 }, { value: 100, costConv: 100, tag: null }]);
    pruef("Tagesbewegung gegen den Vortageswert, Titel ohne Kurs zaehlt nicht mit", Math.abs(st.tag) < 1e-9 && st.pl === 50);
    pruef("ein Titel: +10 % auf 110 sind 10", Math.abs(M.depotStats([{ value: 110, costConv: 50, tag: .1 }]).tag - 10) < 1e-9);
    pruef("ohne Tageswerte keine Null vorgetaeuscht", M.depotStats([{ value: 1, costConv: 1, tag: null }]).tag === null); }

  console.log("Schnellsuche");
  { M.DB.rows = JSON.parse(require("fs").readFileSync(require("path").join(__dirname, "..", "data", "tickers.json"), "utf8"));
    M.DB.norm = M.DB.rows.map(r => M.suchNorm(r[0] + " " + r[1])); M.DB.ready = true;
    for (const [q, soll] of [["siemens", "SIE.DE"], ["apple", "AAPL"], ["nestlé", "NESN.SW"], ["allianz", "ALV.DE"], ["toyota", "7203.T"], ["sap", "SAP"], ["msci world core", "EUNL.DE"], ["volkswagen", "VOW3.DE"]]) {
      const l = M.localSearch(q).map(r => r.s); pruef(`"${q}" zeigt ${soll} unter den ersten drei (${l.slice(0, 3).join(", ")})`, l.slice(0, 3).includes(soll)); }
    const t = Date.now(); for (const q of ["a", "de", "bank of", "siemens"]) M.localSearch(q); pruef(`schnell genug (${Date.now() - t} ms fuer vier)`, Date.now() - t < 1500);
    pruef("Laender und Branchen deutsch, Unbekanntes bleibt", M.dt("Germany") === "Deutschland" && M.dt("Water Utilities") === "Wasserversorger" && M.dt("Xtrackers") === "Xtrackers");
    for (const q of ["lvmh", "shell", "msci world", "deutsche bank", "munchener", "ishares world", "bmw"]) console.log("       ", q, "->", M.localSearch(q, 5).map(r => r.s).join(" ")); }

  console.log("Themensuche");
  const idx = M.suBaue([["A", "Alpha Cooling", "Germany", "Machinery", "M", "liquid cooling data center"], ["B", "Beta Bank", "Germany", "Banks", "L", "deposits loans"],
    ["C", "Gamma Inc.", "China", "Machinery", "M", "liquid cooling racks"], ["D", "Cooling ETF", "", "Tech", "ETF", "data center"], ["A2", "Alpha Cooling AG", "Germany", "Machinery", "M", "liquid"]]);
  const such = p => M.suFinde(idx, { begriffe: ["liquid cooling"], ...p }).map(([i]) => idx.zeilen[i][0]).join();
  pruef("findet nach Inhalt, Zweitnotierung faellt weg", such({}) === "A,C,D");
  pruef("Landfilter, Ausschluss und Art wirken", such({ laender: ["Germany"], arten: ["AKTIE"] }) === "A" && such({ ausschluss: ["data center"] }) === "A2,C" && such({ arten: ["ETF"] }) === "D");
  const o = q => M.suOhneModell(q);
  pruef('"Wer profitiert" loest nicht das Thema Tiere aus', !o("Wer profitiert davon").begriffe.includes("pet"));
  pruef('"außerhalb Chinas" schliesst China aus, statt es zu suchen', o("Seltene Erden außerhalb Chinas").laender.length === 0 && o("Seltene Erden außerhalb Chinas").ohneLand.includes("China"));
  let ab = false; try { M.suPutzePlan({ begriffe: [{ x: 1 }], arten: ["<b>"] }); } catch (e) { ab = true; }
  pruef("unbrauchbare Modellantwort wird abgewiesen", ab);

  console.log("Nischen");
  const N = JSON.parse(require("fs").readFileSync(require("path").join(__dirname, "..", "data", "nischen.json"), "utf8"));
  pruef("jede Tatsache hat Quelle, Adresse und Datum", N.nischen.every(n => n.fakten.length && n.fakten.every(x => x.q && /^https:/.test(x.u) && /^\d{4}-\d\d-\d\d$/.test(x.d))));
  pruef("jede Nische nennt Gegenargumente", N.nischen.every(n => n.dagegen.length >= 3));

  console.log(fehler ? `\n${fehler} Pruefung(en) fehlgeschlagen.` : "\nAlle Pruefungen bestanden.");
  process.exit(fehler ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
