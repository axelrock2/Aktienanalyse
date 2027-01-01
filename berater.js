/* Depotblick: ein erfundener Berater mit festen Regeln. Gleiche Daten, gleiches Ergebnis.

   Er ordnet ein, er raet nicht: keine Aufforderung zu Kauf oder Verkauf, sondern was die
   Zahlen dafuer und dagegen sagen und was die Einordnung aendern wuerde. Alles rechnet im
   Browser, das Depot verlaesst ihn nicht.

   Was seine Kursregeln taugen, steht in data/konrad_studie.json (scripts/konrad_befund.js):
   Sie trennen ruhige von riskanten Aktien, aber nicht gute von schlechten Renditen. Deshalb
   ist die Einstiegszone kein gruenes Signal. Die ganzen Regeln prueft build_bilanz.js laufend.

   Zwei Dinge laesst er absichtlich weg: den Einstand (was du bezahlt hast, sagt nichts ueber
   die Aussichten) und die Punktzahl des Chancenraums (die Trefferbilanz findet bei ihr
   bisher keinen Nutzen). */
"use strict";
const BR_LAGE = {
  pruefen: ["gegen", "Überprüfen"], zone: ["neutral", "In der Einstiegszone"],
  plan: ["neutral", "Im Plan"], offen: ["leer", "Nicht einzuordnen"],
};
const brPz = (v, d = 0) => (v * 100).toLocaleString("de-DE", { maximumFractionDigits: d, minimumFractionDigits: d }) + " %";
const BR_NAME = { "Qualität": "die Qualität", "Bewertung": "die Bewertung", "Wachstum": "das Wachstum" }, brNamen = l => brListe(l.map(k => BR_NAME[k]));
const brListe = l => l.length < 2 ? l.join("") : l.slice(0, -1).join(", ") + " und " + l.at(-1);

/** Stimme einer Gruppe von Methoden: 1 dafuer, -1 dagegen, 0 gemischt, null zu wenig Daten. */
function brStimme(g) {
  const K = AK_CONFIG.berater, n = g ? g.fuer + g.neutral + g.gegen : 0;
  if (n < K.minMethoden) return null;
  const s = (g.fuer - g.gegen) / n;
  return s >= K.stimme ? 1 : s <= -K.stimme ? -1 : 0;
}

/**
 * Eine Position einordnen.
 * @param ein.a        Ergebnis von analyse(), null bei zu kurzer Kursgeschichte
 * @param ein.rd       Ergebnis von rundum(), null wenn nicht ladbar
 * @param ein.gewicht  Anteil am Depotwert
 * @param ein.geld     Betrag als Text, in der Waehrung der Notierung
 */
