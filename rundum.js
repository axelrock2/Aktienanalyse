"use strict";
/* =====================================================================
   Rundum-Blick: ein Titel, viele Analysemethoden, nebeneinander

   Zwei Teile:
     1. ladeBilanz()  Jahresabschluesse weltweit aus Yahoos Zeitreihen. Sie
        brauchen - anders als quoteSummary - keinen Anmeldeschluessel und kommen
        auf demselben Weg wie die Kurse.
     2. rundum()      reine Rechnung: eine Liste von Methoden mit Wert und
        Urteil. Wird im Browser UND von scripts/build_nischen.js benutzt.

   Bewusst KEINE Gesamtnote. Die Methoden widersprechen sich, weil sie
   Verschiedenes messen: Ein billiger Titel im Abwaertstrend ist fuer die
   Bewertung gut und fuer den Trend schlecht. Der Widerspruch ist die Auskunft.
   ===================================================================== */

const RD_POSTEN = {
  revenue: "OperatingRevenue", netIncome: "NetIncome", operatingIncome: "OperatingIncome", ebit: "EBIT",
  grossProfit: "GrossProfit", cashFlowOps: "OperatingCashFlow", capex: "CapitalExpenditure", fcf: "FreeCashFlow",
  totalAssets: "TotalAssets", totalLiabilities: "TotalLiabilitiesNetMinorityInterest", equity: "StockholdersEquity",
  currentAssets: "CurrentAssets", currentLiabilities: "CurrentLiabilities", longTermDebt: "LongTermDebt",
  totalDebt: "TotalDebt", cash: "CashAndCashEquivalents", retainedEarnings: "RetainedEarnings",
  liquide: "CashCashEquivalentsAndShortTermInvestments", minderheiten: "MinorityInterest",
  sharesOutstanding: "OrdinarySharesNumber", dividenden: "CashDividendsPaid", abschreibung: "ReconciledDepreciation",
};
const RD_TTM = ["revenue", "netIncome", "operatingIncome", "ebit", "fcf"];

/* Antwort -> { waehrung, reihen: {posten: {Jahr: Wert}}, ttm: {...}, evEbitda } */
function leseBilanz(d) {
  const erg = d && d.timeseries && d.timeseries.result;
  if (!Array.isArray(erg)) return null;
  const nach = {}; for (const [k, v] of Object.entries(RD_POSTEN)) nach[v] = k;
  const out = { waehrung: null, stichtag: null, reihen: {}, ttm: {}, evEbitda: null };
  for (const x of erg) {
    const typ = x.meta && x.meta.type && x.meta.type[0];
    const werte = (x[typ] || []).filter(w => w && w.reportedValue && isFinite(w.reportedValue.raw));
    if (!typ || !werte.length) continue;
    const letzter = werte[werte.length - 1];
    if (typ === "trailingEnterprisesValueEBITDARatio") { out.evEbitda = letzter.reportedValue.raw; continue; }
    const jaehrlich = typ.startsWith("annual"), k = nach[typ.replace(/^(annual|trailing)/, "")];
    if (!k) continue;
    if (!jaehrlich) { out.ttm[k] = letzter.reportedValue.raw; continue; }
    if (letzter.currencyCode && k !== "sharesOutstanding") out.waehrung = letzter.currencyCode;
    out.reihen[k] = {};
    for (const w of werte) {
      /* Stichtag Anfang Januar gehoert zum Vorjahr - wie im Python-Skript. */
      const jahr = new Date(Date.parse(w.asOfDate) - 14 * 86400000).getUTCFullYear();
      out.reihen[k][jahr] = w.reportedValue.raw;
    }
    if (k === "totalAssets") out.stichtag = letzter.asOfDate;
  }
  return out.reihen.totalAssets ? out : null;
}

function bilanzAdresse(symbol) {
  const typen = Object.values(RD_POSTEN).map(p => "annual" + p)
    .concat(RD_TTM.map(k => "trailing" + RD_POSTEN[k]), "trailingEnterprisesValueEBITDARatio");
  const jetzt = Math.floor(Date.now() / 86400000) * 86400, s = encodeURIComponent(symbol);
  return `https://query1.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/${s}`
    + `?symbol=${s}&type=${typen.join(",")}&period1=${jetzt - 5 * 366 * 86400}&period2=${jetzt}`;
}

/* Was keine gewoehnliche Aktie ist, obwohl die Kursquelle "EQUITY" meldet.
   Vorzugsaktien nach US-Art zahlen eine feste Ausschuettung. Ihr Preis hat mit dem
   Gewinn der Firma nichts zu tun: Fortis' Vorzugsaktie kam so auf ein KGV von 5,4.
   Deutsche Vorzuege (BMW, VW) nehmen am Gewinn teil und zaehlen hier nicht dazu.
   Fonds nur ohne Boersenkuerzel: Japans "Master Fund" sind Immobilienfirmen. */
