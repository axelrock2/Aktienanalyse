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

  console.log("Depot aus Bildschirmfoto");
  pruef("Zahlen in deutscher und englischer Schreibweise", [["1.284,37 €", 1284.37], ["$1,284.37", 1284.37], ["−8,41 %", -8.41], ["61,482 Stück", 61.482], ["12.5", 12.5], ["1.234.567", 1234567], ["1.234", 1234], ["0,5", 0.5]].every(([t, v]) => M.biZahl(t) === v)
    && M.biZahl("1.234", false) === 1.234 && M.biZahl("1,234", false) === 1234 && M.biZahl("–") === null && M.biKomma([{ wert: "1,284.37" }]) === false);
  const zeile = (o, k = true) => M.biZeile({ name: "SAP", stueck: null, wert: "1.200,00 €", prozent: "+20,00 %", gewinn: null, richtung: "plus", ...o }, k);
  pruef("Vorzeichen aus Pfeil oder Farbe, Widerspruch wird fraglich", zeile({ prozent: "▼ 28,33 %", richtung: "minus" }).pct === -0.2833 && zeile({ prozent: "28,33 %", richtung: "minus" }).pct === -0.2833
    && zeile({ prozent: "-5,00 %", richtung: "plus" }).fraglich.has("pct") && zeile({ prozent: "5,00 %", richtung: "unklar" }).fraglich.has("pct") && zeile({ prozent: "null" }).pct === null);
  const r1 = M.biRechne(zeile({}), 100), r2 = M.biRechne(zeile({ stueck: "10" }), 121);
  pruef("Einstand = Wert / (1 + Veraenderung), Anteile aus Wert / Kurs", r1.shares === 12 && r1.geschaetzt && nah(r1.avgEur, 1000 / 12, 1e-5) && r2.shares === 10 && r2.avgEur === 100 && !r2.hinweise.length);
  pruef("Falscher Titel faellt am Kurs auf, falsche Prozentzahl am Gewinn", M.biRechne(zeile({ stueck: "10" }), 160).hinweise.includes("kurs") && M.biRechne(zeile({ gewinn: "+200,00 €" }), 100).hinweise.length === 0 && M.biRechne(zeile({ gewinn: "+260,00 €" }), 100).hinweise.includes("widerspruch"));
  pruef("Dollarbetraege werden umgerechnet, Totalverlust und fehlende Angaben geben keinen Einstand", nah(M.biRechne(zeile({}), 100, 0.9).shares, 10.8, 1e-9) && M.biRechne(zeile({ prozent: "-100,00 %", richtung: "minus" }), 100).avgEur === null && M.biRechne(zeile({ prozent: null }), 100).avgEur === null);
  const paar = M.biAbgleich([zeile({ prozent: "+26,33 %" }), zeile({ name: "Tesla" })], [zeile({ prozent: "+28,33 %" }), zeile({ name: "Tesla" }), zeile({ name: "BASF" })]);
  pruef("Zwei Durchgaenge: Abweichung und einzelne Zeile werden markiert", paar.length === 3 && paar[0].fraglich.has("pct") && paar[1].fraglich.size === 0 && paar[2].fraglich.has("zeile"));
  pruef("Ueberlappende Bilder: die vollstaendige Zeile gewinnt", (v => v.length === 2 && v[0].pct === 0.2)(M.biVereine([[zeile({ prozent: null })], [zeile({}), zeile({ name: "Tesla" })]])));
  pruef("Lange Bilder werden mit Ueberlappung geteilt, kurze nicht", M.biZuschnitt(1179, 2556).length === 1 && (t => t.length > 2 && t.every((x, i) => !i || x.y < t[i - 1].y + t[i - 1].h) && t.at(-1).y + t.at(-1).h === 9000)(M.biZuschnitt(1179, 9000)));
  M.DB.rows = JSON.parse(require("fs").readFileSync(require("path").join(__dirname, "../data/tickers.json"), "utf8"));
  const fi = n => { const f = M.biFinde(n); return (f.sicher ? "" : "?") + (f.kand[0] ? f.kand[0].item.s : ""); };
  pruef("Zusaetze der Apps: ADR, einzige Gattung, China A, zwei Gattungen, Fonds wie Aktie",
    [["Sanofi (ADR)", "SNY"], ["Visa (A)", "V"], ["MSCI China A USD (Acc) iShares", "36BZ.DE"], ["Uniswap", "UNI7083-EUR"], ["Apollo", "?APO"]].every(([n, s]) => fi(n) === s) && fi("EQT")[0] === "?" && fi("Under Armour").startsWith("?UA"),
    ["Sanofi (ADR)", "Visa (A)", "MSCI China A USD (Acc) iShares", "Uniswap", "Apollo", "EQT", "Under Armour"].map(fi).join(" "));
  pruef("Namen aus Broker-Apps finden das richtige Papier", [["Core MSCI World USD (Acc)", "EUNL.DE"], ["Vanguard FTSE All-World (Acc)", "VWCE.DE"], ["FTSE All-World USD (Dist)", "?VGWL.DE"], ["FTSE All-World USD (Acc)", "?VWCE.DE"], ["Siemens", "SIE.DE"], ["Mastercard", "MA"], ["Münchener Rück", "MUV2.DE"], ["Rheinmetall", "RHM.DE"], ["Volkswagen AG Vz.", "VOW3.DE"], ["Hermès", "RMS.PA"], ["Apple Inc.", "AAPL"], ["Bitcoin", "BTC-EUR"], ["AMD", "AMD"]].every(([n, s]) => fi(n) === s));
  pruef("Mehrdeutige und unbekannte Namen gelten nie als sicher", ["MSCI World", "S&P 500 USD (Dist)", "Quatschfirma XYZ", ""].every(n => !M.biFinde(n).sicher));
  pruef("Vorhandene Position: gleich, neuer Stand oder neu", M.biVorhaben({ shares: 10.1, geschaetzt: true, avgEur: 5 }, { shares: 10, avgEur: 5 }) === "gleich" && M.biVorhaben({ shares: 15, geschaetzt: true, avgEur: 5 }, { shares: 10, avgEur: 5 }) === "neuer stand" && M.biVorhaben({}, undefined) === "neu");
  { const dep = [["a", "SAP.DE", "SAP SE"], ["b", "TSLA", "Tesla, Inc."], ["c", "GOOGL", "Alphabet Inc. Class A"], ["d", "GOOG", "Alphabet Inc. Class C"], ["e", "SAP.DE", "SAP SE"]].map(([id, sym, n]) => ({ id, sym, n, shares: 1 }));
    const z = (s, n, sicher = true, kand = []) => ({ name: n, item: s ? { s, n } : null, sicher, kand: kand.map(([s, n]) => ({ item: { s, n }, punkte: 0.7 })) });
    const ids = zeilen => M.biFehlend(zeilen, dep).map(f => f.p.id + (f.vielleicht ? "?" : "")).join();
    pruef("Nicht auf dem Bild: fehlende Positionen, andere Boerse und doppelte Eintraege gelten als da", ids([z("SAP", "SAP SE"), z("GOOGL", "Alphabet Inc. Class A")]) === "b,d" && ids([]) === "a,b,c,d,e", ids([z("SAP", "SAP SE"), z("GOOGL", "Alphabet Inc. Class A")]));
    pruef("Nicht auf dem Bild: eine unklare Zeile wird als moeglicher Treffer genannt, eine sichere nicht", ids([z("SAP.DE", "SAP SE"), z("GOOGL", "A"), z("GOOG", "C"), z(null, "Tesl", false, [["TSLA", "Tesla, Inc."]])]) === "b?"
      && ids([z("SAP.DE", "SAP SE"), z("GOOGL", "A"), z("GOOG", "C"), z("BMW.DE", "BMW", true, [["TSLA", "Tesla, Inc."]])]) === "b"); }

  console.log("Taegliche Plausibilitaetspruefung");
  const pw = require("./pruefe_werte.js");
  pruef("Fehlender Teilumsatz und widerspruechliche Margen werden gemeldet, uebliche Abweichungen nicht", pw.pruefeQuellen("X", { sec: { revenue: 330, netIncome: 1440, grossProfit: 4600 }, markt: { profitMargin: 0.14 } }).length === 2
    && pw.pruefeQuellen("X", { sec: { revenue: 100, netIncome: 60 }, markt: { profitMargin: 0.1 } }).length === 1 && pw.pruefeQuellen("X", { sec: { revenue: 100, netIncome: 28 }, markt: { profitMargin: 0.036 } }).length === 0);
  pruef("Unmoegliche Werte werden gemeldet, Extreme und Worte nicht", pw.pruefeWerte("X", { KGV: "0,4", "Umsatz p. a.": "781,7 %" }, M.biZahl).length === 2 && pw.pruefeWerte("X", { KGV: "Verlust", "Zyklusbereinigtes KGV": "490,5", "Eigenkapitalrendite": "231,4 %" }, M.biZahl).length === 0);

  console.log("Art des Wertpapiers");
  const art = M.wertpapierArt;
  pruef("Vorzugsaktien am Kuerzel oder Namen erkannt", ["FRT-PC", "FTS-PH.TO", "PUK-P"].every(x => art(x) === "vorzug") && art("AGNCL", "AGNC 7.75% Series G Preferred Stock") === "vorzug");
  pruef("Stammaktien, deutsche Vorzuege und ETFs bleiben unberuehrt", art("BRK-B", "Berkshire Hathaway Inc.") === null && art("BMW3.DE", "Bayerische Motoren Werke AG Pref") === null && art("PFF", "iShares Preferred Stock ETF") === null && art("3462.T", "Nomura Real Estate Master Fund, Inc.") === null);
  pruef("Fonds, Anleihe und Optionsschein erkannt", art("CSQ", "Calamos Strategic Total Return Fund") === "fonds" && art("BNJ", "Brookfield Finance Inc. 4.50% Perpetual Subordinated Notes") === "anleihe" && art("ROIVW", "Roivant Sciences Ltd. Warrant") === "optionsschein");

  console.log("Selten gehandelt");
  const steht = jeder => reihe(Array.from({ length: 300 }, (_, i) => 100 + (i % jeder ? i : i - 1)));
  pruef("jeder fuenfte Tag ohne Aenderung wird gezaehlt und gemeldet", nah(M.stilleTage(steht(5)).anteil, 0.2, 0.01) && /Selten gehandelt/.test(M.stilleTageHinweis(steht(5))));
  pruef("jeder zwanzigste Tag loest keinen Hinweis aus", M.stilleTage(steht(20)).tage > 5 && M.stilleTageHinweis(steht(20)) === "");
  pruef("Schwelle in Seite und Chancenliste gleich", Number(/SELTEN_AB = ([0-9.]+)/.exec(require("fs").readFileSync(require("path").join(__dirname, "chancen_core.py"), "utf8"))[1]) === M.AK_CONFIG.handel.seltenAb);

  console.log("Altman Z");
  const bilanz = { waehrung: "USD", totalAssets: 1000, totalLiabilities: 500, currentAssets: 400, currentLiabilities: 200,
    retainedEarnings: 300, ebit: 100, revenue: 900, equity: 500 };
  const mitSic = (sic, extra) => M.computeScores({ sec: { ...bilanz, sic, ...extra }, markt: { marketCap: 1500, kursWaehrung: "USD" } });
  pruef("Industrie: Z = 1,2·0,2 + 1,4·0,3 + 3,3·0,1 + 0,6·3 + 0,9 = 3,69", nah(mitSic("3711").altmanZ, 3.69, 1e-6));
  pruef("Dienstleister: Z″ = 6,56·0,2 + 3,26·0,3 + 6,72·0,1 + 1,05·1 = 4,012", nah(mitSic("7372").altmanZ, 4.012, 1e-6));
  /* Altman (2000), Tabelle 1: Gruppenmittel der Stichprobe von 1968. Er nennt als
     mittleres Z −0,29 und +5,02; aus den gerundeten Mitteln folgt −0,26 und 4,89. */
  const altman = x => M.computeScores({ fx: 1, markt: { marketCap: x[3] * 100, kursWaehrung: "USD" }, sec: { waehrung: "USD", sic: "3500",
    totalAssets: 100, totalLiabilities: 100, currentAssets: 100, currentLiabilities: 100 - x[0] * 100, retainedEarnings: x[1] * 100, ebit: x[2] * 100, revenue: x[4] * 100 } });
  const pleite = altman([-0.061, -0.626, -0.318, 0.401, 1.5]), gesund = altman([0.414, 0.355, 0.154, 2.477, 1.9]);
  pruef("Altmans eigene Stichprobe: insolvente Firmen kritisch, gesunde sicher",
    nah(pleite.altmanZ, -0.2584, 1e-3) && pleite.altmanZone === "kritisch" && nah(gesund.altmanZ, 4.888, 1e-3) && gesund.altmanZone === "sicher");
  pruef("Bank: kein Z", mitSic("6021").altmanZ == null);
  pruef("fehlt ein Glied, gibt es keinen Wert", mitSic("7372", { retainedEarnings: undefined }).altmanZ == null);

  console.log("Piotroski");
  const ser = (x, y, z) => ({ 2025: x, 2024: y, 2023: z });
  const pio = M.computeScores({ sec: { ...bilanz, sic: "7372", _series: {
    netIncome: ser(100, 80, 70), cashFlowOps: ser(150, 100, 90), totalAssets: ser(1000, 950, 900), revenue: ser(900, 800, 700),
    grossProfit: { 2009: 50, 2008: 10 }, longTermDebt: ser(100, 120, 130), currentAssets: ser(400, 300, 200),
    currentLiabilities: ser(200, 200, 200), sharesOutstanding: ser(10, 10, 10) } } });
  pruef("Bruttogewinn von 2009 wird nicht mit Umsatz von 2025 verglichen (8 statt 9 Kriterien)", pio.piotroskiMax === 8);

  { const mitSchuld = s => M.computeScores({ sec: { ...bilanz, sic: "7372", _series: { netIncome: ser(100, 80, 70), cashFlowOps: ser(150, 100, 90), totalAssets: ser(1000, 500, 900),
      revenue: ser(900, 800, 700), currentAssets: ser(400, 300, 200), currentLiabilities: ser(200, 200, 200), sharesOutstanding: ser(10, 10, 10), longTermDebt: s } } }).piotroski;
    const ohne = mitSchuld(undefined);
    pruef("schuldenfrei gilt als bestanden", mitSchuld(ser(0, 0, 0)) === ohne + 1);
    /* 100/750 gegen 90/700: auf Jahresende gerechnet (100/1000 gegen 90/500) saehe es wie ein Abbau aus. */
    pruef("Verschuldung auf die mittlere Bilanzsumme bezogen", mitSchuld(ser(100, 90, 90)) === ohne); }

  console.log("DCF");
  const je = {}; for (let w = 10; w <= 32; w++) je[(w / 2).toFixed(1)] = { je_anteil: 1000 / (w / 2) };
  const firma = { sec: { waehrung: "USD", longTermDebt: 0 }, markt: { marketCap: 100e6, kursWaehrung: "USD" },
    dcf: { je_wacc: je, anteile_mio: 1, beta: 1, wachstum_phase1: 5, wachstum_phase2: 3, terminal_wachstum: 2 } };
  const d = M.dcfAbstand(firma, 0.045);
  pruef("Zins 4,5 % + Beta 1 · 5,5 % = WACC 10 %, Modellwert gleich Marktwert", nah(d.wacc, 0.1) && nah(d.abstand, 0, 1e-6));
  pruef("ohne passenden Zins kein Ergebnis, sondern ein Grund", !!M.dcfAbstand(firma, null).grund);
  pruef("Dreijahresschnitt wird genannt, sonst das letzte Jahr", /Dreijahresschnitt.*25 %/.test(M.dcfBasisText({ basisJahre: 3, basisAnstieg: 0.25 })) && /letzte Geschäftsjahr/.test(M.dcfBasisText(d)));
  pruef("Verguetung in Aktien: genannt, wenn abgezogen; als fehlend benannt, wenn nicht gemeldet",
    /Vergütung in Aktien, zuletzt 24 %/.test(M.dcfBasisText({ basisJahre: 1, verguetung: 0.24 })) && /nicht gemeldet/.test(M.dcfBasisText({ basisJahre: 1, verguetungFehlt: true })) && !/Vergütung/.test(M.dcfBasisText({ basisJahre: 1 })));
  pruef("Spanne umschliesst den Wert", d.tief < d.abstand && d.hoch > d.abstand);
  { const roh = JSON.parse(require("fs").readFileSync(require("path").join(__dirname, "../data/fundamentals.json"), "utf8"));
    const T = roh.tickers || roh.titel || roh.data;
    let n = 0, groesste = 0, geloest = 0, rest = 0, falsch = [];
    for (const [s, e] of Object.entries(T)) {
      const x = e.dcf; if (!x || !x.je_wacc || !(x.basis_fcf_mio > 0)) continue;
      for (const [w, v] of Object.entries(x.je_wacc)) {
        const ev = M.dcfGesamt(x.basis_fcf_mio, +w / 100, x.terminal_wachstum / 100, x.wachstum_phase1 / 100, x.wachstum_phase2 / 100, x.jahre_seit_stichtag);
        const eigen = v.je_anteil * x.anteile_mio, soll = eigen + x.nettoverschuldung_mio;
        /* So viel kann allein aus den gerundeten Zahlen der Datei kommen. */
        const rundung = 0.05 / x.basis_fcf_mio + (0.05 / x.anteile_mio + 0.005 / v.je_anteil) * Math.abs(eigen / soll) + 0.05 / Math.abs(soll) + 0.0002;
        groesste = Math.max(groesste, Math.abs(ev / soll - 1) / rundung); n++;
      }
      const r = M.dcfAbstand(e, 0.045); if (!r || r.grund) continue;
      if (r.imKurs != null) {
        geloest++;
        const ev = M.dcfGesamt(x.basis_fcf_mio, r.wacc, r.gt, r.imKurs, r.imKurs, x.jahre_seit_stichtag);
        rest = Math.max(rest, Math.abs((ev - x.nettoverschuldung_mio) * 1e6 / M.marktwertBilanz(e) - 1));
      }
      if (!(r.wenigWachstum < r.abstand && r.vielWachstum > r.abstand)) falsch.push(s);
    }
    pruef(`${n} Unternehmenswerte: Seite und Datenlauf rechnen gleich (hoechstens ${groesste.toFixed(2)} der moeglichen Rundung)`, n > 500 && groesste <= 1);
    pruef(`Wachstum im Kurs eingesetzt ergibt wieder den Boersenwert (${geloest} Titel)`, geloest > 30 && rest < 1e-6);
    pruef("Wachstumsspanne umschliesst den Wert " + falsch.join(" "), !falsch.length); }
  pruef("Loesung: 7 % hinein, 7 % heraus; unerreichbares Ziel ergibt keine Zahl", nah(M.wachstumImKurs(g => 100 * (1 + g) ** 10, 100 * 1.07 ** 10), 0.07, 1e-9) && M.wachstumImKurs(g => 1 + g, 99) === null);
  pruef("Einordnung an den Raendern und dazwischen", M.wachstumEinordnung(0.03) === "mehr als 75 %" && M.wachstumEinordnung(0.14) === "10 bis 25 %" && M.wachstumEinordnung(0.129) === "10 bis 25 %" && M.wachstumEinordnung(0.3) === "weniger als 2 %");
  pruef("Schrumpfen wird als solches benannt", /um 3,0 % pro Jahr schrumpft\.$/.test(M.dcfImKursText({ imKurs: -0.03 })) && M.dcfImKursText({ imKurs: null }) === "");

  console.log("Rendite und Risiko");
  let s = 7; const w = () => (s = (s * 16807) % 2147483647) / 2147483647 - 0.5;
  const kurs = [100], ber = [80]; for (let i = 1; i < 1500; i++) { const r = w() * 0.02; kurs.push(kurs[i - 1] * (1 + r)); ber.push(ber[i - 1] * (1 + r + 0.0001)); }
  const titel = reihe(kurs, ber), markt = reihe(kurs);
  for (const x of [titel, markt]) x.t = x.t.map(t => t - 1461 * TAG);      // Kurse aus der Zukunft zaehlen nicht
  const cm = M.cpCapm(titel, markt, 0.03);
  pruef("Eigenkapitalkosten = Zins + (0,67 · Beta + 0,33) · 5,5 %", nah(cm.ekKosten, 0.03 + (0.67 * cm.beta + 0.33) * 0.055));
  { const b = M.cpAlphaBereich(0.12, 1.5);
    pruef("Alpha 12 % mit t 1,5 heisst Standardfehler 8 %, also -4 bis +28 %", nah(b.von, -0.04) && nah(b.bis, 0.28) && b.stufe === 0);
    pruef("Bereich ohne die Null genau dann, wenn |t| ueber 2 liegt", [[0.1, 2.1], [-0.1, -2.5], [0.1, 1.9], [-0.1, -1.2], [0.2, 4]].every(([a, t]) => { const x = M.cpAlphaBereich(a, t); return (x.von > 0 || x.bis < 0) === (Math.abs(t) > 2) && (x.stufe > 0) === (Math.abs(t) > 2); }));
    pruef("ohne t keine Notiz; Worte je Stufe", M.cpAlphaNotiz(0.1, null) === "" && /nicht von null/.test(M.cpAlphaNotiz(0.1, 1)) && /auffällig/.test(M.cpAlphaNotiz(0.1, 2.5)) && /kaum Zufall/.test(M.cpAlphaNotiz(-0.1, -3.5))); }
  pruef("Ausschuettungen erscheinen als Alpha gegen einen Index ohne sie", cm.alphaJahr > 0.015 && nah(cm.beta, 1, 0.02));
  const heute = Date.UTC(2026, 11, 29);
  pruef("der laufende Monat zaehlt nicht", ![...M.cpMonatsende([heute - 40 * TAG, heute], [1, 2], heute).keys()].includes("2026-12"));
  const rk = M.dsRisk(titel, 0.03, null, null);
  pruef("CVaR ist mindestens so schlecht wie VaR", rk.cvar95 <= rk.var95 && rk.var95 < 0);

  console.log("Kalender, Zinsen und Luecken");
  pruef("23 Uhr Weltzeit ist in Sydney schon der naechste Tag", M.boersenTag(Date.UTC(2026, 0, 31, 23), "Australia/Sydney") === "2026-02-01" && M.boersenTag(Date.UTC(2026, 0, 31, 23)) === "2026-01-31");
  { const mt = n => Array.from({ length: n }, (_, i) => Date.UTC(2021, i, 28)), mk = f => { const t = mt(61); const p = [100]; for (let i = 1; i < 61; i++) p.push(p[i - 1] * (1 + f(i))); return { meta: { currency: "USD" }, t, c: p, a: p, h: p, l: p, o: p, v: p }; };
    const kurz = new Map(mt(61).map((t, i) => [new Date(t).toISOString().slice(0, 7), i < 31 ? 0 : 0.06]));
    const sicher = mk(i => (i < 31 ? 0 : 0.06) / 12 + (i % 2 ? 0.02 : -0.02)), idx = mk(i => (i < 31 ? 0 : 0.06) / 12 + (i % 2 ? 0.02 : -0.02));
    const mitHist = M.cpCapm(sicher, idx, 0.06, kurz), ohne = M.cpCapm(sicher, idx, 0.06);
    pruef("Rendite gleich Geldmarkt plus Rauschen: Sharpe 0 mit dem Zins jedes Monats, negativ mit dem heutigen", Math.abs(mitHist.sharpe) < 1e-9 && ohne.sharpe < -0.2);
    pruef("am Rand gilt der naechstliegende Zins", M.cpZinsIm(kurz, "2030-01", 9) === 0.06 && M.cpZinsIm(kurz, "2001-01", 9) === 0 && M.cpZinsIm(null, "2001-01", 9) === 9);
    const A = new Map([["2025-01", 100], ["2025-02", 110], ["2025-04", 121], ["2025-05", 133.1]]);
    const pp = M.cpPaare(A, A);
    pruef("fehlt ein Monat, entsteht keine Zweimonatsrendite", pp.a.length === 2 && nah(pp.a[1], 0.1));
  }
  pruef("Schwankung ueber drei Jahre nur mit genug Tagen", M.cpVola(kurs.slice(0, 200), 756) === null && M.cpVola(kurs.slice(0, 600), 756) > 0);
  { const tage = Array.from({ length: 800 }, (_, i) => 100 * 1.001 ** i), k = reihe(tage, null, { instrumentType: "CRYPTOCURRENCY" });
    pruef("Krypto: zwoelf Monate sind 365 Kerzen, nicht 252", nah(M.cpMomentum(k, null).fenster.find(f => f.monate === 12).rendite, 1.001 ** (365 - Math.round(365 / 12)) - 1, 1e-9));
    const bm = reihe(tage.filter((_, i) => i % 2 === 0)); bm.t = k.t.filter((_, i) => i % 2 === 0);
    pruef("Vergleich nach Datum, auch wenn der Index weniger Handelstage hat", Math.abs(M.cpMomentum(k, bm).relativ) < 0.002); }
  pruef("RSI ohne jede Bewegung ist 50", M.rsi14(Array(40).fill(10)) === 50 || M.rsi14(Array(40).fill(10)).at?.(-1) === 50);
  { const z = Array.from({ length: 20 }, (_, i) => i + 1), b = M.dsBoll(z);
    pruef("Bollinger teilt durch n: Band 10,5 ± 2 · 5,766", nah(b.up, 10.5 + 2 * Math.sqrt(33.25))); }
  pruef("Seoul und Sao Paulo sind Schwellenlaender, Toronto ist Nordamerika", M.cpRegionWahl("005930.KS") === "EM" && M.cpRegionWahl("VALE3.SA") === "EM" && M.cpRegionWahl("RY.TO") === "NA" && M.cpRegionWahl("BHP.AX") === "AP");

  console.log("Schulden");
  { const e = { fx: 0.5, markt: { totalDebt: 100, netCash: -40 }, sec: { waehrung: "EUR", longTermDebt: 7, cash: 3 } };
    pruef("Marktangabe hat Vorrang und wird in Bilanzwaehrung gerechnet", M.schuldenBilanz(e).schuld === 200 && M.schuldenBilanz(e).netto === 80);
    pruef("Mietvertraege zaehlen nicht doppelt", M.schuldenBilanz({ ...e, sec: { ...e.sec, miete: 50 } }).netto === 30);
    pruef("fehlende Marktangabe ist nicht null Schulden", M.schuldenBilanz({ fx: 1, markt: { totalDebt: null, netCash: null }, sec: { longTermDebt: 7, cash: 3 } }).schuld === 7);
    pruef("ohne Marktangabe gilt die Bilanz", M.schuldenBilanz({ sec: { longTermDebt: 7, cash: 3 } }).netto === 4); }

  console.log("Depotvergleich");
  { const n = 400, c0 = Array.from({ length: n }, (_, i) => 100 * 1.0002 ** i), a0 = Array.from({ length: n }, (_, i) => 100 * 1.0004 ** i);
    const idx = { ...reihe(a0) }, dv = { ...reihe(c0, a0) };          // gleiche Gesamtrendite, einmal ausgeschuettet
    const s = M.depotSeries([{ sym: "D", shares: 10, avg: c0[50], since: new Date(dv.t[50]).toISOString().slice(0, 10) }], new Map([["D", dv]]), idx, () => 1);
    pruef("ausgeschuettet oder einbehalten: gleiche Gesamtrendite, gleicher Endwert", Math.abs(s.compare.depotEnd / s.compare.benchEnd - 1) < 1e-9);
    { const wt = c0.map((_, i) => 100 + 20 * Math.sin(i / 20)), w = M.depotSeries([{ sym: "D", shares: 1, avg: 80 }], new Map([["D", reihe(wt)]]), idx, () => 1).value;
      pruef("Kurve ohne Kaufdatum zeigt die Kursbewegung, keinen geraden Strich", w.filter((x, i) => i && x < w[i - 1]).length > 100);
      const eb = c0.map((_, i) => 100 + 20 * Math.sin(i * 2 * Math.PI / (n - 1)) + i * 1e-6), f = M.depotSeries([{ sym: "D", shares: 1, avg: 60 }], new Map([["D", reihe(eb)]]), idx, () => 1).value;
      pruef("Kaum veraenderter Kurs: Kurve bleibt im Rahmen", nah(f[0], 60, 1e-9) && nah(f.at(-1), eb.at(-1), 1e-9) && Math.max(...f) < 125 && Math.min(...f) > 55); }
    { const neu = Object.fromEntries(Object.entries(dv).map(([k, v]) => [k, Array.isArray(v) ? v.slice(-20) : v])), K = new Map([["D", dv], ["N", neu]]), N = { sym: "N", shares: 1, avg: neu.c[0] * 0.5 };
      const o = M.depotSeries([{ sym: "D", shares: 10, avg: 90 }], K, idx, () => 1), m = M.depotSeries([{ sym: "D", shares: 10, avg: 90 }, N], K, idx, () => 1);
      pruef("Ein Boersenneuling staucht die Depotkurve nicht, sein Wert zaehlt mit", m.t.length === o.t.length && nah(m.value.at(-1), 10 * dv.c.at(-1) + neu.c.at(-1), 1e-9) && nah(m.value[0], 900 + neu.c[0] * 0.5, 1e-9));
      const tag = i => new Date(dv.t[i]).toISOString().slice(0, 10), z = M.depotSeries([{ sym: "D", shares: 10, avg: 90, since: tag(50) }, { ...N, since: tag(n - 25) }], K, idx, () => 1);
      pruef("Zeichnung vor dem ersten Handelstag geht nicht verloren", z.t[0] <= dv.t[51] && nah(z.value.at(-1), 10 * dv.c.at(-1) * (a0.at(-1) / a0[50]) / (c0.at(-1) / c0[50]) + neu.c.at(-1) * (neu.a.at(-1) / neu.a[0]) / (neu.c.at(-1) / neu.c[0]), 1e-6), `${z.value.at(-1)}`); }
    const zu = M.depotSeries([{ sym: "D", shares: 10, avg: c0[50] * 1.1, since: new Date(dv.t[50]).toISOString().slice(0, 10) }], new Map([["D", dv]]), idx, () => 1);
    pruef("wer 10 % ueber Kurs kaufte, liegt um 1/1,1 zurueck", nah(zu.compare.depotEnd / zu.compare.benchEnd, 1 / 1.1)); }

  console.log("Einzelne Kaeufe und Sparplan");
  { const s = M.dpSumme([{ d: "2026-01-05", x: 10, p: 100 }, { d: "2026-02-05", x: 10, p: 200 }, { d: "2026-03-05", x: -5, p: 400 }]);
    pruef("Durchschnitt, Verkauf mindert zum Durchschnitt", s.shares === 15 && nah(s.avgEur, 150) && s.since === "2026-01-05");
    pruef("mehr verkauft als gekauft: abgelehnt", M.dpSumme([{ d: "2026-01-05", x: 1, p: 1 }, { d: "2026-01-06", x: -2, p: 1 }]) === null);
    pruef("alles verkauft, neu gekauft: Haltebeginn ist der neue Kauf", M.dpSumme([{ d: "2025-01-05", x: 1, p: 1 }, { d: "2025-06-06", x: -1, p: 2 }, { d: "2026-01-06", x: 2, p: 3 }]).since === "2026-01-06");
    const plan = { rate: 100, takt: 1, ab: "2026-01-31", k: 0 };
    pruef("Plantag vom 31.: Februar gekuerzt, Maerz wieder 31", [0, 1, 2, 3].map(k => M.dpPlanTag(plan, k)).join() === "2026-01-31,2026-02-28,2026-03-31,2026-04-30");
    /* Werktagsreihe ab 1.12.2025, Kurs = laufende Nummer */
    const t = []; for (let d = Date.UTC(2025, 11, 1, 16); d < Date.UTC(2026, 3, 15); d += TAG) if (![0, 6].includes(new Date(d).getUTCDay())) t.push(d);
    const ch = { meta: { currency: "EUR" }, t, c: t.map((_, i) => 50 + i) }, tg = x => new Date(x).toISOString().slice(0, 10);
    const e = M.dpPlanKaeufe(ch, plan, "2026-04-15");
    pruef("Wochenende: erster Handelstag danach, Rate durch Kurs", e.kaeufe.map(k => k.d).join() === "2026-02-02,2026-03-02,2026-03-31" && e.k === 3 && e.kaeufe.every(k => nah(k.x * k.p, 100, 1e-4) && k.p === ch.c[t.findIndex(x => tg(x) === k.d)]), JSON.stringify(e));
    pruef("Fortschreiben ergibt dasselbe wie einmal rechnen", (() => { const a = M.dpPlanKaeufe(ch, plan, "2026-02-20"), b = M.dpPlanKaeufe(ch, { ...plan, k: a.k }, "2026-04-15"); return JSON.stringify([...a.kaeufe, ...b.kaeufe]) === JSON.stringify(e.kaeufe); })());
    pruef("der laufende Tag zaehlt noch nicht", M.dpPlanKaeufe(ch, { ...plan, ab: "2026-04-14" }, "2026-04-14").k === 0);
    pruef("vor Beginn der Kursreihe: ausgelassen und gezaehlt", M.dpPlanKaeufe(ch, { ...plan, ab: "2025-09-15" }, "2025-12-20").ohne === 3 && M.dpPlanKaeufe(ch, plan, "2026-04-15", "2026-03-15").kaeufe.length === 2);
    const J = 365.25 * TAG;
    pruef("Jahresrendite: einmal, gestaffelt, mit Entnahme", nah(M.dpJahresrendite([[0, 100]], 121, 2 * J), 0.1, 1e-9) && nah(M.dpJahresrendite([[0, 100], [J, 100]], 231, 2 * J), 0.1, 1e-9) && nah(M.dpJahresrendite([[0, 100], [J, -55]], 60.5, 2 * J), 0.1, 1e-9));
    const n = 800, c = Array.from({ length: n }, (_, i) => 100 * 1.0005 ** i), r = reihe(c), dt = i => new Date(r.t[i]).toISOString().slice(0, 10);
    const teile = [[50, 10], [300, 5], [500, -4]].map(([i, x]) => ({ d: dt(i), x, p: c[i] })), g = M.dpSumme(teile);
    const w = M.depotSeries([{ sym: "D", ...g, kaeufe: teile }], new Map([["D", r]]), r, () => 1);
    pruef("Kurve mit Kaeufen und Verkauf: gleich dem Index, Endwert = Bestand mal Kurs", nah(w.compare.depotEnd / w.compare.benchEnd, 1, 1e-9) && nah(w.compare.depotEnd / (11 * c[n - 1]), 1, 1e-9) && nah(w.compare.depotJahr, w.compare.benchJahr, 1e-9));
    const roh = { kaeufe: [{ d: "2026-01-05", x: "2", p: "10" }, { d: "quatsch", x: 1, p: 1 }, null, { d: "2026-01-06", x: 1, p: -3 }], plan: { rate: 5, takt: 7, ab: "2026-01-05", k: 1 } };
    const sb = M.dpKaeufeSauber(roh); pruef("Einlesen: Unbrauchbares faellt weg", sb.kaeufe.length === 1 && sb.shares === 2 && sb.plan === undefined && Object.keys(M.dpKaeufeSauber({ shares: 3 })).length === 0); }

  console.log("Sicherung");
  { const p = { sym: "A", shares: 3, avgEur: 10, since: "", kaeufe: [{ d: "2026-01-05", x: 2, p: 10 }, { d: "2026-02-05", x: 1, p: 10, s: 1 }], plan: { rate: 10, takt: 1, ab: "2026-02-05", k: 1 } };
    const i = { positions: [p, { sym: "B", shares: 1, avgEur: 5 }], favoriten: [{ s: "X" }, { s: "Y" }], marken: { X: [{ art: "kurs", p: 5, auf: true }] } }, a = M.siAbdruck(i);
    pruef("Reihenfolge und nachgetragene Sparplankaeufe aendern nichts", M.siAbdruck({ ...i, positions: [i.positions[1], { ...p, shares: 4, kaeufe: [...p.kaeufe, { d: "2026-03-05", x: 1, p: 9, s: 1 }], plan: { ...p.plan, k: 2 } }], favoriten: [{ s: "Y" }, { s: "X" }] }) === a);
    pruef("eigene Aenderungen werden bemerkt", [{ favoriten: [{ s: "X" }] }, { marken: {} }, { positions: [p, { sym: "B", shares: 2, avgEur: 5 }] }, { positions: [{ ...p, kaeufe: [{ d: "2026-01-05", x: 2, p: 11 }] }, i.positions[1]] }].every(x => M.siAbdruck({ ...i, ...x }) !== a));
    const T = 864e5, j = 100 * T, f = (s, leer) => M.siLage(s, "neu", leer, j).faellig;
    pruef("Erinnerung nach 30 Tagen, nur bei Aenderung, nicht im Aufschub", f({ am: 70 * T, abdruck: "alt" }) && !f({ am: 71 * T, abdruck: "alt" }) && !f({ am: 1, abdruck: "neu" }) && f({ erst: 60 * T }) && !f({ erst: 90 * T }) && !f({}) && !f({ erst: 1 }, true) && !f({ am: 1, abdruck: "alt", spaeter: 101 * T })); }

  console.log("Excel-Modell");
  { M.Fundamentals.data = { MCD: { fx: 1, markt: { marketCap: 200e9, kursWaehrung: "USD", totalDebt: 54e9, netCash: -53e9 }, sec: { waehrung: "USD", sharesOutstanding: 1661e6, miete: 14e9, cashFlowOps: 10e9, capex: 3e9 },
      dcf: { je_wacc: { "9.0": {} }, basis_fcf_mio: 8000, wachstum_phase1: 5, wachstum_phase2: 2.5, beta: 0.5, stichtag: "2025-12-31" } } };
    const x = M.vxCollect({ s: "MCD", n: "M" }, reihe([280, 285.7]), null, { price: 285.7142857 }, 0.05);
    pruef("Aktienzahl aus Boersenwert und Kurs, nicht mit zurueckgekauften Aktien", Math.abs(x.shares - 700) < 0.01);
    pruef("Tabelle rechnet mit den Annahmen der Seite", x.fcf0 === 8000 && x.g1 === 0.05 && x.netDebt === 39000 && x.debtM === 40000 && nah(x.beta, 0.665)); }
  { /* Mappe ohne Bibliothek bauen und die Formeln selbst ausrechnen. */
    const blaetter = {};
    class Blatt { constructor(n) { this.n = n; this.z = {}; return new Proxy(this, { get: (t, k) => k in t ? t[k] : k === "getCell" ? a => (t.z[a] ||= {}) : typeof k === "string" && /^get/.test(k) ? () => ({}) : typeof k === "symbol" ? undefined : () => ({}), set: (t, k, v) => (t[k] = v, true) }); } }
    class Workbook { addWorksheet(n) { return blaetter[n] = new Blatt(n); } }
    const wert = (blatt, zelle) => { const v = (blaetter[blatt].z[zelle] || {}).value; return v && v.formula ? rechne(blatt, v.formula) : v ?? 0; };
    const spalten = "ABCDEFGHIJK";
    const rechne = (blatt, f) => { const js = f.replace(/\$/g, "")
        .replace(/(?:([A-Za-zäöü]+)!)?([A-K])(\d+):([A-K])(\d+)/g, (_, b, s1, r1, s2) => spalten.slice(spalten.indexOf(s1), spalten.indexOf(s2) + 1).split("").map(s => `(${b || blatt}!${s}${r1})`).join(","))
        .replace(/(?:([A-Za-zäöü]+)!)?\b([A-K])(\d+)\b/g, (_, b, s, r) => `W("${b || blatt}","${s}${r}")`)
        .replace(/\^/g, "**").replace(/<>/g, "!=").replace(/([^<>!=])=([^=])/g, "$1==$2")
        .replace(/\bIFERROR\(/g, "E(").replace(/\bIF\(/g, "I(").replace(/\bSUM\(/g, "S(").replace(/\bMAX\(/g, "Math.max(").replace(/\bMIN\(/g, "Math.min(");
      return Function("W", "I", "E", "S", `return ${js}`)(wert, (b, x, y) => b ? x : y, (x, y) => typeof x === "number" && !isFinite(x) ? y : x, (...a) => a.reduce((x, y) => x + y, 0)); };
    for (const v of [0, 0.75, 1.3]) {
      M.buildValuationWorkbook({ Workbook }, { sym: "T", name: "T", currency: "USD", price: 50, fcf0: 100, shares: 20, netDebt: 150, marketCapM: 1000, debtM: 250, beta: 1.2,
        riskFree: 0.04, mrp: 0.055, costDebt: 0.055, taxRate: 0.25, g1: 0.08, g2: 0.04, gt: 0.02, vergangen: v });
      const w = (1000 * (0.04 + 1.2 * 0.055) + 250 * 0.055 * 0.75) / 1250;
      let ev = 0, f = 100;                                  // in Tagen aufsummiert, ohne die Formel des Modells
      for (let j = 1; j <= 10; j++) { f *= j <= 5 ? 1.08 : 1.04; const T = 1000; for (let i = 0; i < T; i++) { const t = j - 1 + (i + .5) / T; if (t > v) ev += f / T / (1 + w) ** (t - v); } }
      ev += f * 1.02 / (w - 0.02) / (1 + w) ** (9.5 - v);
      const x = wert("DCF", "B20"), soll = (ev - 150) / 20;
      pruef(`${v} Jahre nach Stichtag: DCF ${x.toFixed(2)}, Tag fuer Tag gerechnet ${soll.toFixed(2)}, Mittelzelle gleich`, Math.abs(x / soll - 1) < 0.002 && nah(x, wert("Sensitivität", "E8"), 1e-6));
    } }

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
    for (const [q, soll] of [["siemens", "SIE.DE"], ["apple", "AAPL"], ["nestlé", "NESN.SW"], ["allianz", "ALV.DE"], ["toyota", "7203.T"], ["sap", "SAP"], ["msci world core", "EUNL.DE"], ["volkswagen", "VOW3.DE"], ["mercedes", "MBG.DE"], ["deutz", "DEZ.DE"], ["xeon", "XEON.DE"], ["s&p 500", "SXR8.DE"]]) {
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

  console.log("Trefferbilanz");
  { const B = require("./build_bilanz.js"), T0 = Date.UTC(2026, 0, 5, 14, 30);
    /* 20 ruhige Tage um 100, danach die angegebenen Kerzen [Eroeffnung, Hoch, Tief, Schluss]. */
    const kerzen = (...neu) => { const z = [...Array.from({ length: 20 }, () => [100, 101, 99, 100]), ...neu];
      return { t: z.map((_, i) => T0 + i * TAG), o: z.map(x => x[0]), h: z.map(x => x[1]), l: z.map(x => x[2]), c: z.map(x => x[3]), a: z.map(x => x[3]) }; };
    const plan = { s: "X", am: T0 + 19.5 * TAG, k: 100, stop: 95, ein: 100, ziel: 110, p: 90 }, sp = (...n) => B.spiele(plan, kerzen(...n));
    const e1 = sp([101, 102, 99, 101], [102, 111, 101, 110]);
    pruef("Ziel erreicht: 10 Gewinn bei 5 Risiko sind +2 R", e1.art === "ziel" && nah(e1.r, 2));
    pruef("Stop erreicht: -1 R", nah(sp([101, 102, 99, 101], [100, 101, 94, 95]).r, -1));
    pruef("Stop und Ziel am selben Tag zaehlt als Stop", sp([101, 102, 99, 101], [101, 112, 94, 100]).art === "stop");
    pruef("Kurssprung unter den Stop: Verkauf zur Eroeffnung, -2 R", nah(sp([101, 102, 99, 101], [90, 92, 88, 91]).r, -2));
    pruef("Hoch am Einstiegstag zaehlt nicht, wenn erst im Tagesverlauf gekauft wurde", sp([105, 112, 99, 104]).art === "offen");
    pruef("eroeffnet unter dem Stop: kein Kauf", sp([94, 111, 93, 110]).art === "verfallen");
    pruef("Zone zehn Sitzungen nicht erreicht: verfallen", sp(...Array(11).fill([105, 112, 104, 106])).art === "verfallen");
    pruef("nach 60 Sitzungen zum Schlusskurs beendet", (e => e.art === "zeit" && nah(e.r, 0.4))(sp(...Array(70).fill([100, 103, 99, 102]))));
    pruef("Kerze von vor der Veroeffentlichung loest nichts aus", B.spiele({ ...plan, am: T0 + 20.5 * TAG }, kerzen([101, 111, 99, 110])).art === "wartet");
    const halb = kerzen([101, 102, 99, 101], [102, 111, 101, 110]); for (const f of ["o", "h", "l", "c", "a"]) halb[f] = halb[f].map(x => x / 2);
    pruef("Aktiensplit 2:1 aendert das Ergebnis nicht", nah(B.spiele(plan, halb).r, 2));
    const auf = kerzen([100, 101, 99, 100], [102, 111, 101, 110]);
    const w = B.werteChancenAus([plan], { X: auf, Y: auf });
    pruef("gleicher Verlauf in der Vergleichsaktie: Vorteil null", nah(w.alle.vorteil, 0) && nah(w.alle.rVergleich, 2));
    const b = B.bereich([1, 1, -1, -1, 1, -1, 1, -1], [1, 1, 2, 2, 3, 4, 5, 6]);
    pruef("Bereich um null, wenn sich Gewinne und Verluste aufheben", b[0] < 0 && b[1] > 0);
    const lange = n => ({ t: Array.from({ length: 400 }, (_, i) => T0 + i * TAG), a: Array.from({ length: 400 }, (_, i) => 100 * Math.exp(i * n)) });
    const K = {}, U = {}; for (let i = 0; i < 12; i++) { K["S" + i] = lange(i < 6 ? 0.002 : -0.001); U["S" + i] = i < 6 ? "+" : "-"; }
    const wert = n => B.werteUrteileAus(Array.from({ length: n }, (_, i) => ({ datum: "2026-01-05", am: T0 + i * 7 * TAG - (i % 3) * TAG / 8, methoden: ["M"], titel: U })), K).methoden[0].monat;
    pruef("Spanne je Urteil: Rendite von dafuer minus dagegen", nah(wert(9).spanne, Math.exp(0.04) - Math.exp(-0.02), 1e-9));
    pruef("woechentliche Aufnahmen: jede vierte zaehlt, unter acht kein Urteil", wert(28).urteil === "zu frueh" && wert(28).frei === 7 && wert(29).frei === 8);
    const g = (u, o, n = 9) => M.biBefund({ bereich: [u, o], wochen: n }, 8).art;
    pruef("Befund erst, wenn der Bereich die Null nicht enthaelt", g(-0.1, 0.2) === "neutral" && g(0.1, 0.2) === "fuer" && g(-0.2, -0.1) === "gegen" && g(0.1, 0.2, 3) === "neutral");
    const zl = f => Array.from({ length: 40 }, (_, i) => ({ punkte: i % 2 ? 90 : 60, w: i >> 2, r: (i % 2 ? f : 0) + (i % 4 < 2 ? 0.3 : -0.3), vr: 0 }));
    const u0 = B.punkteUnterschied(zl(0)), u1 = B.punkteUnterschied(zl(1));
    pruef("Punktzahl: Unterschied hoch minus niedrig", nah(u0.wert, 0) && nah(u1.wert, 1) && u1.bereich[0] > 0 && B.punkteUnterschied(zl(0).filter(z => z.punkte > 80)) === null);
    const satz = u => (M.biTrefferSatz(u && { chancen: { eichung: { urteil: u } } }).match(/rd-(\w+)/) || [])[1];
    pruef("Satz im Chancenraum folgt dem Urteil, ohne Urteil nur die Erklaerung", satz("passt") === "fuer" && satz("zu hoch") === "gegen" && satz("zu frueh") === undefined && M.biTrefferSatz(null).includes("Trefferchance"));
    const tc = (z, s, x = 1) => M.trefferChance({ ein: 100 * x, stop: (100 - s) * x, ziel: (100 + z) * x, atr: x });
    pruef("Trefferchance: fernes Ziel seltener, ferner Stop oefter, Massstab egal", tc(5, 2) < tc(3, 2) && tc(3, 2) < tc(2, 2) && tc(3, 3) > tc(3, 2) && nah(tc(3, 2), tc(3, 2, 7)));
    pruef("Trefferchance am Rand gedeckelt, unsinnige Plaene ohne Zahl", nah(tc(50, 2), tc(10.02, 2)) && tc(50, 2) > 0 && tc(-1, 2) === null && tc(3, -2) === null && M.trefferChance({ ein: 1, stop: 0.5, ziel: 2, atr: 0 }) === null);
    const ez = (n, q, treffer) => Array.from({ length: n }, (_, i) => ({ reif: true, q, w: i % 32, art: (i * 7) % 10 < treffer * 10 ? "ziel" : "stop" }));
    pruef("Kontrolle: passt, zu hoch, zu niedrig, zu frueh", B.eichung(ez(320, 0.5, 0.5)).urteil === "passt" && B.eichung(ez(320, 0.8, 0.5)).urteil === "zu hoch" && B.eichung(ez(320, 0.2, 0.5)).urteil === "zu niedrig" && B.eichung(ez(320, 0.8, 0.5).filter(z => z.w < 20)).urteil === "zu frueh");
    pruef("Kontrolle zaehlt nur Plaene, deren Frist um ist", B.eichung([...ez(320, 0.5, 0.5), ...ez(320, 0.5, 1).map(z => ({ ...z, reif: false }))]).n === 320);
    const still = kerzen([100, 101, 99, 100], [102, 111, 101, 110]); for (const f of ["o", "h", "l", "c", "a"]) still[f] = still[f].map((x, i) => i < 20 ? 100 + (f === "h" ? 0.01 : 0) : x);
    pruef("kaum gehandelte Aktie taugt nicht als Vergleich", B.vergleich({ eroeffnung: true, geo: { stop: 2, ziel: 4, risiko: 2 } }, T0 + 20 * TAG, still) === null);
    { const P = require("./punkte_befund.js"), k = { t: [], o: [], h: [], l: [], c: [] }; let x = 100, z = 5;
      for (let i = 0; i < 700; i++) { z = z * 16807 % 2147483647; x *= 1 + (z / 2147483647 - 0.49) * 0.04; k.t.push(i); k.o.push(x); k.c.push(x); k.h.push(x * 1.01); k.l.push(x * 0.99); }
      const tage = Array.from({ length: 40 }, (_, i) => 300 + i * 10), v = P.bereite(k);
      const py = require("child_process").spawnSync("python3", ["-c", `import sys,json;sys.path.insert(0,"scripts");import chancen_core as c
k,T=json.load(sys.stdin);R=[]
for d in T:
    z=c.zonen(k["c"][:d+1],k["h"][:d+1],k["l"][:d+1]);b=c.bewerte(z) if z else None;R.append(b and [z["stop"],z["einstieg_hoch"],z["ziel1"],z["crv"],b["punkte"]])
print(json.dumps(R))`], { input: JSON.stringify([k, tage]), cwd: require("path").join(__dirname, "..") });
      const R = JSON.parse(py.stdout), J = tage.map(d => P.plan(k, v, d));
      pruef("Rueckrechnung: Zonen und Punkte wie in chancen_core.py", R.some(Boolean) && R.every((r, i) => !r === !J[i] && (!r || (["stop", "ein", "ziel", "crv"].every((f, n) => nah(J[i][f], r[n], 1e-6)) && Math.abs(J[i].p - r[4]) <= 1)))); }
    const fs = require("fs"), ord = require("path").join(__dirname, "..", "data"), li = f => JSON.parse(fs.readFileSync(ord + "/" + f, "utf8"));
    const P = li("protokoll/plaene.json");
    pruef(`Protokoll: ${P.length} Plaene, jeder einmalig, Stop < Zone < Ziel`, new Set(P.map(p => p.s + p.am)).size === P.length && P.every(p => p.stop < p.ein && p.ein < p.ziel));
    pruef("Protokoll: zu jeder Methode genau ein Urteil", fs.readdirSync(ord + "/protokoll").filter(f => /^\d/.test(f)).every(f => { const x = li("protokoll/" + f); return Object.values(x.titel).every(u => u.length === x.methoden.length && /^[-+0.]+$/.test(u)); }));
    pruef("Anzeige ohne NaN und undefined", !/NaN|undefined|Infinity/.test(M.bilanzHtml(li("bilanz.json")))); }

  console.log("Tagesblick");
  { /* Schwingender Anstieg; der letzte Kurs wird je Fall gesetzt. */
    const n = 400, basis = Array.from({ length: n }, (_, i) => 100 + i * 0.1 + 6 * Math.sin(i / 9)), geld = p => p.toFixed(2);
    const mit = (...ende) => { const c = [...basis, ...ende]; return { meta: {}, t: c.map((_, i) => i * TAG), c, a: c, o: c, h: c.map(x => x * 1.005), l: c.map(x => x * 0.995), v: c.map(() => 1000) }; };
    const z = M.analyse(mit(150)).zones, arten = (...e) => M.tbKurs(mit(...e), geld).map(x => x.art + x.rang).join();
    pruef("Kurs faellt in die Zone von gestern", arten(150, z.entryHigh * 0.999).startsWith("zone1"), arten(150, z.entryHigh * 0.999));
    pruef("Kurs faellt unter den Stop von gestern", arten(150, z.stop * 0.99).startsWith("stop0") && !arten(150, z.stop * 0.99).includes("zone"));
    pruef("Schon gestern in der Zone: keine Meldung", (y => !M.tbKurs(mit(y, y * 1.0005), geld).some(x => x.art === "zone"))(M.analyse(mit(z.entryHigh * 0.99)).price));
    pruef("Neues Jahreshoch, ruhiger Tag bleibt still", arten(150, 175).includes("auf4") && arten(150, 150.1) === "", arten(150, 150.1));
    const j = new Date(2027, 0, 27, 23, 30);
    pruef("Termine: Tage gezaehlt, geschaetzt benannt, ferne und vergangene weg", M.tbTermine({ z: "2027-01-28", g: 1, d: "2027-02-03" }, j).map(x => x.text).join("; ") === "Quartalszahlen morgen, Termin geschätzt; Dividendenabschlag in 7 Tagen"
      && !M.tbTermine({ z: "2027-01-26", d: "2027-02-04" }, j).length); }

  console.log("Eigene Kursdateien");
  { const { packe, dateiName } = require("./build_kurse.js"), jetzt = Date.UTC(2026, 11, 30, 14), n = 1300;
    const t = Array.from({ length: n }, (_, i) => jetzt - 7 * 36e5 - (n - 1 - i) * TAG), c = t.map((_, i) => 100.123456789 + i / 7);
    const k = { meta: { currency: "EUR", exchangeTimezoneName: "Europe/Berlin", tradingPeriods: [[{}]] }, t, c, a: c.map(x => x * 0.9), o: c, h: c, l: c, v: c.map(() => 12345678) };
    const p = M.packeAus(JSON.parse(JSON.stringify(packe(k, jetzt))));
    pruef("Packen und Auspacken: Zeiten genau, Kurse auf sieben Stellen", p.t.every((x, i) => x === t[i]) && p.c.every((x, i) => Math.abs(x / c[i] - 1) < 1e-6) && p.a.length === n && p.stand === jetzt && !p.meta.tradingPeriods);
    const tag = x => new Date(x.t[0]).toISOString().slice(0, 10), z = M.kursSchnitt(p, "2y", jetzt), m = M.kursSchnitt(p, "3mo", jetzt);
    pruef("Schnitt wie Yahoo: selber Kalendertag vor zwei Jahren und drei Monaten", tag(z) === "2024-12-30" && tag(m) === "2026-09-30" && z.c.length === z.v.length && z.t[z.t.length - 1] === t[n - 1]);
    pruef("Dateinamen ohne Sonderzeichen", dateiName("^TNX") === "_TNX.json" && dateiName("BRK-B") === "BRK-B.json" && dateiName("EUR=X") === "EUR_X.json");
    const holt = [], alt = M.KursDatei.hol; M.setQuelle("x/");
    const st = { "EUR=X": Date.now(), "ALT.DE": Date.now() - 5 * TAG };
    M.KursDatei.hol = async f => { holt.push(f); return f === "index.json" ? { titel: st } : packe({ ...k, c: c.map(() => 0.8) }, Date.now()); };
    const neu = await M.KursDatei.lade("EUR=X", "2y"), zuAlt = await M.KursDatei.lade("ALT.DE", "2y"), fremd = await M.KursDatei.lade("XYZ", "2y"), lang = await M.KursDatei.lade("EUR=X", "10y"), fx = await M.fxFetchPair("USD", "EUR");
    pruef("Nur vorhandene, frische Titel und passende Zeitraeume", !!neu && !zuAlt && !fremd && !lang && holt.join() === "index.json,EUR_X.json", holt.join());
    pruef("Wechselkurs aus der Datei", nah(fx, 0.8));
    M.KursDatei.hol = alt; M.setQuelle(""); }

  console.log("Fortschritt");
  { const s = M.stand(4), z = []; s.hoere(x => z.push(x.prozent));
    const t = s.stueck(3); t.weiter(); t.weiter(); t.ende(); t.ende(); s.weiter(); s.weiter();
    pruef("Zaehlt erledigte Schritte, nie zurueck und nie ueber 100", z.join() === "0,25,50,75,100,100" && s.aus);
    const f = M.stand(3); f.folge(Promise.reject(new Error("x"))).catch(() => {}); f.folge(Promise.resolve(1)); await new Promise(r => setTimeout(r, 5));
    pruef("Auch ein gescheiterter Abruf ist erledigt, 100 erst am Ende", f.prozent === 66 && !f.aus);
    const a = M.stand(2), b = M.stand(4); a.weiter(); b.binde(a, 2); const v = b.prozent; a.weiter();
    pruef("Gebundener Stand zaehlt anteilig mit", v === 25 && b.prozent === 50);
    const g = M.stand(2); g.schaetze(new Promise(r => setTimeout(r, 5)), "test", 100); const w = M.standZahl(g); await new Promise(r => setTimeout(r, 20));
    pruef("Geschaetztes ist als solches gekennzeichnet", w === "etwa 0 %" && g.prozent === 50);
    const d = M.stand(1), p = []; d.hoere(x => p.push(x.prozent)); const j = await M.ladeJson("data/tickers.json", d, 1832183);
    pruef("Grosse Datei: Verlauf nach Datenmenge, Inhalt unveraendert", j.length > 20000 && p.length > 5 && p.every((x, i) => !i || x >= p[i - 1]) && p[p.length - 1] === 100 && p[p.length - 2] < 100, `${p.length} Meldungen`); }

  console.log("Horizont");
  { const jetzt = Date.UTC(2026, 5, 30), ch = (...a) => ({ t: a.map((_, i) => jetzt - (a.length - 1 - i) * 10 * TAG), a });
    const R = M.bhReihen([{ s: "A", n: "Alpha SE", chart: ch(50, 100, 110, 120) }, { s: "B", n: "Beta N.V.", chart: ch(80, 100, 90, 95) }], 15, jetzt);
    pruef("Bezug ist der letzte Schluss vor Beginn des Zeitraums", nah(R[0].r, 0.2) && nah(R[1].r, -0.05) && R[0].p[0][0] === jetzt - 15 * TAG);
    const s = M.bhSatz(R, "seit einer Woche");
    pruef("Schlagzeile zaehlt und nennt Ersten und Letzten", s[0] === "Einer von zwei im Plus." && /Alpha vorn, Beta hinten/.test(s[1]) && /\+7,5/.test(s[1]));
    const z = (...r) => M.bhSatz(r.map(x => ({ n: "X", r: x })), "")[0];
    pruef("Sonderfaelle der Schlagzeile", z(1, 1, 1) === "Alle drei im Plus." && z(-1, -1, 0) === "Keiner von drei im Plus." && z(1, 1) === "Beide im Plus." && z(-1) === "X im Minus." && z(1, 1, -1) === "Zwei von drei im Plus.");
    const pl = M.bhPlaetze([100, 102, 101, 5, 198], 20, 200), so = [...pl].sort((a, b) => a - b);
    pruef("Namen ueberdecken sich nicht, Reihenfolge und Rand bleiben", so.every((y, i) => !i || y - so[i - 1] >= 20 - 1e-9) && pl[0] < pl[2] && pl[2] < pl[1] && so[0] >= 0 && so[4] <= 190 + 1e-9);
    pruef("Rechtsformen fallen weg", M.bhKurz("SAP SE") === "SAP" && M.bhKurz("Tesla, Inc.") === "Tesla" && M.bhKurz("Ericsson (publ)") === "Ericsson"); }

  console.log("Stresstest");
  { const tage = Array.from({ length: 10 }, (_, i) => `2020-01-${String(i + 1).padStart(2, "0")}`), R = k => ({ tage, k }), ph = { von: "2020-01-02", bis: "2020-01-06" };
    const welt = R([100, 100, 90, 80, 90, 95, 99, 101, 102, 103]), a = R([50, 50, 40, 25, 30, 40, 45, 48, 50, 60]);
    const e = M.stPhase([{ n: "A", value: 300, reihe: a }, { n: "Neu", value: 100, reihe: { tage: tage.slice(4), k: [1, 1, 1, 1, 1, 1] } }], welt, ph);
    pruef("Tiefpunkt von Hand: 300 € halbiert, 100 € wie der Index", nah(e.tief, (-150 - 20) / 400) && e.tiefTag === "2020-01-04" && nah(e.welt, -0.2));
    pruef("junge Titel: Index als Ersatz, Anteil genannt", e.fehlt.join() === "Neu" && nah(e.anteilFehlt, 0.25) && e.beitrag.find(b => b.n === "Neu").geschaetzt);
    pruef("erholt am ersten Tag ueber dem Start, Depot und Index getrennt", e.erholt === "2020-01-09" && e.weltErholt === "2020-01-08");
    pruef("nie erholt bleibt offen", M.stPhase([{ n: "A", value: 1, reihe: R([50, 50, 40, 25, 30, 40, 45, 48, 49, 49]) }], welt, ph).erholt === null);
    pruef("Zwischenhoch im Zeitraum zaehlt nicht als Erholung", M.stPhase([{ n: "A", value: 1, reihe: R([50, 50, 45, 51, 30, 40, 45, 48, 49, 55]) }], welt, ph).erholt === "2020-01-10");
    pruef("kein Kurs kurz vor dem Start heisst: gab es nicht", M.stLauf({ tage: ["2019-12-01", "2020-01-05"], k: [1, 2] }, "2020-01-02") === null);
    pruef("Dauer in Wochen, Monaten, Jahren", M.stDauer("2020-01-01", "2020-01-29") === "4 Wochen" && M.stDauer("2020-01-01", "2020-07-01") === "6 Monate" && M.stDauer("2020-01-01", "2022-07-01") === "2,5 Jahre");
    const jz = Date.UTC(2027, 0, 1), s = d => M.spanneSeit(Date.parse(d), jz);
    pruef("lange Haltedauer: Tageskurse nach Datum statt range=max", s("2015-06-01") === "ab2014" && s("2020-06-01") === "10y" && s("2024-06-01") === "5y" && s("2026-06-01") === "2y"); }

  console.log("Depot-Vortrag");
  { const Z = (sym, n, value, typ = "EQUITY", sec = "Technology") => ({ sym, n, value, shares: 1, typ, sec });
    const zeilen = [Z("SAP.DE", "SAP SE", 5000), Z("EUNL.DE", "iShares Core MSCI World UCITS ETF USD (Acc)", 3000, "ETF", ""), Z("GOOGL", "Alphabet Inc. Class A", 1000), Z("KO", "Coca-Cola Company", 1000, "EQUITY", "Consumer Defensive")];
    const korr = [[1, 0.5, 0.5, 0], [0.5, 1, 0.5, 0], [0.5, 0.5, 1, 0], [0, 0, 0, 1]], vola = [0.4, 0.15, 0.3, 0.2];
    const ri = { symbole: zeilen.map(z => z.sym), korr, monate: 60, gewinn: 0.2, ohne: [], eintraege: zeilen.map((z, i) => ({ sym: z.sym, name: z.n, vola: vola[i], gewicht: z.value / 1e4, anteil: z.value / 1e4, ueberhang: 0 })) };
    const jetzt = new Map(zeilen.map(z => [z.sym, z.value / 1e4])); ri.volP = M.vtSchwankung(ri, jetzt);
    const hand = Math.sqrt(0.25 * 0.16 + 0.09 * 0.0225 + 0.01 * 0.09 + 0.01 * 0.04 + 2 * 0.5 * (0.5 * 0.3 * 0.4 * 0.15 + 0.5 * 0.1 * 0.4 * 0.3 + 0.3 * 0.1 * 0.15 * 0.3));
    pruef("Schwankung bei anderen Gewichten stimmt mit der Rechnung von Hand", nah(ri.volP, hand, 1e-12));
    const d = M.vtDeckel(zeilen, 0.1);
    pruef("Deckel: keine Aktie ueber 10 %, Fonds nimmt den Rest auf, Summe 1", nah(d.reduce((a, b) => a + b), 1, 1e-9) && nah(d[0], 0.1, 1e-9) && nah(d[1], 0.7, 1e-9) && nah(d[3], 0.1, 1e-9), d.join(" "));
    pruef("Deckel: mit vier Aktien ohne Fonds unmoeglich", M.vtDeckel(zeilen.map(z => ({ ...z, typ: "EQUITY" })), 0.1) === null);
    const pos = zeilen.map((z, i) => ({ r: z, lage: i ? "plan" : "pruefen", satz: "Der Trend zeigt abwärts.", wende: "Die 200-Tage-Linie liegt bei 1.234,50\u00a0€." }));
    const e = { zeilen, risiko: ri, pos, fehlt: 0, ideen: [] }, stats = { value: 1e4, cost: 8000, pl: 2000, plPct: 0.25, tag: -50, tagPct: -0.005 };
    const t = M.vtText({ e, stats }), voll = t.map(k => k.saetze.join(" ")).join(" ");
    if (process.env.VORTRAG) console.log(t.map(k => "\n## " + k.titel + "\n" + M.vtSaetze(k.saetze.join(" ")).join("\n")).join("\n"));
    pruef("Kapitel vollstaendig, Hinweis am Ende, keine Luecken im Text", t.length === 6 && /keine Anlageberatung/.test(t.at(-1).saetze.at(-1)) && !/undefined|null|NaN|–/.test(voll), voll);
    pruef("Zahlen im Text: Wert, Gewinn, Ueberhang ueber 10 %", /10\.000\u00a0€ wert/.test(voll) && /2\.000\u00a0€ im Plus, das sind 25 %/.test(voll) && /zusammen rund 4\.000\u00a0€/.test(voll));
    pruef("Vortrag fordert nicht zum Handeln auf", !/(solltest du|verkaufe|kaufe|empfehle)/i.test(voll));
    const leer = M.vtText({ e: { ...e, zeilen: zeilen.slice(0, 1), pos: pos.slice(0, 1), risiko: { grund: "x" } }, stats: { cost: 0 } }).map(k => k.saetze.join(" ")).join(" ");
    pruef("Eine Position ohne Einstand und Risiko: Text bleibt heil", /einer einzigen Position/.test(leer) && /lässt sich diese Marke gar nicht einhalten/.test(leer) && !/undefined|null|NaN/.test(leer), leer);
    pruef("Kurznamen, aber Gattungen bleiben unterscheidbar", M.vtName("iShares Core MSCI World UCITS ETF USD (Acc)") === "iShares Core MSCI World" && M.vtName("Amazon.com, Inc.") === "Amazon.com" && M.vtName("Merck & Co., Inc.") === "Merck"
      && (m => m.get("A") === "Alphabet Inc. Class A" && m.get("S") === "SAP")(M.vtNamen([{ sym: "A", n: "Alphabet Inc. Class A" }, { sym: "C", n: "Alphabet Inc. Class C" }, { sym: "S", n: "SAP SE" }])));
    pruef("Sprechweise: Tausenderpunkt, Waehrung, Prozent, Minus, Klammern", M.vtSprich("Rund 12.300\u00a0€ (−8,5 %).") === "Rund 12300 Euro, minus 8,5 Prozent." && M.vtSprich("142,35\u00a0$ am 31.12.2026, 200-Tage-Linie, AT&T") === "142,35 Dollar am 31.12.2026, 200-Tage-Linie, AT und T", M.vtSprich("Rund 12.300\u00a0€ (−8,5 %)."));
    pruef("Saetze: Abkuerzungen und Zahlen trennen nicht", M.vtSaetze("Erstens. Dr. Ing. Muster Inc. steht bei 1.200 €. Gut so. Ja?").length === 3);
    const S = (name, lang, localService, x = {}) => ({ name, lang, localService, voiceURI: name, ...x });
    pruef("Nur deutsche Stimmen vom Geraet, nie aus dem Netz", M.vtStimmen([S("Google Deutsch", "de-DE", false, { default: true }), S("Eddy", "de-DE", true), S("Anna", "de-DE", true), S("Anna (Premium)", "de-DE", true), S("Samantha", "en-US", true)]).map(v => v.name).join() === "Anna (Premium),Anna,Eddy");
    const py = require("fs").readFileSync(require("path").join(__dirname, "../mac/stimme.py"), "utf8");
    pruef("Eigene Stimmen: Seite und Helfer kennen dieselben Namen", M.VT_EIGEN.length === 3 && M.VT_EIGEN.every(v => py.includes(`"${v.eigen}":`)) && M.vtEigene().length === 0); }

  console.log("Kosten");
  { const k = { betrag: 1000, gebuehr: 1, spanne: 0.002, steuer: 0.25 }, p = M.koPlan({ ein: 100, stop: 95, ziel: 110 }, k);
    pruef("Kosten von Hand: 100 € brutto, 4 € Kosten, 25 % Steuer; 50 € Stop plus 4 €", nah(M.koFix(k), 4) && nah(p.gewinn, 72) && nah(p.verlust, 54) && nah(p.crv, 72 / 54));
    pruef("Ziel naeher als die Kosten: Verlust ohne Steuer, C/R null", (q => nah(q.gewinn, -1) && q.crv === 0)(M.koPlan({ ein: 100, stop: 95, ziel: 100.3 }, k)));
    pruef("ohne Kosten und Steuer bleibt das rohe Verhaeltnis", nah(M.koPlan({ ein: 100, stop: 95, ziel: 110 }, { betrag: 7, gebuehr: 0, spanne: 0, steuer: 0 }).crv, 2));
    pruef("unsinnige Plaene ohne Zahl", M.koPlan({ ein: 100, stop: 101, ziel: 110 }, k) === null && M.koPlan({ ein: 100, stop: 95, ziel: 99 }, k) === null);
    pruef("Ertrag im Schnitt: Steuer nur auf Gewinn", nah(M.koErtrag(0.01, k), 0.0045) && nah(M.koErtrag(0.001, k), -0.003));
    const v = M.koPruefe(null);
    pruef("unbrauchbare Angaben fallen auf die Vorgabe zurueck", v.betrag === 1000 && M.koPruefe({ betrag: NaN, gebuehr: -1, spanne: 5, steuer: 0.9 }).betrag === 1000 && nah(M.koPruefe({ gebuehr: -1 }).gebuehr, 1) && nah(M.koPruefe({ steuer: 0.9 }).steuer, 0.26375) && M.koPruefe({ gebuehr: 0 }).gebuehr === 0);
    pruef("Steuersaetze mit Kirchensteuer nach § 32d EStG", [[0.08, 0.27819], [0.09, 0.27995]].every(([ki, s]) => nah((1 + 0.055 + ki) * 0.25 / (1 + 0.25 * ki), s, 1e-5))); }

  console.log("Depotblick");
  { const g = (fuer, neutral, gegen) => ({ fuer, neutral, gegen, leer: 0 }), gut = g(3, 1, 0), mies = g(0, 1, 3), mitte = g(1, 2, 1), geld = v => v.toFixed(0);
    const rd = (q, b, w, mehr) => ({ typ: "EQUITY", art: null, methoden: [], gruppen: { "Qualität": q, "Bewertung": b, "Wachstum": w }, ...mehr });
    const auf = { price: 101, s50: 98, s200: 90, trendUp: true, zones: { entryLow: 100, stop: 95 } }, ab = { price: 80, s50: 85, s200: 95, trendUp: false, zones: { entryLow: 78, stop: 75 } };
    const L = (a, r, gewicht = 0.05) => M.brPosition({ a, rd: r, gewicht, geld });
    pruef("Stimme: 3 von 4 dafuer, 3 von 4 dagegen, ausgeglichen, zu wenig", M.brStimme(gut) === 1 && M.brStimme(mies) === -1 && M.brStimme(mitte) === 0 && M.brStimme(g(2, 0, 0)) === null);
    pruef("Ueberpruefen nur, wenn Trend und Bilanz zugleich dagegen sprechen", L(ab, rd(mies, mitte, mitte)).lage === "pruefen" && L(ab, rd(gut, mitte, mitte)).lage === "plan" && L(auf, rd(mies, mitte, mitte)).lage === "plan");
    pruef("Zone nur mit steigendem Trend und ohne schwache Bilanz", L(auf, rd(gut, mitte, mitte)).lage === "zone" && L({ ...auf, price: 104 }, rd(gut, mitte, mitte)).lage === "plan" && L({ ...auf, trendUp: false }, rd(gut, mitte, mitte)).lage === "plan");
    pruef("eine schon grosse Position bekommt keine Zone", L(auf, rd(gut, mitte, mitte), 0.10).lage === "plan");
    pruef("Fonds, Krypto, Neulinge und fehlende Bilanz bekommen kein Aktienurteil", L(ab, rd(mies, mies, mies, { typ: "ETF" })).lage === "plan" && L(ab, rd(mies, mies, mies, { typ: "CRYPTOCURRENCY" })).lage === "offen" && L({ ...ab, s200: null }, rd(mies, mies, mies)).lage === "offen" && L(ab, rd(g(0, 0, 1), g(0, 0, 0), g(0, 0, 0))).lage === "offen");
    const z = (sym, value, typ = "EQUITY", sec = "") => ({ sym, n: sym, value, typ, sec }), T = d => d.befunde.map(b => b.titel);
    const klumpig = M.brDepot([z("A", 40, "EQUITY", "Technology"), z("B", 50, "ETF"), z("C", 10, "CRYPTOCURRENCY")], null);
    pruef("Klumpen: Aktie 40 %, Branche 40 %, Krypto 10 % fallen auf, der ETF mit 50 % nicht", T(klumpig).join() === "Große Einzelposition,Schwerpunkt in einer Branche,Hoher Kryptoanteil" && !klumpig.befunde[0].text.includes("B ("));
    pruef("eine Branche unter zwei Namen zaehlt zusammen", M.brDepot([z("A", 1, "EQUITY", "Technology"), z("B", 1, "EQUITY", "Information Technology")], null).sektoren.size === 1);
    pruef("breit gestreut: kein Klumpen", T(M.brDepot([z("B", 91, "ETF"), z("A", 9, "EQUITY", "Energy")], null)).join() === "Kein Klumpen");
    pruef("dieselbe Aktie in zwei Zeilen zaehlt einmal", (r => r.length === 1 && r[0].value === 30 && r[0].shares === 3)(M.brZusammen([{ sym: "A", ok: true, value: 10, shares: 1 }, { sym: "A", ok: true, value: 20, shares: 2 }, { sym: "X", ok: false, value: null }])));
    const t = (sym, name, x) => ({ sym, name, trend_auf: true, selten: false, crv: 2, lage: "in_zone", sektor: "Energy", waehrung: "EUR", stop: 90, einstieg_tief: 97, ...x });
    const V = M.brVorauswahl([t("AAA", "Alpha AG"), t("BBB", "Beta Inc"), t("CCC", "Gamma Inc", { trend_auf: false }), t("DDD", "Delta Inc", { crv: 1 }), t("EEE", "Eta Inc", { selten: true }), t("FFF", "Zeta Inc", { sektor: "Utilities" })], [{ sym: "AAA.DE", n: "Alpha" }], new Map([["Energie", 0.4]]));
    pruef("Vorschlaege: nichts aus dem Depot, nichts gegen den Trend, fehlende Branche zuerst", V.map(x => x.sym).join() === "FFF,BBB");
    const k = (sym, kurs, q, korr) => ({ t: t(sym, sym), korr, rd: { kurs, waehrung: "EUR", gruppen: { "Qualität": q, "Bewertung": mitte } } });
    const A = M.brAuswahl([k("unter", 89, gut, 0), k("weg", 120, gut, 0), k("mies", 99, mies, 0), k("gleich", 99, gut, 0.9), k("streut", 99, gut, 0.1), k("nah", 101, gut, 0)]);
    pruef("Vorschlaege gegen den jetzigen Kurs geprueft, besser streuende zuerst", A.map(x => x.t.sym).join() === "nah,streut,gleich" && !A[0].zone);
    const KS = JSON.parse(require("fs").readFileSync(require("path").join(__dirname, "..", "data", "konrad_studie.json"), "utf8")), kippe = (f, v) => { const s = structuredClone(KS); f(s.regeln, v); return M.brBelege(s); };
    pruef("Belege: Saetze folgen den Zahlen", M.brBelege(null) === "" && kippe(r => { r.zone.m6.belegt = 1; }).includes("gab es nachweisbare") && kippe(r => { r.abwaerts.sturz.belegt = 0; }).includes("häufiger") === false && kippe(r => { r.abwaerts.sturz.belegt = 1; }).includes("häufiger"));
    const B = require("./build_bilanz.js"), TT = 864e5, T1 = Date.UTC(2024, 0, 1), reihe = f => { const c = Array.from({ length: 420 }, (_, i) => f(i)); return { t: c.map((_, i) => T1 + i * TT), o: c, h: c.map(x => x * 1.01), l: c.map(x => x * 0.99), c, a: c }; };
    const meth = Object.values(B.GRUPPEN).flat(), u = z => meth.map(() => z).join(""), faellt = reihe(i => 200 - i * 0.3), steigt = reihe(i => 100 + i * 0.02), lage = (k, z) => B.konradLage(u(z), meth, k, T1 + 300 * TT, M.brStimme);
    pruef("laufende Kontrolle ordnet ein wie Konrad", lage(faellt, "-") === "pruefen" && lage(faellt, "0") === "rest" && lage(steigt, "0") === "zone" && lage(steigt, "-") === "rest" && lage(steigt, ".") === null);
    const KK = {}, TI = {}; for (let i = 0; i < 12; i++) { KK["S" + i] = i < 5 ? faellt : steigt; TI["S" + i] = u(i < 5 ? "-" : "0"); }
    const kw = B.werteKonradAus([{ datum: "2024-10-27", am: T1 + 300 * TT, methoden: meth, titel: TI }], KK, M.brStimme);
    pruef("laufende Kontrolle: fallende Aktien liegen hinten, ein Zeitraum ist kein Urteil", kw.heute.pruefen === 5 && kw.heute.zone === 7 && kw.pruefen.monat.rendite.spanne < 0 && kw.pruefen.monat.tief.spanne < 0 && kw.pruefen.monat.rendite.urteil === "zu frueh");
    const quelle = [...require("fs").readFileSync(require("path").join(__dirname, "..", "rundum.js"), "utf8").matchAll(/dazu\("(Qualität|Bewertung|Wachstum)", "([^"]+)"/g)].filter(x => x[2] !== "Ausschüttungsrendite");
    pruef("jede Bilanzmethode ist ihrer Gruppe zugeordnet", quelle.length >= 15 && quelle.every(x => B.GRUPPEN[x[1]].includes(x[2])));
    const P = require("./punkte_befund.js"), wk = { ...reihe(i => 100 + 12 * Math.sin(i / 17) + 5 * Math.sin(i / 3.1) + i * 0.03) }, v = P.bereite(wk); let gleich = 0, n = 0;
    for (let d = 260; d < 420; d += 7) { const s = f => wk[f].slice(0, d + 1), a = M.analyse({ t: s("t"), o: s("o"), h: s("h"), l: s("l"), c: s("c"), a: s("a"), v: s("c"), meta: {} }, null, null), x = P.stuetze(wk, v, d); n++; gleich += nah(a.zones.entryLow, x.basis, 1e-6) && nah(a.s200, x.s200, 1e-6); }
    pruef("Rueckrechnung nimmt dieselbe Unterstuetzung wie die Seite", n > 20 && gleich === n); }

  console.log("Nischen");
  const N = JSON.parse(require("fs").readFileSync(require("path").join(__dirname, "..", "data", "nischen.json"), "utf8"));
  pruef("jede Tatsache hat Quelle, Adresse und Datum", N.nischen.every(n => n.fakten.length && n.fakten.every(x => x.q && /^https:/.test(x.u) && /^\d{4}-\d\d-\d\d$/.test(x.d))));
  pruef("jede Nische nennt Gegenargumente", N.nischen.every(n => n.dagegen.length >= 3));

  console.log(fehler ? `\n${fehler} Pruefung(en) fehlgeschlagen.` : "\nAlle Pruefungen bestanden.");
  process.exit(fehler ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