function brPosition({ a, rd, gewicht, geld }) {
  const K = AK_CONFIG.berater, typ = rd ? rd.typ : null, aus = { lage: "offen", satz: "", wende: "", fuer: [], gegen: [], stimmen: {} };
  if (rd) {
    for (const k in rd.gruppen) aus.stimmen[k] = brStimme(rd.gruppen[k]);
    const nimm = u => rd.methoden.filter(m => m.urteil === u && m.wert != null).map(m => ({ name: m.name, wert: m.wert, gruppe: m.gruppe }));
    aus.fuer = nimm(1); aus.gegen = nimm(-1);
  }
  if (typ === "CRYPTOCURRENCY") {
    aus.satz = "Keine Gewinne, keine Bilanz: Ein Wert lässt sich nicht berechnen. Es bleiben Kurs und Schwankung.";
    return aus;
  }
  if (!a || !a.s200 || !rd) { aus.satz = !a || !a.s200 ? "Zu kurz an der Börse für ein Urteil über Trend und Zonen." : "Die Kennzahlen waren gerade nicht abrufbar."; return aus; }
  if (typ !== "EQUITY" || rd.art) {
    aus.lage = "plan";
    aus.satz = rd.art ? "Kein gewöhnliches Stammpapier, deshalb nur nach Kurs und Gewicht betrachtet."
      : "Ein Fonds streut selbst. Ein fallender Kurs ist hier kein Grund für eine neue Prüfung, wichtig sind Gewicht und Kosten.";
    return aus;
  }
  const s = aus.stimmen, z = a.zones, abwaerts = a.price < a.s200 && a.s50 != null && a.s50 < a.s200;
  const schwach = ["Qualität", "Bewertung", "Wachstum"].filter(k => s[k] === -1), stark = ["Qualität", "Bewertung", "Wachstum"].filter(k => s[k] === 1);
  const bilanz = s["Qualität"] != null || s["Bewertung"] != null;
  const nah = isFinite(z.entryLow) && a.price <= z.entryLow * (1 + K.zonenbreite);
  const zone = isFinite(z.entryLow) ? `${geld(z.entryLow)} bis ${geld(z.entryLow * (1 + K.zonenbreite))}` : null;
  if (!bilanz) {
    aus.satz = `Keine Bilanzdaten gefunden. Der Kurs steht ${a.price >= a.s200 ? "über" : "unter"} der 200-Tage-Linie, mehr lässt sich nicht sagen.`;
    return aus;
  }
  if (abwaerts && schwach.length) {
    aus.lage = "pruefen";
    aus.satz = `Der Trend zeigt abwärts, und ${brNamen(schwach)} ${schwach.length > 1 ? "sprechen" : "spricht"} ebenfalls dagegen. Stimmt der Grund noch, aus dem du die Aktie hältst?`;
    aus.wende = `Ändert sich, wenn der Kurs wieder über die 200-Tage-Linie bei ${geld(a.s200)} steigt.`;
  } else if (nah && a.trendUp && !schwach.length && gewicht < K.klumpen) {
    aus.lage = "zone";
    aus.satz = `Der Kurs liegt an der Unterstützung (${zone}), der Trend steigt${stark.length ? `, und ${brNamen(stark)} ${stark.length > 1 ? "sprechen" : "spricht"} dafür` : ", und die Bilanz spricht nicht dagegen"}.`;
    aus.wende = `Hinfällig unter ${geld(z.stop)}.`;
  } else {
    aus.lage = "plan";
    aus.satz = abwaerts ? `Der Trend zeigt abwärts, die Bilanz bisher nicht.`
      : schwach.length ? `Der Kurs hält sich, aber ${brNamen(schwach)} ${schwach.length > 1 ? "sprechen" : "spricht"} dagegen.`
      : nah && gewicht >= K.klumpen ? `Der Kurs liegt in der Zone, die Position ist mit ${brPz(gewicht)} aber schon groß.`
      : nah ? "Der Kurs liegt an der Unterstützung, aber der Trend steigt nicht." : "Nichts Auffälliges in Trend, Bewertung und Bilanz.";
    aus.wende = abwaerts || a.price < a.s200 ? `Die 200-Tage-Linie liegt bei ${geld(a.s200)}.` : !nah && zone ? `Die Einstiegszone liegt bei ${zone}.` : "";
  }
  return aus;
}

/**
 * Das Depot als Ganzes. Liefert Befunde, der gewichtigste zuerst.
 * @param zeilen [{sym,n,value,sec,typ}]   @param risiko Ergebnis von cpPortfolio
 */