function wertpapierArt(symbol, name = "") {
  if (/-P[A-Z]?(\.TO)?$/.test(symbol)) return "vorzug";
  if (/\bETF\b|exchange-traded/i.test(name)) return null;
  if (/preferred (stock|share|unit)/i.test(name)) return "vorzug";
  if (/\bwarrants?\b/i.test(name)) return "optionsschein";
  if (/\d%.*\b(notes?|nts|bds|debentures?)\b/i.test(name)) return "anleihe";
  if (/\bfund\b/i.test(name) && !/\./.test(symbol)) return "fonds";
  return null;
}
const RD_SONDER = {
  vorzug: "Vorzugsaktie mit fester Ausschüttung. Ihr Preis hängt vor allem am Zinsniveau, nicht am Gewinn der Firma. KGV, KBV und DCF würden hier falsche Schnäppchen zeigen und fehlen deshalb. Qualität und Wachstum gelten für die Firma und zeigen, wie sicher die Ausschüttung ist.",
  fonds: "Börsennotierter Fonds, keine Firma. Sein Gewinn schwankt mit den Kursen im Bestand, deshalb fehlen KGV, Wachstum und Bilanzkennzahlen. Wichtiger ist der Abstand zwischen Kurs und Fondsvermögen, den der Anbieter veröffentlicht.",
  anleihe: "Börsennotierte Anleihe, keine Aktie. Firmenkennzahlen sagen über ihren Preis wenig und fehlen deshalb. Entscheidend sind Zins, Laufzeit und Zahlungsfähigkeit.",
  optionsschein: "Optionsschein, keine Aktie. Firmenkennzahlen sagen über seinen Preis wenig und fehlen deshalb. Er kann wertlos verfallen.",
};
const rdArtVon = symbol => wertpapierArt(symbol, (DB.rows.find(r => r[0] === symbol) || [])[1]);

async function ladeBilanz(symbol) {
  const art = rdArtVon(symbol);
  if (art && art !== "vorzug") return null;
  const key = "bilanz2." + symbol, da = Cache.get(key, 24 * 3600 * 1000);
  const b = da ? (da === "none" ? null : da) : leseBilanz(await fetchJson(bilanzAdresse(symbol), d => d && d.timeseries));
  if (!da) Cache.set(key, b || "none");
  /* Nicht mit in den Speicher: Die Regel soll auch fuer schon Gemerktes gelten. */
  return b && art ? { ...b, ohneBoersenwert: true, evEbitda: null } : b;
}

/* Bank, Versicherer, Immobilien: Sie gliedern ihre Bilanz nicht nach kurz- und
   langfristig. Das ist verlaesslicher als der Branchenname - die Datenbank fuehrt
   den Softwareanbieter Palo Alto Networks unter "Financials". */
const rdFinanz = b => !b.reihen.currentAssets;

/* Boersenwert in Notierungswaehrung, oder null.
   Kurs mal Aktienzahl ist falsch, sobald ein Hinterlegungsschein mehrere Aktien
   verbrieft (BP: sechs) oder es mehrere Gattungen gibt. Geprueft wird deshalb
   gegen den Unternehmenswert, den Yahoo fuer EV/EBITDA selbst ansetzt. */
function rdBoersenwert(b, kurs, fx) {
  if (b.ohneBoersenwert) return null;
  const j = Math.max(...Object.keys(b.reihen.totalAssets).map(Number));
  const w = k => (b.reihen[k] || {})[j];
  const n = w("sharesOutstanding");
  if (!(n > 0) || !(kurs > 0) || !(fx > 0)) return null;
  const mw = n * kurs, ebitda = (b.ttm.ebit ?? w("ebit")) + (w("abschreibung") || NaN);
  if (b.evEbitda * ebitda > 0) {                 // gilt auch, wenn beide negativ sind
    const ev = mw / fx + (w("totalDebt") || 0) + (w("minderheiten") || 0) - (w("liquide") ?? w("cash") ?? 0), v = ev / (b.evEbitda * ebitda);
    return v > 0.55 && v < 1.75 ? mw : null;
  }
  if (!rdFinanz(b) && b.evEbitda != null) return null;
  /* Ohne Gegenprobe wenigstens die Groessenordnung pruefen. Berkshire meldet
     seine Aktienzahl in A-Aktien: Mit dem Kurs der B-Aktie waere das KGV 0,0. */
  const kbv = mw / fx / w("equity");
  return kbv > 0.1 && kbv < (rdFinanz(b) ? 5 : 40) ? mw : null;
}

/* Dieselbe Form wie ein Eintrag aus data/fundamentals.json, damit
   computeScores() beide Quellen gleich behandelt. fx: Bilanz -> Notierung. */
function rdEintrag(b, kurs, kursWaehrung, fx) {
  const j = Math.max(...Object.keys(b.reihen.totalAssets).map(Number));
  const sec = { waehrung: b.waehrung, _series: b.reihen, finanz: rdFinanz(b), source: "Yahoo Finance (Jahresabschlüsse)" };
  for (const k of Object.keys(b.reihen)) if (b.reihen[k][j] != null) sec[k] = b.reihen[k][j];
  return { sec, fx, markt: { marketCap: rdBoersenwert(b, kurs, fx), kursWaehrung } };
}

/* Kennzahlen in der Form, die analyse() und das Dossier erwarten. */
function rdKennzahlen(b, kurs, kursWaehrung, fx) {
  const e = rdEintrag(b, kurs, kursWaehrung, fx), s = e.sec, t = b.ttm;
  const mw = e.markt.marketCap, mwB = mw && fx ? mw / fx : null;
  const teil = (a, c) => (a != null && c > 0) ? a / c : null;
  /* Der Gewinn entsteht ueber das Jahr, also mit dem mittleren Eigenkapital. */
  const j = Math.max(...Object.keys(b.reihen.totalAssets).map(Number)), ekAlt = (b.reihen.equity || {})[j - 1];
  const ekMittel = s.equity > 0 && ekAlt > 0 ? (s.equity + ekAlt) / 2 : s.equity;
  const jahre = Object.keys(b.reihen.revenue || {}).map(Number).sort((a, c) => c - a);
  const um = t.revenue ?? s.revenue, ni = t.netIncome ?? s.netIncome, fcf = t.fcf ?? s.fcf;
  return {
    opMargin: teil(t.operatingIncome ?? s.operatingIncome, um), profitMargin: teil(ni, um), roe: teil(ni, ekMittel),
    debtToEquity: s.equity > 0 && s.totalDebt != null ? 100 * s.totalDebt / s.equity : null,
    fcf: fcf != null && fx ? fcf * fx : null, trailingPE: ni > 0 ? teil(mwB, ni) : null, forwardPE: null,
    divYield: s.dividenden != null && mwB ? Math.abs(s.dividenden) / mwB : null,
    marketCap: mw, peg: null, beta: null, pbRatio: teil(mwB, s.equity), psRatio: teil(mwB, um), evEbitda: b.evEbitda,
    sharesOut: s.sharesOutstanding ?? null,
    revGrowth: jahre.length > 1 && b.reihen.revenue[jahre[1]] > 0 ? b.reihen.revenue[jahre[0]] / b.reihen.revenue[jahre[1]] - 1 : null,
    targetMean: null, recommendation: null, quelle: "Yahoo Finance (Jahresabschlüsse), eigene Rechnung",
    kursWaehrung, finanz: s.finanz, verlust: ni < 0,
  };
}

/* ---------- Die Matrix ---------- */

/* Schwellen sind verbreitete Faustregeln, keine Messungen. Deshalb stehen sie an
   einer Stelle und in der Anzeige neben jedem Wert.
   [guenstig ab, unguenstig ab]; ist die erste Zahl kleiner, gilt "weniger ist besser". */
const RD_SCHWELLEN = {
  kgv: [15, 30], evebit: [12, 25], kbv: [1.5, 5], fcfr: [0.06, 0.02], dcf: [0.25, -0.25], cape: [20, 40], ziel: [0.15, 0],
  roe: [0.15, 0.05], marge: [0.02, -0.02], fscore: [0.75, 0.4], schuld: [2, 5],
  umsatz: [0.08, 0], gewinn: [0.08, 0], ausschuettung: [0.6, 1],
  mom: [0.1, -0.1], rel: [0.05, -0.05], vola: [0.22, 0.4], dd: [-0.25, -0.5], sharpe: [0.5, 0],
};
function rdUrteil(k, v) {
  if (v == null || !isFinite(v)) return null;
  const [gut, schlecht] = RD_SCHWELLEN[k];
  if (gut < schlecht) return v <= gut ? 1 : v >= schlecht ? -1 : 0;
  return v >= gut ? 1 : v <= schlecht ? -1 : 0;
}

/**
 * @param ein.lang    Kursreihe ueber fuenf Jahre
 * @param ein.bench   Vergleichsreihe in derselben Waehrung
 * @param ein.eintrag Bilanz (rdEintrag oder fundamentals.json), sonst null
 * @param ein.fund    Kennzahlen, sonst null
 * @param ein.rf      Zins der Kurswaehrung;  ein.rfBilanz: der Bilanzwaehrung, null wenn unbekannt
 * @param ein.kurz    Geldmarktzins je Monat (cpKurzzins), darf fehlen
 * @param ein.typ     EQUITY, ETF, MUTUALFUND, INDEX, CURRENCY, CRYPTOCURRENCY, FUTURE
 */