function brDepot(zeilen, risiko) {
  const K = AK_CONFIG.berater, summe = zeilen.reduce((s, z) => s + z.value, 0), B = [];
  if (!(summe > 0)) return { befunde: B, sektoren: new Map(), summe: 0 };
  const einzel = zeilen.filter(z => z.typ === "EQUITY"), anteil = l => l.reduce((s, z) => s + z.value, 0) / summe;
  const dazu = (was, art, titel, text) => B.push({ was, art, titel, text });
  const gross = einzel.filter(z => z.value / summe >= K.klumpen).sort((a, b) => b.value - a.value);
  if (gross.length) dazu("klumpen", "gegen", gross.length > 1 ? "Große Einzelpositionen" : "Große Einzelposition",
    `${brListe(gross.map(z => `${z.n} (${brPz(z.value / summe)})`))}. Gewöhnliche Fonds dürfen höchstens ${brPz(K.klumpen)} in eine einzelne Firma stecken, damit ein Fehlgriff nicht das Ganze trifft.`);
  const sektoren = new Map();
  /* Die Quellen nennen Branchen verschieden (Technology, Information Technology); erst uebersetzt sind sie gleich. */
  einzel.forEach(z => z.sec && sektoren.set(dt(z.sec), (sektoren.get(dt(z.sec)) || 0) + z.value / summe));
  const [sek] = [...sektoren].sort((a, b) => b[1] - a[1]);
  if (sek && sek[1] >= K.sektor) dazu("branche", "gegen", "Schwerpunkt in einer Branche", `${sek[0]} macht ${brPz(sek[1])} des Depots aus. Schlechte Nachrichten für die Branche treffen dann vieles zugleich.`);
  const kr = anteil(zeilen.filter(z => z.typ === "CRYPTOCURRENCY"));
  if (kr >= K.krypto) dazu("krypto", "gegen", "Hoher Kryptoanteil", `${brPz(kr)} liegen in Kryptowährungen. Sie schwanken meist mehrfach so stark wie Aktien.`);
  if (risiko && !risiko.grund) {
    const s = risiko.eintraege.filter(e => e.ueberhang >= AK_CONFIG.portfolio.ueberhangWarnung);
    if (s.length) dazu("risiko", "neutral", "Wer das Depot bewegt", `${brListe(s.map(e => `${e.name} (${brPz(e.anteil)} des Risikos bei ${brPz(e.gewicht)} Gewicht)`))}.`);
    const P = [];
    risiko.korr.forEach((z, i) => z.forEach((v, j) => { if (j > i && v >= K.gleichlauf) P.push([v, risiko.symbole[i], risiko.symbole[j]]); }));
    const name = s => (zeilen.find(z => z.sym === s) || {}).n || s;
    P.sort((a, b) => b[0] - a[0]);
    if (P.length) dazu("gleichlauf", "neutral", "Laufen fast gleich", `${brListe(P.slice(0, 3).map(p => `${name(p[1])} mit ${name(p[2])}`))}. Zusammen streuen sie kaum mehr als eine Position allein.`);
  }
  const klein = zeilen.filter(z => z.value / summe < K.klein);
  if (klein.length >= 3) dazu("klein", "neutral", "Viele Kleinstpositionen", `${klein.length} Positionen liegen unter ${brPz(K.klein)}. Selbst eine Verdopplung würde das Depot kaum bewegen, im Blick behalten musst du sie trotzdem.`);
  const fonds = anteil(zeilen.filter(z => z.typ === "ETF" || z.typ === "MUTUALFUND"));
  if (!B.some(b => b.art === "gegen")) dazu("", "fuer", "Kein Klumpen", `Keine Einzelaktie über ${brPz(K.klumpen)}, keine Branche über ${brPz(K.sektor)}${fonds > 0 ? `, ${brPz(fonds)} in Fonds` : ""}.`);
  return { befunde: B, sektoren, summe };
}

/** Vorauswahl aus dem Chancenraum: gehandelt, Stammaktie, Trend auf, noch nicht im Depot. */
function brVorauswahl(titel, depot, sektoren) {
  const K = AK_CONFIG.berater, habe = new Set(depot.flatMap(z => [z.sym, suKern(z.n)]).filter(Boolean));
  const lage = t => t.lage === "in_zone" ? 0 : 1, sek = t => sektoren.get(dt(t.sektor)) || 0;
  return titel.filter(t => t.trend_auf && !t.selten && t.crv >= K.crv && !wertpapierArt(t.sym, t.name) && !habe.has(t.sym) && !habe.has(suKern(t.name)))
    .sort((a, b) => lage(a) - lage(b) || sek(a) - sek(b) || b.crv - a.crv).slice(0, K.kandidaten);
}
/** Endauswahl: Bilanz und Bewertung duerfen nicht dagegen sprechen. Zuerst, was am besten streut:
    Das ist Rechnung, die Lage in der Zone dagegen sagt nichts ueber die Rendite. */