function rundum(ein) {
  const { lang, bench, eintrag, fund, rf, rfBilanz, typ, kurz, art } = ein;
  const c = lang.c, kurs = c[c.length - 1], M = [];
  const pz = (v, d = 0) => (v * 100).toFixed(d).replace(".", ",") + " %", zz = (v, d = 1) => v.toFixed(d).replace(".", ",");
  const da = v => v != null && isFinite(v);
  const dazu = (gruppe, name, v, form, urteil, text) =>
    M.push({ gruppe, name, wert: da(v) ? form(v) : null, urteil: da(v) ? urteil : null, text });

  if (art === "vorzug") dazu("Bewertung", "Ausschüttungsrendite", rdFonds(lang).ausschuettung, v => pz(v, 1), 0,
    "Ausschüttungen der letzten zwölf Monate gemessen am Kurs. Zum Vergleich: der Zins sicherer Anleihen. Eine hohe Rendite ist hier der Preis für Zins- und Ausfallrisiko.");
  if (typ === "EQUITY") {
    const f = fund || {}, s = (eintrag && eintrag.sec) || {}, ser = s._series || {};
    const fin = !!(s.finanz || f.finanz || istFinanzwert(s.sic));
    const sc = eintrag ? computeScores(eintrag, { rf: rfBilanz }) || {} : {};
    const mwB = marktwertBilanz(eintrag) ?? null;
    const j0 = Math.max(0, ...Object.keys(ser.totalAssets || {}).map(Number));
    const w = (k, i = 0) => (ser[k] || {})[String(j0 - i)];
    const ebit = s.ebit ?? s.operatingIncome;
    const netto = schuldenBilanz(eintrag).netto;

    const minus = f.verlust || (f.trailingPE == null && s.netIncome < 0);
    dazu("Bewertung", "KGV", minus ? 0 : f.trailingPE, v => minus ? "Verlust" : zz(v), minus ? -1 : rdUrteil("kgv", f.trailingPE), "Kurs je Euro Jahresgewinn. Günstig bis 15, teuer ab 30.");
    const eve = !fin && mwB && ebit > 0 && netto != null ? (mwB + netto + (s.minderheiten || 0)) / ebit : null;
    dazu("Bewertung", "EV/EBIT", eve, zz, rdUrteil("evebit", eve), "Unternehmenswert samt Schulden je Euro Betriebsgewinn. Letztes Geschäftsjahr. Günstig bis 12, teuer ab 25.");
    const kbv = mwB && s.equity > 0 ? mwB / s.equity : f.pbRatio;
    dazu("Bewertung", "KBV", kbv, zz, rdUrteil("kbv", kbv), "Börsenwert je Euro Eigenkapital. Günstig bis 1,5, teuer ab 5. Bei Software und Marken wenig aussagekräftig.");
    const fcfB = s.fcf ?? (s.cashFlowOps != null && s.capex != null ? s.cashFlowOps - Math.abs(s.capex) : null);
    const fy = fin ? null : f.fcf != null && f.marketCap > 0 ? f.fcf / f.marketCap : mwB && fcfB != null ? fcfB / mwB : null;
    dazu("Bewertung", "FCF-Rendite", fy, v => pz(v, 1), rdUrteil("fcfr", fy), "Freier Cashflow gemessen am Börsenwert. Gut ab 6 %, schwach unter 2 %.");
    const dcf = sc.dcf && !sc.dcf.grund ? sc.dcf.abstand : null;
    dazu("Bewertung", "DCF", dcf, v => (v > 0 ? "+" : "") + pz(v), rdUrteil("dcf", dcf),
      sc.dcf && sc.dcf.grund ? sc.dcf.grund : "Modellwert gegen Kurs. Hängt stark an Zins und Wachstum." + (sc.dcf ? " " + dcfBasisText(sc.dcf) + " " + dcfImKursText(sc.dcf) : ""));
    const cape = cpCape(eintrag && eintrag.cape, mwB, null);
    dazu("Bewertung", "Zyklusbereinigtes KGV", cape && cape.wert, zz, cape ? rdUrteil("cape", cape.wert) : null, "Nach Shiller, Gewinnschnitt bis zu zehn Jahre. Günstig bis 20, teuer ab 40.");
    const ziel = f.targetMean > 0 ? f.targetMean / kurs - 1 : null;
    dazu("Bewertung", "Analystenziel", ziel, v => (v > 0 ? "+" : "") + pz(v), rdUrteil("ziel", ziel), "Durchschnitt der Kursziele. Analysten sind im Schnitt zu optimistisch.");

    dazu("Qualität", "Eigenkapitalrendite", f.roe, v => pz(v, 1), rdUrteil("roe", f.roe), "Gewinn je Euro Eigenkapital. Stark ab 15 %, schwach unter 5 %.");
    const mg = i => w("operatingIncome", i) != null && w("revenue", i) > 0 ? w("operatingIncome", i) / w("revenue", i) : null;
    /* Bei kaum Umsatz ist die Marge keine Groesse mehr: Compagnie du Cambodge kam
       auf -8712 Prozentpunkte. Ueber 100 % vom Umsatz gibt es deshalb keinen Trend. */
    const dm = !fin && mg(0) != null && mg(2) != null && Math.abs(mg(0)) <= 1 && Math.abs(mg(2)) <= 1 ? mg(0) - mg(2) : null;
    dazu("Qualität", "Margentrend", dm, v => (v > 0 ? "+" : "") + zz(v * 100) + " Pp", rdUrteil("marge", dm), "Veränderung der operativen Marge über zwei Jahre.");
    const fs = sc.piotroskiMax ? sc.piotroski / sc.piotroskiMax : null;
    dazu("Qualität", "Piotroski", fs, () => `${sc.piotroski} von ${sc.piotroskiMax}`, rdUrteil("fscore", fs), "Neun Ja-Nein-Fragen an die Bilanz: Wird das Unternehmen gesünder?");
    dazu("Qualität", "Altman Z", sc.altmanZ, zz, { sicher: 1, grau: 0, kritisch: -1 }[sc.altmanZone] ?? null, "Abstand zur Zahlungsunfähigkeit. Nicht für Banken und Versicherer.");
    const nd = !fin && netto != null && ebit > 0 ? Math.max(0, netto) / ebit : null;
    dazu("Qualität", "Schulden", nd, v => v === 0 ? "keine Nettoschuld" : zz(v) + " × EBIT", rdUrteil("schuld", nd), "Jahre, bis der Betriebsgewinn die Nettoschulden tilgt. Gut bis 2, hoch ab 5.");

    /* War der Gewinn im Startjahr groesser als der Umsatz, lebte die Firma von Beteiligungen.
       Wachstum ab einem Rest-Umsatz sagt dann nichts (Compagnie du Cambodge: +782 % im Jahr). */
    const cagr = k => { for (const n of [3, 2]) if (w(k) > 0 && w(k, n) > 0 && !(k === "revenue" && w("netIncome", n) > w(k, n))) return Math.pow(w(k) / w(k, n), 1 / n) - 1; return null; };
    const ug = cagr("revenue"), gg = cagr("netIncome");
    dazu("Wachstum", "Umsatz p. a.", ug, v => pz(v, 1), rdUrteil("umsatz", ug), "Mittel über bis zu drei Jahre. Stark ab 8 %.");
    dazu("Wachstum", "Gewinn p. a.", gg, v => pz(v, 1), rdUrteil("gewinn", gg), "Mittel über bis zu drei Jahre. Ohne Wert, wenn ein Jahr Verlust brachte.");
    const dv = w("dividenden") != null && w("netIncome") > 0 ? Math.abs(w("dividenden")) / w("netIncome") : null;
    dazu("Wachstum", "Ausschüttungsquote", dv, v => v > 3 ? "über 300 %" : pz(v), dv === 0 ? 0 : rdUrteil("ausschuettung", dv), "Anteil des Gewinns, der als Dividende abfließt. Ab 100 % zahlt die Substanz.");
  }

  const ku = cpKurse(lang), g50 = sma(c, 50), g200 = sma(c, 200);
  const ab = g200 ? kurs / g200 - 1 : null;
  dazu("Trend", "Kurs zur 200-Tage-Linie", ab, v => (v > 0 ? "+" : "") + pz(v, 1), ab > 0.02 ? 1 : ab < -0.02 ? -1 : 0, "Über der Linie gilt als Aufwärtstrend.");
  const kr = g50 && g200 ? g50 / g200 - 1 : null;
  dazu("Trend", "50 gegen 200 Tage", kr, v => (v > 0 ? "+" : "") + pz(v, 1), kr > 0.01 ? 1 : kr < -0.01 ? -1 : 0, "Steht der kurze Schnitt über dem langen, trägt der Trend.");
  const mac = dsMacd(c.slice(-300));
  dazu("Trend", "MACD", mac && mac.hist / kurs, () => mac.hist > 0 ? "steigend" : "fallend", mac && mac.hist > 0 ? 1 : -1, "Beschleunigt der Kurs oder verliert er Schwung? Wechselt häufig.");
  const rsi = rsi14(c.slice(-260));
  dazu("Trend", "RSI", rsi, v => String(Math.round(v)), rsi > 70 ? -1 : rsi < 30 ? 1 : 0, "Über 70 überhitzt, unter 30 ausverkauft. In starken Trends lange irreführend.");
  const bo = dsBoll(c);
  dazu("Trend", "Bollinger-Band", bo && bo.pctB, v => pz(v), bo && bo.pctB > 1 ? -1 : bo && bo.pctB < 0 ? 1 : 0, "Lage im üblichen Schwankungsband: 0 % unterer, 100 % oberer Rand.");
  const mo = cpMomentum(lang, bench), m12 = mo.fenster[0].rendite;
  dazu("Trend", "Momentum 12-1", m12, v => (v > 0 ? "+" : "") + pz(v), rdUrteil("mom", m12), "Rendite der letzten zwölf Monate ohne den jüngsten.");
  dazu("Trend", "Gegen den Vergleichsindex", mo.relativ, v => (v > 0 ? "+" : "") + pz(v), rdUrteil("rel", mo.relativ), "Dasselbe Fenster, abzüglich des Vergleichsindex.");

  const ri = cpRisiko(lang, bench), cm = cpCapm(lang, bench, rf, kurz);
  dazu("Risiko", "Schwankung", ri.volaKurz, v => pz(v), rdUrteil("vola", ri.volaKurz), "Im letzten Jahr, aufs Jahr gerechnet. Ruhig bis 22 %, heftig ab 40 %.");
  const tief = ri.drawdown && ri.drawdown.tiefe;
  dazu("Risiko", "Größter Rückgang", tief, v => pz(v), rdUrteil("dd", tief), `Vom Hoch zum Tief in ${zz((lang.t[lang.t.length - 1] - lang.t[0]) / 31557600000, 0)} Jahren.`);
  const sh = cm.grund ? null : cm.sharpe;
  dazu("Risiko", "Sharpe", sh, v => zz(v, 2), rdUrteil("sharpe", sh), "Ertrag über dem sicheren Zins je Einheit Schwankung. Gut ab 0,5.");
  dazu("Risiko", "Beta", cm.grund ? null : cm.beta, v => zz(v, 2), 0, "Mitlauf mit dem Markt: 1 heißt gleich stark. Weder gut noch schlecht, deshalb immer neutral.");

  const gruppen = {};
  for (const m of M) {
    const g = gruppen[m.gruppe] ||= { fuer: 0, neutral: 0, gegen: 0, leer: 0 };
    g[m.urteil == null ? "leer" : m.urteil > 0 ? "fuer" : m.urteil < 0 ? "gegen" : "neutral"]++;
  }
  return { methoden: M, gruppen, kurs, waehrung: lang.meta.currency, typ, stand: lang.t[lang.t.length - 1],
           kurz: { kgv: fund && fund.trailingPE, m12, vola: ri.volaKurz, sharpe: sh } };
}