function brAuswahl(kandidaten) {
  const K = AK_CONFIG.berater;
  /* Die Liste ist von heute frueh: Es zaehlt der jetzige Kurs. */
  const oben = k => k.t.einstieg_tief * (1 + K.zonenbreite);
  return kandidaten.filter(k => k.rd && k.rd.waehrung === k.t.waehrung && k.rd.kurs > k.t.stop && k.rd.kurs <= oben(k) * 1.05).map(k => ({ ...k, oben: oben(k), zone: k.rd.kurs <= oben(k) })).filter(k => ["Qualität", "Bewertung"].every(g => brStimme(k.rd.gruppen[g]) !== -1) && ["Qualität", "Bewertung"].some(g => brStimme(k.rd.gruppen[g]) != null))
    .sort((a, b) => (a.korr ?? 1) - (b.korr ?? 1) || b.zone - a.zone).slice(0, K.ideen);
}
/** Monatswerte des Depots aus heutiger Zusammensetzung, ohne Boersenneulinge. */
function brDepotMonate(zeilen, charts) {
  const M = zeilen.filter(z => charts.get(z.sym) && z.shares > 0).map(z => ({ x: z.shares, m: cpMonate(charts.get(z.sym)) })).filter(z => z.m.size >= AK_CONFIG.portfolio.minMonate);
  if (!M.length) return null;
  return new Map([...M[0].m.keys()].filter(k => M.every(z => z.m.get(k) > 0)).sort().map(k => [k, M.reduce((s, z) => s + z.x * z.m.get(k), 0)]));
}

/** Was ist belegt? Die Saetze folgen den Zahlen der Studie, nicht umgekehrt. */
function brBelege(s, b = null) {
  if (!s) return "";
  const r = s.regeln, zei = (r, gut) => { const x = r.belegt * gut, a = x > 0 ? "fuer" : x < 0 ? "gegen" : "neutral"; return `<i class="rd-${a}">${{ fuer: "▲", gegen: "▼", neutral: "●" }[a]}</i>`; };
  const zeile = (name, x) => `<tr><td>${name}</td><td class="r">${zei(x.sturz, -1)} ${brPz(x.sturz.mit)}</td><td class="r">${brPz(x.sturz.ohne)}</td><td class="r">${zei(x.m6, 1)} ${brPz(x.m6.mit, 1)}</td><td class="r">${brPz(x.m6.ohne, 1)}</td></tr>`;
  const rendite = [r.abwaerts, r.zone, r.auswahl].every(x => !x.m6.belegt), k = b && b.konrad, ab = k && k.von && biD(new Date(Date.parse(k.von) + 230 * 864e5).toISOString().slice(0, 10));
  const q = k && ["pruefen", "zone"].map(l => [l, k[l] && k[l].monat]).filter(x => x[1] && x[1].rendite && x[1].rendite.urteil !== "zu frueh");
  const wort = { trennt: "lief besser als der Rest", verkehrt: "lief schlechter als der Rest", "nicht belegt": "kein Unterschied in der Rendite nachweisbar" };
  return `<h5>Was ist davon belegt?</h5><p class="cp-note">${rendite ? "Mehr oder weniger Rendite brachte bisher keine meiner Kursregeln nachweisbar." : "Bei der Rendite gab es nachweisbare Unterschiede."}
    ${r.abwaerts.sturz.belegt > 0 ? "Im Abwärtstrend kamen aber starke Verluste häufiger vor." : ""} ${r.zone.sturz.belegt < 0 ? "In der Einstiegszone waren sie seltener." : ""}</p>
    <details class="br-regeln"><summary>Zahlen seit ${s.von}</summary><div class="rd-tw"><table class="rd-t"><thead><tr><th>Sechs Monate danach</th><th class="r">Fall um 20 %</th><th class="r">andere</th><th class="r">Rendite</th><th class="r">andere</th></tr></thead><tbody>
      ${zeile("Abwärtstrend", r.abwaerts)}${zeile("In der Zone, Trend steigt", r.zone)}${zeile("Auswahl wie „Einen Blick wert“", r.auswahl)}</tbody></table></div>
      <p>Jeden Monat nachgerechnet für ${s.titel.liste} Titel der Liste und ${s.titel.fremde} zufällig gezogene Firmen. ▲ und ▼ stehen nur, wo beide Gruppen ab 2019 dasselbe zeigen. Dass es in der Zone ruhiger zugeht, liegt auch daran, dass dort vor allem ruhige Aktien stehen. Pleiten fehlen, die Zahlen sind also etwas zu schön.</p>
      <p>Die Bilanzregeln lassen sich nicht zurückrechnen, weil alte Bilanzstände fehlen. Sie werden seit ${k && k.von ? biD(k.von) : "Ende 2026"} jede Woche mitgeprüft. ${q && q.length ? q.map(([l, x]) => `„${BR_LAGE[l][1]}“: ${wort[x.rendite.urteil]}.`).join(" ") : ab ? `Ein erstes Urteil gibt es frühestens ab ${ab}.` : ""}</p></details>`;
}

/* ---------- Laden und Zeigen ---------- */
const Berater = { studie: null, erg: null, stand: null, fehler: false, offen: new Set() };
/** Dieselbe Aktie in zwei Zeilen zaehlt als eine Position. */
function brZusammen(rows) {
  const m = new Map();
  for (const r of rows) if (r.ok && r.value > 0) { const v = m.get(r.sym); m.set(r.sym, v ? { ...v, value: v.value + r.value, shares: v.shares + r.shares } : { ...r }); }
  return [...m.values()].sort((a, b) => b.value - a.value);
}
async function brRechne(rows, charts, st) {
  const abdruck = brAbdruck(), waehrung = depotCur(), da = brZusammen(rows), summe = da.reduce((s, r) => s + r.value, 0), schlange = [...da], pos = new Map();
  const viele = async (n, f) => { await Promise.all(Array.from({ length: n }, f)); };
  await viele(3, async () => {
    while (schlange.length) {
      const r = schlange.shift(), rd = await st.folge(rundumFuer({ s: r.sym, n: r.n, sec: r.sec }).catch(() => null));
      pos.set(r.sym, { r, rd, typ: rd ? rd.typ : /-(EUR|USD)$/.test(r.sym) ? "CRYPTOCURRENCY" : /ETF/.test(r.n + r.sec) ? "ETF" : "EQUITY",
        ...brPosition({ a: r.a, rd, gewicht: r.value / summe, geld: v => money(v, r.cur) }) });
    }
  });
  const zeilen = da.map(r => ({ sym: r.sym, n: r.n, value: r.value, shares: r.shares, sec: r.sec, typ: pos.get(r.sym).typ }));
  const risiko = cpPortfolio(da, charts), depot = brDepot(zeilen, risiko);
  await Promise.all([Chancen.load(), Termine.load()]).catch(() => {});
  Berater.studie ||= await fetch("data/konrad_studie.json?v=1").then(x => x.ok ? x.json() : null).catch(() => null);
  const vor = brVorauswahl((Chancen.daten && Chancen.daten.titel) || [], zeilen, depot.sektoren), eigen = brDepotMonate(zeilen, charts), offen = [...vor], kand = [];
  await viele(3, async () => {
    while (offen.length) {
      const t = offen.shift(), rd = await st.folge(rundumFuer({ s: t.sym, n: t.name, sec: t.sektor }).catch(() => null));
      let korr = null;
      if (rd && eigen) try {
        const p = cpPaare(cpMonate(await inWaehrung(await loadChart(t.sym, "5y"), waehrung, "5y")), eigen);
        if (p.a.length >= AK_CONFIG.portfolio.minMonate) korr = cpRegression(p.a, p.b).korr;
      } catch (e) {}
      kand.push({ t, rd, korr });
    }
  });
  st.weiter(st.gesamt);
  return { zeit: Date.now(), waehrung, abdruck, zeilen, risiko, pos: da.map(r => pos.get(r.sym)), fehlt: rows.filter(r => !(r.ok && r.value > 0)).length, depot, ideen: brAuswahl(kand), geprueft: vor.length, stand: Chancen.daten && Chancen.daten.generated };
}
const brOeffne = (e, sym) => {
  const p = e.pos.find(x => x.r.sym === sym), k = e.ideen.find(x => x.t.sym === sym);
  openDetail(p ? { s: sym, n: p.r.n, c: p.r.country, e: "", sec: p.r.sec } : { s: sym, n: k.t.name, c: k.t.land, e: "", sec: k.t.sektor });
};
const brAbdruck = () => JSON.stringify(Depot.list().map(p => [p.sym, p.shares])) + depotCur();