/* Renditen und Kosten fuer ETFs und Fonds. */
function rdFonds(lang, welt) {
  const k = cpKurse(lang), t = lang.t, ende = t.length - 1;
  const seit = jahre => {
    const ziel = t[ende] - jahre * 31557600000;
    if (t[0] > ziel + 20 * 86400000) return null;
    const i = t.findIndex(x => x >= ziel), r = k[ende] / k[i];
    return Math.pow(r, 1 / jahre) - 1;
  };
  const p = welt ? cpPaare(cpMonate(lang), cpMonate(welt)) : null;
  const diff = p && p.a.length >= 24 ? p.a.map((x, i) => x - p.b[i]) : null;
  const i1 = Math.max(0, ende - 252);
  return { r1: seit(1), r3: seit(3), r5: seit(5), abweichung: diff ? cpStd(diff) * Math.sqrt(12) : null,
           korr: diff ? cpRegression(p.a, p.b).korr : null,
           ausschuettung: ende > 252 ? k[ende] / k[i1] / (lang.c[ende] / lang.c[i1]) - 1 : null };
}

/* ---------- Laden und Zeigen (nur im Browser) ---------- */

/* Faktor Bilanzwaehrung -> Notierungswaehrung (Pence beachtet). */
async function rdFx(von, nach) {
  if (!von || !nach) return null;
  const a = fxBase(von), b = fxBase(nach);
  const r = a === b ? 1 : await fxFetchPair(a, b).catch(() => null);
  return r ? r / fxScale(nach) : null;
}

/* Bilanz: erst die taegliche Datei, sonst die Jahresabschluesse von Yahoo. */
async function rdBilanzEintrag(item, chart) {
  await Fundamentals.load();
  const e = Fundamentals.get(item.s);
  if (e && e.sec) return e;
  const b = await ladeBilanz(item.s).catch(() => null), w = chart.meta.currency;
  return b ? rdEintrag(b, chart.c[chart.c.length - 1], w, await rdFx(b.waehrung, w)) : null;
}

const rdFertig = new Map(), rdStaende = new Map();
function rundumFuer(item) {
  if (!rdFertig.has(item.s)) {
    const st = stand(7), p = rdLade(item, st);
    rdStaende.set(item.s, st);
    rdFertig.set(item.s, p);
    p.catch(() => rdFertig.delete(item.s));
  }
  return rdFertig.get(item.s);
}
async function rdLade(item, st = stand(7)) {
  const lang = await st.folge(loadChart(item.s, "5y"));
  const typ = lang.meta.instrumentType || "EQUITY", w = lang.meta.currency;
  const kurs = lang.c[lang.c.length - 1], art = typ === "EQUITY" ? rdArtVon(item.s) : null;
  const [bench, rf, lokal] = await Promise.all([
    st.folge(typ === "EQUITY" ? cpBenchmark(item.s, w)
      : loadChart("ACWI", "5y").then(x => inWaehrung(x, w, "5y")).then(reihe => ({ reihe, name: "MSCI ACWI (Welt)" })).catch(() => ({ reihe: null, name: "–" }))),
    st.folge(cpRfFuer(w)), st.folge(typ === "EQUITY" ? Fundamentals.marktKennzahlen(item.s, w).catch(() => null) : null)]);
  let eintrag = null, rfBilanz = null, fund = lokal;
  if (typ === "EQUITY") {
    eintrag = await st.folge(rdBilanzEintrag(item, lang));
    /* Nicht ueber loadFundamentals: das holte die Kurse ein zweites Mal, und die
       freie Quelle laesst nur wenige Abrufe je Minute zu. */
    if (!fund) { const b = await ladeBilanz(item.s).catch(() => null); if (b) fund = rdKennzahlen(b, kurs, w, await rdFx(b.waehrung, w)); }
    st.weiter();
    rfBilanz = await st.folge(cpRfBilanz(eintrag));
  }
  const erg = rundum({ lang, bench: bench.reihe, eintrag, fund, rf: rf.wert, rfBilanz, typ, kurz: rf.kurz, art });
  erg.art = art;
  erg.index = bench.name;
  if (typ === "ETF" || typ === "MUTUALFUND") erg.fonds = rdFonds(lang, bench.reihe);
  return erg;
}