/** Der Einstieg in Worten: nur Zaehlen, kein Urteil. */
function brGruss(e) {
  const n = k => e.pos.filter(p => p.lage === k).length, pr = n("pruefen"), zo = n("zone"), wa = e.depot.befunde.filter(b => b.art === "gegen").length;
  const t = [`${e.pos.length} Positionen durchgerechnet.`];
  t.push(pr ? `${pr === 1 ? "Eine solltest" : `${pr} solltest`} du überprüfen.` : "Bei keiner sprechen Trend und Bilanz zugleich dagegen.");
  if (zo) t.push(`${zo === 1 ? "Eine liegt" : `${zo} liegen`} in der Einstiegszone.`);
  t.push(wa ? `Am Aufbau ${wa === 1 ? "fällt ein Punkt" : `fallen ${wa} Punkte`} auf.` : "Der Aufbau ist unauffällig.");
  return t.join(" ");
}
function brHtml(e) {
  const zei = art => `<i class="rd-${art}">${{ fuer: "▲", gegen: "▼", neutral: "●", leer: "–" }[art]}</i>`, rang = ["pruefen", "zone", "plan", "offen"];
  const jetzt = new Date(), chips = (l, art) => l.length ? `<p class="br-ch">${zei(art)} ${l.slice(0, 8).map(m => `<span>${esc(m.name)} <b>${esc(m.wert)}</b></span>`).join("")}${l.length > 8 ? `<span>und ${l.length - 8} weitere</span>` : ""}</p>` : "";
  const pos = [...e.pos].sort((a, b) => rang.indexOf(a.lage) - rang.indexOf(b.lage) || b.r.value - a.r.value).map(p => {
    const [art, wort] = BR_LAGE[p.lage], term = tbTermine(Termine.von(p.r.sym), jetzt).map(t => t.text).join(" · ");
    return `<details class="br-p" data-br="${esc(p.r.sym)}"${Berater.offen.has(p.r.sym) ? " open" : ""}><summary><span class="br-n"><b>${esc(p.r.n)}</b><small>${brPz(p.r.value / e.depot.summe, 1)} des Depots</small></span><span class="br-l br-${art}">${zei(art)} ${wort}</span><span class="br-s">${esc(p.satz)}</span></summary>
      <div class="br-d">${chips(p.fuer, "fuer")}${chips(p.gegen, "gegen")}${p.wende || term ? `<p>${esc([p.wende, term && term + "."].filter(Boolean).join(" "))}</p>` : ""}<button class="dp-btn" data-open="${esc(p.r.sym)}">Ganze Analyse</button></div></details>`;
  }).join("");
  const ideen = e.ideen.map(k => {
    const t = k.t, in_ = k.zone, anteil = e.depot.sektoren.get(dt(t.sektor)) || 0, fav = Favs.has(t.sym);
    const plus = ["Qualität", "Bewertung", "Wachstum"].filter(g => brStimme(k.rd.gruppen[g]) === 1), minus = ["Wachstum", "Risiko"].filter(g => brStimme(k.rd.gruppen[g]) === -1);
    return `<li><div class="br-n"><b>${esc(t.name)}</b><small>${esc(t.sym)} · ${esc(dt(t.sektor))}</small></div>
      <span class="br-l br-neutral">${zei("neutral")} ${in_ ? "In der Einstiegszone" : "Kurz vor der Zone"}</span>
      <p>Zone ${money(t.einstieg_tief, t.waehrung)} bis ${money(k.oben, t.waehrung)}, Kurs ${money(k.rd.kurs, t.waehrung)}, hinfällig unter ${money(t.stop, t.waehrung)}.${chTreffer(t) == null ? "" : ` Das Ziel ${money(t.ziel1, t.waehrung)} kam in ähnlichen Fällen zu ${brPz(chTreffer(t))} vor dem Stop.`}
        ${plus.length ? `Dafür: ${brListe(plus)}.` : ""} ${minus.length ? `Dagegen: ${brListe(minus)}.` : ""}
        ${anteil ? `Die Branche hat bei dir schon ${brPz(anteil)}.` : "Die Branche fehlt bei deinen Einzelaktien."}
        ${k.korr == null ? "" : k.korr < 0.4 ? "Läuft weitgehend unabhängig von deinem Depot." : k.korr < 0.7 ? "Läuft teilweise mit deinem Depot." : "Läuft stark mit deinem Depot, streut also wenig."}</p>
      <div class="br-k"><button class="dp-btn" data-merk="${esc(t.sym)}"${fav ? " disabled" : ""}>${fav ? "✓ Wird beobachtet" : "Beobachten"}</button><button class="dp-btn" data-open="${esc(t.sym)}">Ganze Analyse</button></div></li>`;
  }).join("");
  return `<p class="br-gruss">${esc(brGruss(e))}</p>
    ${e.abdruck !== brAbdruck() ? `<div class="notice">Dein Depot hat sich seitdem geändert. Rechne neu, damit das Ergebnis stimmt.</div>` : ""}
    <h5>Aufbau des Depots</h5><ul class="br-b">${e.depot.befunde.map(x => `<li>${zei(x.art)}<div><b>${esc(x.titel)}</b><p>${esc(x.text)}</p></div></li>`).join("")}</ul>
    <h5>Deine Positionen</h5><div class="br-pl">${pos}</div>
    ${e.fehlt ? `<p class="cp-note">${e.fehlt} ohne Kurs, deshalb nicht dabei.</p>` : ""}
    <h5>Einen Blick wert</h5>
    ${ideen ? `<ul class="br-i">${ideen}</ul>` : `<p class="cp-note">Gerade besteht kein Titel alle Prüfungen. Auch das ist ein Ergebnis.</p>`}
    ${brBelege(Berater.studie, biDaten)}
    <p class="bi-hinweis">Wie die echten Pläne aus dem Chancenraum liefen: <button data-zurbilanz>Zur Trefferbilanz</button></p>
    <details class="br-regeln"><summary>Nach welchen Regeln?</summary>
      <p><b>Überprüfen:</b> Kurs und 50-Tage-Schnitt liegen unter der 200-Tage-Linie, und Qualität, Bewertung oder Wachstum sprechen dagegen.</p>
      <p><b>In der Einstiegszone:</b> Der Kurs liegt höchstens ${brPz(AK_CONFIG.berater.zonenbreite, 1)} über der Unterstützung, der Trend steigt, nichts in der Bilanz spricht dagegen, und die Position ist kleiner als ${brPz(AK_CONFIG.berater.klumpen)} des Depots.</p>
      <p><b>Im Plan:</b> alles dazwischen. Fonds werden nur nach ihrem Gewicht beurteilt.</p>
      <p><b>Einen Blick wert:</b> aus ${(Chancen.daten && Chancen.daten.geprueft) || "den"} täglich geprüften Titeln, nicht im Depot, Trend steigt, mögliche Chance mindestens ${String(AK_CONFIG.berater.crv).replace(".", ",")}-mal so groß wie das Risiko, Bilanz und Bewertung sprechen nicht dagegen. Zuerst steht, was am unabhängigsten von deinem Depot läuft.</p>
      <p>Dein Einstandskurs zählt nicht: Was du bezahlt hast, sagt nichts darüber, wie es weitergeht.</p></details>
    <p class="dp-warn">Ausgedachte Figur mit festen Regeln, keine Anlageberatung. Sie kennt weder deine Ziele noch deine Rücklagen, Steuern oder deinen Zeitplan. Die Entscheidung triffst du.</p>`;
}
/** Rechnen und zeigen. Laeuft es schon, kommt derselbe Lauf zurueck. */
function brStarte(rows, charts) {
  if (Berater.stand) return Berater.lauf;
  Berater.stand = stand(brZusammen(rows).length + AK_CONFIG.berater.kandidaten); Berater.fehler = false;
  brZeichne(rows, charts);
  return (Berater.lauf = (async () => {
    try { Berater.erg = await brRechne(rows, charts, Berater.stand); } catch (x) { console.error(x); Berater.fehler = true; }
    Berater.stand = null; brZeichne(DepotUI.rows, DepotUI.charts);
  })());
}
function brZeichne(rows, charts) {
  const box = $("#berater");
  if (!box) return;
  const e = Berater.erg && Berater.erg.waehrung === depotCur() ? Berater.erg : null, uhr = e && new Date(e.zeit).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  box.innerHTML = `<div class="dp-panel br"><div class="br-kopf"><span class="br-bild" aria-hidden="true"><i></i></span><div><h4>Konrad Kühl</h4><small>Dein erfundener Berater. Kennt keine Gefühle, nur Zahlen.</small></div>
    <button class="dp-btn${e ? "" : " primary"}" id="brlos"${Berater.stand ? " disabled" : ""}>${e ? "Neu rechnen" : "Depot durchrechnen"}</button></div>
    <div class="br-in">${Berater.fehler ? `<div class="notice">Das hat nicht geklappt. Versuche es gleich noch einmal.</div>` : ""}${e ? brHtml(e) + `<p class="cp-fuss">Gerechnet um ${uhr} Uhr.</p>`
      : `<p class="br-gruss">Ich prüfe jede Position nach denselben Regeln, sehe mir den Aufbau deines Depots an und suche Titel, die dazu passen könnten. Alles bleibt auf diesem Gerät.</p>`}</div></div>`;
  /* Das Depot zeichnet sich alle paar Minuten neu, auch waehrend hier gerechnet wird. */
  if (Berater.stand) zeigeStand(box.querySelector(".br-in"), Berater.stand, "Konrad rechnet");
  $("#brlos").onclick = () => brStarte(rows, charts);
  if (Berater.stand || !e) return;
  box.querySelectorAll("[data-br]").forEach(d => d.ontoggle = () => Berater.offen[d.open ? "add" : "delete"](d.dataset.br));
  box.querySelectorAll("[data-open]").forEach(b => b.onclick = () => brOeffne(e, b.dataset.open));
  const zb = box.querySelector("[data-zurbilanz]");
  if (zb) zb.onclick = () => { zeigeAnsicht("chancen"); $("#bilanzbox").scrollIntoView({ block: "start" }); };
  box.querySelectorAll("[data-merk]").forEach(b => b.onclick = () => {
    const t = e.ideen.find(k => k.t.sym === b.dataset.merk).t;
    Favs.add({ s: t.sym, n: t.name, c: t.land, e: "", sec: t.sektor }); b.disabled = true; b.textContent = "✓ Wird beobachtet"; renderFavs();
  });
}