const RD_ART = { EQUITY: "Aktie", ETF: "ETF", MUTUALFUND: "Investmentfonds", INDEX: "Index", CURRENCY: "Währungspaar", CRYPTOCURRENCY: "Kryptowährung", FUTURE: "Terminkontrakt" };
const rdZeichen = u => u == null ? ["leer", "–", "keine Daten"] : u > 0 ? ["fuer", "▲", "spricht dafür"] : u < 0 ? ["gegen", "▼", "spricht dagegen"] : ["neutral", "●", "neutral"];

function rdPunkte(g) {
  if (!g) return `<span class="rd-na">–</span>`;
  const t = `${g.fuer} dafür, ${g.neutral} neutral, ${g.gegen} dagegen, ${g.leer} ohne Daten`;
  return `<span class="rd-pk" title="${t}" aria-label="${t}">${["fuer", "neutral", "gegen"].map(k =>
    g[k] ? `<i class="rd-${k}">${{ fuer: "▲", neutral: "●", gegen: "▼" }[k]}${g[k]}</i>` : "").join("") || "–"}</span>`;
}

function rundumHtml(e) {
  const gruppen = [...new Set(e.methoden.map(m => m.gruppe))];
  const f = e.fonds, pz = (v, d = 1) => v == null ? "–" : (v * 100).toFixed(d).replace(".", ",") + " %";
  return `${RD_SONDER[e.art] ? `<div class="notice">${RD_SONDER[e.art]}</div>` : ""}${f ? `<div class="kv">
      <div class="k"><span>Rendite 1 Jahr</span><b>${pz(f.r1)}</b></div>
      <div class="k"><span>Rendite 3 Jahre p. a.</span><b>${pz(f.r3)}</b></div>
      <div class="k"><span>Rendite 5 Jahre p. a.</span><b>${pz(f.r5)}</b></div>
      <div class="k"><span>Ausschüttung 12 Monate</span><b>${pz(f.ausschuettung)}</b></div>
      <div class="k"><span>Gleichlauf mit dem Weltindex</span><b>${f.korr == null ? "–" : f.korr.toFixed(2).replace(".", ",")}</b></div>
      <div class="k"><span>Abweichung vom Weltindex p. a.</span><b>${pz(f.abweichung)}</b></div>
    </div>
    <div class="rd-ter"><label>Laufende Kosten (TER) laut Factsheet
      <input type="number" class="rd-terin" min="0" max="5" step="0.01" placeholder="0,20" inputmode="decimal"> % im Jahr</label>
      <output class="rd-terout">Kosten eintragen: Dann steht hier, was sie über 20 Jahre ausmachen. Eine freie, verlässliche Quelle für die TER gibt es nicht.</output></div>` : ""}
  <div class="rd-gruppen">${gruppen.map(g => `<section class="rd-g"><h4>${esc(g)} ${rdPunkte(e.gruppen[g])}</h4>
    ${e.methoden.filter(m => m.gruppe === g).map(m => { const [k, z, t] = rdZeichen(m.urteil);
      return `<details class="rd-m"><summary><i class="rd-${k}" title="${t}" aria-label="${t}">${z}</i><span>${esc(m.name)}</span><b>${esc(m.wert ?? "–")}</b></summary><p>${esc(m.text)}</p></details>`; }).join("")}
  </section>`).join("")}</div>
  <p class="cp-fuss">▲ spricht dafür · ● neutral · ▼ spricht dagegen · – keine Daten. Die Schwellen sind verbreitete Faustregeln, ob sie etwas vorhersagen, misst die Trefferbilanz im Bereich Chancen seit dem 30.12.2026. Eine Gesamtnote fehlt mit Absicht: Die Methoden messen Verschiedenes und dürfen sich widersprechen. Vergleich: ${esc(e.index || "–")}. Keine Anlageberatung.</p>`;
}

function rundumVerdrahte(box) {
  const ein = box.querySelector(".rd-terin"), aus = box.querySelector(".rd-terout");
  if (ein) ein.addEventListener("input", () => {
    const t = parseFloat(ein.value.replace(",", ".")) / 100;
    if (!(t >= 0 && t < 0.05)) { aus.textContent = "Bitte einen Wert zwischen 0 und 5 eingeben."; return; }
    const ohne = 10000 * Math.pow(1.06, 20), mit = 10000 * Math.pow(1.06 * (1 - t), 20);
    aus.textContent = `Aus 10.000 € werden in 20 Jahren bei angenommenen 6 % im Jahr ${Math.round(mit).toLocaleString("de-DE")} € statt ${Math.round(ohne).toLocaleString("de-DE")} €. Die Kosten nehmen ${Math.round(ohne - mit).toLocaleString("de-DE")} €.`;
  });
}

async function rundumZeige(item) {
  const box = document.getElementById("rd-out");
  if (!box) return;
  try {
    const p = rundumFuer(item);
    zeigeStand(box, rdStaende.get(item.s), "Alle Methoden werden gerechnet");
    const e = await p;
    if (currentItem !== item || !box.isConnected) return;
    box.className = ""; box.innerHTML = rundumHtml(e); rundumVerdrahte(box);
  } catch (err) {
    box.className = ""; box.innerHTML = `<p class="cp-leer">Der Rundum-Blick ließ sich nicht laden: ${esc(err.message)}</p>`;
  }
}

/* Vergleichstabelle. zeilen: [{s, n, grund?, erg?}] - ohne erg wird nachgeladen. */
function rundumTabelle(box, zeilen, laden = 4) {
  const G = ["Bewertung", "Qualität", "Wachstum", "Trend", "Risiko"];
  const pz = v => v == null ? "–" : (v * 100).toFixed(0) + " %";
  const inhalt = e => G.map(g => `<td>${rdPunkte(e.gruppen[g])}</td>`).join("")
    + `<td class="r">${e.kurz.kgv ? e.kurz.kgv.toFixed(0) : "–"}</td><td class="r">${pz(e.kurz.m12)}</td><td class="r">${pz(e.kurz.vola)}</td>`;
  box.innerHTML = `<div class="rd-tw"><table class="rd-t"><thead><tr><th>Titel</th>${G.map(g => `<th>${g}</th>`).join("")}<th class="r">KGV</th><th class="r">12-1</th><th class="r">Schwankung</th></tr></thead><tbody></tbody></table></div>
    <button class="nb-more" hidden></button>`;
  const tb = box.querySelector("tbody"), mehr = box.querySelector(".nb-more");
  const reihen = zeilen.map(z => {
    const tr = document.createElement("tr");
    tr.innerHTML = `<td><button class="rd-open"><b>${esc(z.n)}</b><small>${esc(z.s)}${z.art ? " · " + esc(z.art) : ""}</small></button>${z.grund ? `<p>${esc(z.grund)}</p>` : ""}</td>`
      + (z.erg ? inhalt(z.erg) : `<td colspan="8" class="rd-na">noch nicht gerechnet</td>`);
    tr.querySelector(".rd-open").onclick = () => openDetail(z);
    tb.append(tr);
    return { z, tr };
  });
  const offen = reihen.filter(r => !r.z.erg);
  const weiter = n => {
    offen.splice(0, n).forEach(r => {
      const zelle = r.tr.querySelector(".rd-na"); zelle.textContent = "wartet …";
      Queue.push(async () => {
        if (!r.tr.isConnected) return;
        try { const p = rundumFuer(r.z); textStand(zelle, rdStaende.get(r.z.s), "wird gerechnet …"); const e = await p; zelle.remove(); r.tr.insertAdjacentHTML("beforeend", inhalt(e)); }
        catch (err) {
          zelle.innerHTML = `Die freie Datenquelle bremst gerade. <button class="ch-btn">Erneut versuchen</button>`;
          zelle.querySelector("button").onclick = () => { offen.unshift(r); weiter(1); };
        }
      }, "entdecken");
    });
    mehr.hidden = !offen.length;
    mehr.textContent = `Weitere ${Math.min(4, offen.length)} Titel rechnen`;
  };
  mehr.onclick = () => weiter(4);
  weiter(laden);
}
