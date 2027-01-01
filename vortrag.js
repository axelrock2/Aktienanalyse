"use strict";
/* Depot-Vortrag: erklaert das Depot in Kapiteln und liest sie vor.

   Der Text entsteht aus festen Regeln und denselben Zahlen wie Konrad, Risikobeitrag und
   Stresstest. Kein Sprachmodell, das etwas dazuerfinden koennte. Er beschreibt den Aufbau
   und rechnet vor, was eine Aenderung bewirken wuerde; er fordert nicht zum Handeln auf.

   In der Mac-App sprechen eigene, natuerlichere Stimmen (mac/stimme.py), sonst die des Geraets.
   Gesprochen wird nur mit Stimmen, die auf dem Geraet liegen (localService). Manche Browser
   bieten auch Stimmen aus dem Netz an, ihnen wuerde der Text mit allen Betraegen geschickt. */
const VT_KEY = "ak.vorlesen", VT_TEMPO = [0.9, 1, 1.15, 1.3, 1.5], VT_ZEICHEN = 14.5;   // Zeichen je Sekunde bei Tempo 1
const Vortrag = { kapitel: null, saetze: [], i: 0, spielt: false, marke: 0, stand: null, hinweis: "", abdruck: "", laut: null, tempo: 1, stimme: "" };
try { const w = JSON.parse(localStorage.getItem(VT_KEY)) || {}; if (VT_TEMPO.includes(w.tempo)) Vortrag.tempo = w.tempo; if (typeof w.stimme === "string") Vortrag.stimme = w.stimme; } catch (e) {}

/* ---------- Text ---------- */
/** Name, wie man ihn sagt: ohne Rechtsform, Gattung und Fondszusaetze. */
function vtName(n) {
  const k = String(n).replace(/\s*\((acc|dist|adr|thes\w*)\)/ig, "").replace(/\bUCITS\b.*$/i, "").replace(/\s+(Class|Series) [A-C]$/i, "").trim();
  return (bhKurz(k) || k || String(n)).replace(/[\s,.&]+$/, "");
}
/** Kurznamen fuer alle Positionen. Wird einer doppelt (Alphabet A und C), bleiben dort die vollen Namen. */
function vtNamen(zeilen) {
  const kurz = zeilen.map(z => vtName(z.n || z.sym)), m = new Map();
  zeilen.forEach((z, i) => m.set(z.sym, kurz.filter(k => k === kurz[i]).length > 1 ? z.n : kurz[i]));
  return m;
}
/** Betrag auf drei Stellen gerundet: Beim Hoeren bleibt "rund 12.300 Euro" haengen, 12.348,17 nicht. */
const vtRund = v => { const g = 10 ** Math.max(0, Math.floor(Math.log10(Math.abs(v) || 1)) - 2); return Math.round(v / g) * g; };
const VT_ZAHL = ["null", "eine", "zwei", "drei", "vier", "fünf", "sechs", "sieben", "acht", "neun", "zehn", "elf", "zwölf"];
const vtZahl = n => VT_ZAHL[n] || String(n), vtGross = t => t.charAt(0).toUpperCase() + t.slice(1);

/** Gewichte, wenn keine Einzelaktie ueber `grenze` laege und der Rest im Verhaeltnis waechst.
    null, wenn das mit diesen Positionen nicht geht. */
function vtDeckel(zeilen, grenze) {
  const summe = zeilen.reduce((s, z) => s + z.value, 0), w = zeilen.map(z => z.value / summe), fest = new Set();
  for (;;) {
    const neu = w.map((v, i) => i).filter(i => !fest.has(i) && zeilen[i].typ === "EQUITY" && w[i] > grenze + 1e-12);
    if (!neu.length) return w;
    neu.forEach(i => { fest.add(i); w[i] = grenze; });
    const frei = w.reduce((s, v, i) => s + (fest.has(i) ? 0 : v), 0), platz = 1 - fest.size * grenze;
    if (!(frei > 0) || platz < 0) return null;
    w.forEach((v, i) => { if (!fest.has(i)) w[i] = v * platz / frei; });
  }
}
/** Schwankung im Jahr bei anderen Gewichten, aus derselben Kovarianz wie der Risikobeitrag. */
function vtSchwankung(risiko, gewicht) {
  const s = risiko.symbole, vola = new Map(risiko.eintraege.map(e => [e.sym, e.vola])), roh = s.map(x => gewicht.get(x) || 0), g = roh.reduce((a, b) => a + b, 0);
  let v = 0;
  s.forEach((a, i) => s.forEach((b, j) => { v += roh[i] * roh[j] / (g * g) * vola.get(a) * vola.get(b) * (i === j ? 1 : risiko.korr[i][j] || 0); }));
  return Math.sqrt(Math.max(0, v));
}

/**
 * Der ganze Vortrag als Kapitel: [{titel, saetze}].
 * @param e       Ergebnis von brRechne()
 * @param stats   depotStats(rows)
 * @param stress  Ergebnis von stRechne() oder null
 * @param vergleich  series.compare oder null
 * @param ohneDatum  Positionen ohne Kaufdatum
 */
function vtText({ e, stats, stress = null, vergleich = null, ohneDatum = 0 }) {
  const K = AK_CONFIG.berater, namen = vtNamen(e.zeilen), nm = s => namen.get(s) || s, geld = v => dpMoney(vtRund(Math.abs(v)), 0);
  const zeilen = e.zeilen.map(z => ({ ...z, n: nm(z.sym) })), summe = zeilen.reduce((s, z) => s + z.value, 0), teil = l => l.reduce((s, z) => s + z.value, 0) / summe;
  const R = e.risiko && !e.risiko.grund ? { ...e.risiko, eintraege: e.risiko.eintraege.map(x => ({ ...x, name: nm(x.sym) })) } : null;
  const depot = brDepot(zeilen, R), aus = [], kapitel = (titel, ...s) => { s = s.flat().filter(Boolean); if (s.length) aus.push({ titel, saetze: s }); };
  const n = zeilen.length, stueck = x => x === 1 ? "eine Position" : `${vtZahl(x)} Positionen`;

  /* 1 */
  kapitel("Überblick",
    `Dein Depot ist rund ${geld(summe)} wert und besteht aus ${n === 1 ? "einer einzigen Position" : stueck(n)}.`,
    stats.cost > 0 && stats.plPct != null && (Math.abs(stats.plPct) < 0.005 ? "Gegenüber deinem Einstand steht es fast unverändert."
      : `Gegenüber deinem Einstand liegt es rund ${geld(stats.pl)} im ${stats.pl > 0 ? "Plus" : "Minus"}, das sind ${brPz(Math.abs(stats.plPct))}.`),
    stats.tag != null && (Math.abs(stats.tagPct) < 0.0005 ? "Am letzten Handelstag hat es sich kaum bewegt." : `Am letzten Handelstag ${stats.tag > 0 ? "gewann" : "verlor"} es ${brPz(Math.abs(stats.tagPct), 1)}.`),
    vergleich && vergleich.depotJahr != null && vergleich.benchJahr != null && vergleich.windowDays >= 365 &&
      `Pro Jahr gerechnet ${vergleich.depotJahr >= 0 ? "brachte" : "verlor"} es ${brPz(Math.abs(vergleich.depotJahr), 1)}. Dieselben Käufe im Welt-Index hätten ${brPz(Math.abs(vergleich.benchJahr), 1)} ${vergleich.benchJahr >= 0 ? "gebracht" : "verloren"}.`,
    e.fehlt > 0 && `${vtGross(stueck(e.fehlt))} ${e.fehlt === 1 ? "fehlt" : "fehlen"} in dieser Rechnung, weil gerade kein Kurs abrufbar war.`);

  /* 2 */
  const einzel = zeilen.filter(z => z.typ === "EQUITY"), fonds = zeilen.filter(z => z.typ === "ETF" || z.typ === "MUTUALFUND"), krypto = zeilen.filter(z => z.typ === "CRYPTOCURRENCY");
  const arten = [[fonds, "in Fonds"], [einzel, "in einzelnen Aktien"], [krypto, "in Kryptowährungen"]].filter(([l]) => l.length).sort((a, b) => teil(b[0]) - teil(a[0]));
  const sek = [...depot.sektoren].sort((a, b) => b[1] - a[1]);
  kapitel("So ist es aufgebaut",
    arten.length > 1 ? `${brListe(arten.map(([l, t], i) => `${brPz(teil(l))} ${i ? "" : "liegen "}${t}`))}.` : arten.length && `Alles liegt ${arten[0][1]}.`,
    n > 1 && `Am schwersten ${n > 3 ? "wiegen" : "wiegt es so"}: ${brListe(zeilen.slice(0, 3).map(z => `${z.n} mit ${brPz(z.value / summe)}`))}.`,
    n > 5 && `Diese drei machen zusammen ${brPz(teil(zeilen.slice(0, 3)))} aus.`,
    sek.length > 1 && `Bei den einzelnen Aktien ist ${sek[0][0]} mit ${brPz(sek[0][1])} des Depots die größte Branche, danach ${sek[1][0]} mit ${brPz(sek[1][1])}.`,
    sek.length === 1 && `Alle einzelnen Aktien mit bekannter Branche gehören zu ${sek[0][0]}.`,
    fonds.length > 0 && einzel.length > 0 && "Was in den Fonds steckt, ist dabei nicht aufgeschlüsselt. Große Firmen können also doppelt vorkommen.");

  /* 3 */
  const gut = stress ? stress.phasen.filter(x => x.e && x.e.anteilFehlt <= ST_LUECKE) : [], h = gut.length ? gut.reduce((a, b) => b.e.tief < a.e.tief ? b : a) : null;
  kapitel("Wie viel Risiko steckt darin?",
    R && `In den letzten ${vtZahl(Math.round(R.monate / 12))} Jahren hätte diese Mischung um etwa ${brPz(R.volP)} im Jahr geschwankt.`,
    R && R.gewinn > 0.02 && `Weil sich nicht alles gleichzeitig bewegt, sind das ${brPz(R.gewinn)} weniger, als die Positionen einzeln erwarten lassen.`,
    R && R.ohne.length > 0 && `${vtGross(stueck(R.ohne.length))} ${R.ohne.length === 1 ? "ist" : "sind"} dafür zu kurz an der Börse und ${R.ohne.length === 1 ? "fehlt" : "fehlen"} in dieser Zahl.`,
    h && h.e.tief < -0.005 && `Von den nachgespielten Einbrüchen hätte ${h.ph.id === "2008" ? "die Finanzkrise" : h.ph.id === "2022" ? "das Zinsjahr 2022" : `der ${h.ph.name}`} am meisten gekostet: zwischenzeitlich rund ${geld(h.e.tief * stress.summe)}, also ${brPz(Math.abs(h.e.tief))}.`,
    h && h.e.tief < -0.005 && `Der Welt-Index verlor in dieser Zeit ${brPz(Math.abs(h.e.welt))}. ${h.e.erholt ? `Bis dein Depot wieder auf dem alten Stand gewesen wäre, hätte es ${stDauer(h.ph.von, h.e.erholt)} gedauert.` : "Den alten Stand hätte dein Depot bis heute nicht wieder erreicht."}`,
    h && h.e.anteilFehlt > 0.005 && `Für ${brPz(h.e.anteilFehlt)} des Depots gab es damals noch keine Kurse. Dort habe ich den Welt-Index eingesetzt.`);

  /* 4 */
  const art = k => e.pos.filter(p => p.lage === k).sort((a, b) => b.r.value - a.r.value), pr = art("pruefen"), zo = art("zone"), of = art("offen");
  kapitel("Deine Positionen",
    pr.length ? `Bei ${pr.length === 1 ? "einer Position" : stueck(pr.length)} sprechen Trend und Kennzahlen zugleich dagegen. Hier lohnt es sich, den Kaufgrund noch einmal zu prüfen.` : "Bei keiner Position sprechen Trend und Kennzahlen zugleich dagegen.",
    pr.slice(0, 3).map(p => `${nm(p.r.sym)}, ${brPz(p.r.value / summe)} des Depots. ${p.satz} ${p.wende}`),
    pr.length > 3 && `Außerdem ${brListe(pr.slice(3).map(p => nm(p.r.sym)))}.`,
    zo.length > 0 && `An einer Unterstützung, bei steigendem Trend, ${zo.length === 1 ? "liegt" : "liegen"} ${brListe(zo.map(p => nm(p.r.sym)))}. Dort ging es bisher ruhiger zu, mehr Rendite ist damit nicht belegt.`,
    of.length > 0 && `Nicht einordnen ${of.length === 1 ? "lässt" : "lassen"} sich ${brListe(of.map(p => nm(p.r.sym)))}.`);

  /* 5: erst der Befund, dann was eine Aenderung rechnerisch bewirkt. */
  const punkte = [], deckel = vtDeckel(zeilen, K.klumpen);
  for (const b of depot.befunde) {
    if (b.art === "fuer") continue;
    let dazu = "";
    if (b.was === "klumpen") {
      const ueber = einzel.reduce((s, z) => s + Math.max(0, z.value - K.klumpen * summe), 0);
      if (ueber < 0.005 * summe) dazu = "Viel fehlt nicht bis unter diese Marke.";
      else if (!deckel) dazu = `Mit nur ${n === 1 ? "einer Position" : stueck(n)} lässt sich diese Marke gar nicht einhalten. Dafür bräuchte es mehr Positionen oder einen breiten Fonds.`;
      else {
        dazu = `Über dieser Marke liegen zusammen rund ${geld(ueber)}.`;
        if (R && teil(zeilen.filter(z => R.symbole.includes(z.sym))) > 0.9) {
          const neu = vtSchwankung(R, new Map(zeilen.map((z, i) => [z.sym, deckel[i]])));
          dazu += R.volP - neu >= 0.005 ? ` Wäre dieser Teil auf den Rest des Depots verteilt, hätte es zuletzt um ${brPz(neu)} statt ${brPz(R.volP)} im Jahr geschwankt.`
            : " Auf den Rest des Depots verteilt, hätte es aber kaum weniger geschwankt. Mehr Ruhe brächte nur etwas, das anders läuft.";
        }
      }
    } else if (b.was === "branche") {
      const v = sek[0][1];
      dazu = `Unter ${brPz(K.sektor)} käme der Anteil, wenn rund ${geld((v / K.sektor - 1) * summe)} in andere Bereiche dazukämen.`;
    } else if (b.was === "krypto") dazu = `Halbiert sich ihr Kurs, verliert dein ganzes Depot ${brPz(teil(krypto) / 2)}.`;
    else if (b.was === "risiko") dazu = "Wer das Depot ruhiger haben möchte, findet hier den größten Hebel.";
    else if (b.was === "klein") dazu = "Weniger Positionen wären leichter zu überblicken, ohne dass sich am Ergebnis viel ändert.";
    punkte.push(`${b.titel}: ${b.text} ${dazu}`.trim());
  }
  if (!fonds.length && einzel.length && einzel.length < 15) punkte.push(`Kein Fonds: Alles hängt an ${einzel.length === 1 ? "einer einzelnen Firma" : `${vtZahl(einzel.length)} einzelnen Firmen`}. Ein breiter Fonds verteilt dasselbe Geld auf Hunderte.`);
  if (ohneDatum > 0) punkte.push(`Fehlende Kaufdaten: Bei ${stueck(ohneDatum).replace(/^eine /, "einer ")} steht nicht, seit wann du sie hältst. Trägst du es nach, kann die Seite dein Depot fair mit dem Welt-Index vergleichen.`);
  const zaehl = ["Erstens", "Zweitens", "Drittens", "Viertens", "Fünftens", "Sechstens", "Siebtens", "Achtens", "Neuntens"];
  kapitel("Was sich verbessern lässt", punkte.length ? [punkte.length === 1 ? "Ein Punkt fällt auf." : `${vtGross(vtZahl(punkte.length))} Punkte fallen auf, der wichtigste zuerst.`,
    ...punkte.map((p, i) => punkte.length === 1 ? p : `${zaehl[i]}. ${p}`)] : "Am Aufbau fällt nichts auf, das nach einer Änderung ruft. Auch das ist ein Ergebnis.");

  /* 6 */
  kapitel("Zum Schluss",
    e.ideen.length > 0 && `Wenn du dich umsehen möchtest: Auf der Liste „Einen Blick wert“ ${e.ideen.length === 1 ? "steht" : "stehen"} gerade ${brListe(e.ideen.slice(0, 3).map(k => vtName(k.t.name)))}. Dass solche Titel besser laufen, ist nicht belegt.`,
    "Das alles ist gerechnet, nicht geraten, aber keine Anlageberatung. Ich kenne weder deine Ziele noch deine Rücklagen oder deinen Zeitplan. Die Entscheidung triffst du.");
  return aus;
}

/** In gesprochene Saetze zerlegen. Kurze Stuecke lassen sich anhalten, ueberspringen und markieren. */
const vtSaetze = t => t.replace(/\s+/g, " ").trim().split(/(?<=[a-zäöüß%€)“A-Z0-9][.?!]“?) (?=[A-ZÄÖÜ„0-9])/).reduce((l, s) => {
  /* "Dr. Ing." und "Inc. 12" sind kein Satzende. */
  if (l.length && /(^|\s)(\w|Dr|Ing|Inc|Corp|Co|St|Mr|No|Nr|Ltd|Erstens|Zweitens|Drittens|Viertens|Fünftens|Sechstens|Siebtens|Achtens|Neuntens)\.$/.test(l.at(-1))) l[l.length - 1] += " " + s; else l.push(s);
  return l;
}, []);

/** Schreibweise -> Sprechweise. Zeichen wie "−" oder "(18 %)" lesen Stimmen falsch oder gar nicht. */
function vtSprich(t) {
  const W = { "€": "Euro", EUR: "Euro", $: "Dollar", USD: "US-Dollar", GBP: "Pfund", "£": "Pfund", GBp: "Pence", GBX: "Pence", CHF: "Franken", JPY: "Yen", "¥": "Yen", DKK: "dänische Kronen", SEK: "schwedische Kronen", NOK: "norwegische Kronen", HKD: "Hongkong-Dollar" };
  return t.replace(/[\u00a0\u202f]/g, " ").replace(/(\d)\.(?=\d{3}(?!\d))/g, "$1").replace(/(^|[\s(])[−-](?=\d)/g, "$1minus ").replace(/(^|[\s(])\+(?=\d)/g, "$1plus ")
    .replace(/(\d) ?(€|\$|£|¥|(?:EUR|USD|GBP|GBp|GBX|CHF|JPY|DKK|SEK|NOK|HKD)\b)/g, (_, z, w) => `${z} ${W[w]}`).replace(/ ?%/g, " Prozent").replace(/\s*&\s*/g, " und ")
    .replace(/\s*\(([^)]*)\)/g, ", $1,").replace(/[„“”"]/g, "").replace(/,\s*(?=[.,:;?!])/g, "").replace(/\s+/g, " ").trim();
}

/* ---------- Sprechen ---------- */
/** Eigene Stimmen der Mac-App. Faellt der Helfer aus, uebernimmt bis zum Neuladen die Systemstimme. */
const VT_EIGEN = [["jonas", "Jonas, natürlich"], ["konrad", "Konrad, tief und ruhig"], ["robin", "Robin, hell"]].map(([eigen, name]) => ({ eigen, name, voiceURI: "eigen:" + eigen, lang: "de-DE", localService: true }));
const vtEigene = () => typeof window.akSprich === "function" && !Vortrag.eigenAus ? VT_EIGEN : [];
const vtTon = new Map();                                  // fertige Saetze, damit der naechste ohne Pause kommt
function vtHole(text, v) {
  const k = [v.eigen, Vortrag.tempo, text].join("|");
  if (!vtTon.has(k)) {
    if (vtTon.size > 6) vtTon.delete(vtTon.keys().next().value);
    const p = Promise.race([window.akSprich({ text: vtSprich(text), stimme: v.eigen, tempo: Vortrag.tempo }), new Promise((_, n) => setTimeout(() => n(new Error("Zeit")), 15000))]);
    p.catch(() => vtTon.delete(k)); vtTon.set(k, p);
  }
  return vtTon.get(k);
}
/** Alles, was gerade spricht, sofort anhalten. */
function vtStill() { if (Vortrag.audio) { Vortrag.audio.pause(); Vortrag.audio = null; } if (vtKann() && (speechSynthesis.speaking || speechSynthesis.pending)) speechSynthesis.cancel(); }
const vtKann = () => "speechSynthesis" in window && typeof SpeechSynthesisUtterance === "function";
/** Deutsche Stimmen auf diesem Geraet, die natuerlichste zuerst. */
function vtStimmen(alle = vtKann() ? speechSynthesis.getVoices() : []) {
  const rang = v => /premium|enhanced|erweitert/i.test(v.name + v.voiceURI) ? 0 : v.default ? 1 : /^anna/i.test(v.name) ? 2 : 3;
  return [...alle].filter(v => v.localService === true && /^de\b/i.test(v.lang)).sort((a, b) => rang(a) - rang(b));
}
const vtAlle = () => [...vtEigene(), ...vtStimmen()];
const vtStimme = () => { const l = vtAlle(); return l.find(v => v.voiceURI === Vortrag.stimme) || l[0] || null; };
const vtMerke = () => { try { localStorage.setItem(VT_KEY, JSON.stringify({ tempo: Vortrag.tempo, stimme: Vortrag.stimme })); } catch (e) {} };

/** Einen Text sprechen. fertig(ok) kommt genau einmal, ausser etwas Neueres hat ihn abgeloest. */
function vtSage(text, fertig) {
  const marke = ++Vortrag.marke, v = vtStimme(); let los = false;
  const ende = ok => { if (marke === Vortrag.marke) { Vortrag.marke++; fertig(ok); } };
  if (v && v.eigen) {
    vtStill();
    vtHole(text, v).then(async wav => {
      if (marke !== Vortrag.marke) return;
      const a = Vortrag.audio = new Audio("data:audio/wav;base64," + wav);
      a.onended = () => ende(true);
      await new Promise((ja, nein) => { a.onerror = () => nein(new Error("Ton")); a.play().then(ja, nein); });
    }).catch(x => { if (marke !== Vortrag.marke) return; console.warn("Eigene Stimme:", x); Vortrag.eigenAus = true; vtSage(text, fertig); });
    return;
  }
  if (!v) return ende(false);
  const u = new SpeechSynthesisUtterance(vtSprich(text));
  u.voice = v; u.lang = v.lang; u.rate = Vortrag.tempo;
  u.onstart = () => { los = true; }; u.onend = () => ende(los);   // Ende ohne Anfang: Hier spricht niemand
  u.onerror = () => ende(false);
  Vortrag.laut = u;                                       // ohne Verweis raeumt Chrome das Objekt weg, und onend kommt nie
  const ab = () => { if (marke !== Vortrag.marke) return; speechSynthesis.resume(); speechSynthesis.speak(u); setTimeout(() => { if (!los && !speechSynthesis.speaking) ende(false); }, 5000); };
  /* Direkt nach cancel() verschlucken manche Browser den naechsten Satz. Sonst sofort: iOS verlangt den Klick. */
  if (speechSynthesis.speaking || speechSynthesis.pending) { speechSynthesis.cancel(); setTimeout(ab, 90); } else ab();
}
function vtPause() {
  if (!Vortrag.spielt && !Vortrag.stand) return;
  Vortrag.spielt = false; Vortrag.marke++; vtStill(); vtMarkiere();
}
function vtSpiele(i = Vortrag.i) {
  const V = Vortrag; if (!V.saetze.length) return;
  if (!vtStimme()) { V.hinweis = "stimme"; vtZeichne(); return; }
  V.i = Math.max(0, Math.min(V.saetze.length - 1, i)); V.spielt = true; V.hinweis = "";
  vtMarkiere();
  vtSage(V.saetze[V.i].t, ok => {
    if (!ok) { V.spielt = false; V.hinweis = "stumm"; vtZeichne(); return; }
    if (V.i + 1 >= V.saetze.length || !Depot.list().length) { V.spielt = false; V.i = 0; vtMarkiere(); return; }
    const neu = V.saetze[V.i + 1].k !== V.saetze[V.i].k, marke = V.marke;
    setTimeout(() => { if (V.spielt && marke === V.marke) vtSpiele(V.i + 1); }, neu ? 750 : 260);
  });
  const v = vtStimme(), nach = V.saetze[V.i + 1];
  if (v.eigen && nach) vtHole(nach.t, v).catch(() => {});
}

/* ---------- Oberflaeche ---------- */
/** Rechnet, was noch fehlt, und beginnt dann zu sprechen. */
async function vtStarte() {
  const V = Vortrag, rows = DepotUI.rows; if (V.stand) return;
  const st = V.stand = stand(2); V.hinweis = ""; vtZeichne();
  /* Der Satz fuellt die Wartezeit und holt auf dem iPhone die Erlaubnis, spaeter ohne Klick zu sprechen. */
  let gewollt = true, vorsatz = null;
  const sicht = () => document.body.dataset.ansicht === "depot";
  const frisch = x => x && x.waehrung === depotCur() && x.abdruck === brAbdruck() && Date.now() - x.zeit < 30 * 6e4;
  const teil = (o, starte) => { if (frisch(o.erg)) { st.weiter(); return null; } const p = starte(); if (o.stand) st.binde(o.stand); return p; };
  if (vtStimme() && !(frisch(Berater.erg) && frisch(Stress.erg))) vorsatz = new Promise(r => { vtSage("Einen Moment, ich rechne dein Depot durch.", r); setTimeout(r, 6000); });
  try {
    await Promise.all([vorsatz, teil(Berater, () => brStarte(rows, DepotUI.charts)), teil(Stress, () => stStarte(rows))]);
    if (!frisch(Berater.erg)) throw new Error("ohne Ergebnis");
    V.kapitel = vtText({ e: Berater.erg, stats: depotStats(rows), stress: frisch(Stress.erg) ? Stress.erg : null, vergleich: DepotUI.series && DepotUI.series.compare, ohneDatum: Depot.list().filter(p => !p.since).length });
    V.saetze = V.kapitel.flatMap((k, j) => vtSaetze(k.saetze.join(" ")).map(t => ({ k: j, t }))); V.i = 0; V.abdruck = brAbdruck(); V.zeit = Date.now();
  } catch (x) { console.error(x); V.hinweis = "fehler"; gewollt = false; }
  V.stand = null; vtZeichne();
  if (gewollt && sicht()) vtSpiele(0);
}
const vtDauer = () => { const s = Vortrag.saetze.reduce((a, x) => a + x.t.length, 0) / VT_ZEICHEN / Vortrag.tempo; return s < 90 ? "etwa 1 Minute" : `etwa ${Math.round(s / 60)} Minuten`; };
/** Nur Markierung, Knopf und Balken: Der Text bleibt stehen, damit Auswahl und Rollstand nicht springen. */
function vtMarkiere() {
  const V = Vortrag, box = $("#vortrag"); if (!box || !V.saetze.length || !box.querySelector(".vt-text")) return;
  const los = box.querySelector("#vtlos"), lang = V.saetze.map(s => s.t.length), g = lang.reduce((a, b) => a + b, 0), p = Math.round(lang.slice(0, V.i).reduce((a, b) => a + b, 0) / g * 100);
  los.textContent = V.spielt ? "Pause" : V.i ? "Weiter" : "Anhören"; los.setAttribute("aria-pressed", V.spielt);
  box.querySelector(".vt-balken u").style.width = p + "%"; box.querySelector(".vt-zahl").textContent = V.i || V.spielt ? p + " %" : vtDauer();
  const aktiv = V.spielt || V.i > 0, text = box.querySelector(".vt-text");
  text.querySelectorAll("[data-i]").forEach(s => { const ja = aktiv && +s.dataset.i === V.i; s.classList.toggle("an", ja); if (ja) s.setAttribute("aria-current", "true"); else s.removeAttribute("aria-current"); });
  box.querySelectorAll("[data-kap]").forEach(b => b.classList.toggle("on", aktiv && +b.dataset.kap === V.saetze[V.i].k));
  const an = text.querySelector(".an");
  if (an && V.spielt) text.scrollTo({ top: an.offsetTop - text.clientHeight / 3, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
}
const VT_HINWEIS = {
  stimme: "Auf diesem Gerät ist keine deutsche Stimme eingerichtet. Den Text kannst du unten lesen. Stimmen aus dem Netz nutzt die Seite absichtlich nicht, weil dein Depot sonst das Gerät verließe.",
  stumm: "Die Stimme antwortet nicht. Versuche es noch einmal oder öffne die Seite in Safari oder der Mac-App. Den Text kannst du unten lesen.", fehler: "Das hat nicht geklappt. Versuche es gleich noch einmal.",
};
function vtZeichne() {
  const V = Vortrag, box = $("#vortrag"); if (!box) return;
  const da = V.saetze.length > 0, alt = da && V.abdruck !== brAbdruck(), l = vtAlle(), v = vtStimme(), rollt = box.querySelector(".vt-text");
  const oben = rollt ? rollt.scrollTop : V.rollt || 0;
  box.innerHTML = `<div class="dp-panel br vt"><div class="br-kopf"><div><h4>Dein Depot, vorgelesen</h4><small>Aufbau, Risiko und was sich verbessern lässt</small></div>
      <button class="dp-btn primary" id="vtlos"${V.stand ? " disabled" : ""}>Anhören</button></div>
    <div class="br-in">${V.hinweis ? `<div class="notice" role="alert">${VT_HINWEIS[V.hinweis]}</div>` : ""}${alt ? `<div class="notice">Dein Depot hat sich seitdem geändert. <button class="vt-neu">Neu zusammenstellen</button></div>` : ""}
    ${V.stand ? `<div class="vt-lade"></div>` : da ? `
      <div class="vt-lauf"><span class="vt-balken"><u></u></span><span class="vt-zahl"></span></div>
      <div class="dp-tabs vt-kap" role="group" aria-label="Kapitel">${V.kapitel.map((k, j) => `<button class="dp-tab" data-kap="${j}">${esc(k.titel)}</button>`).join("")}</div>
      <div class="vt-text" tabindex="0" role="region" aria-label="Text zum Mitlesen">${V.kapitel.map((k, j) => `<h5>${esc(k.titel)}</h5><p>${V.saetze.map((s, i) => s.k === j ? `<span data-i="${i}">${esc(s.t)}</span>` : "").filter(Boolean).join(" ")}</p>`).join("")}</div>
      <div class="vt-wahl"><label>Tempo<select id="vttempo">${VT_TEMPO.map(t => `<option value="${t}"${t === V.tempo ? " selected" : ""}>${String(t).replace(".", ",")}-fach</option>`).join("")}</select></label>
        ${l.length > 1 ? `<label>Stimme<select id="vtstimme">${l.map(x => `<option value="${esc(x.voiceURI)}"${x === v ? " selected" : ""}>${esc(x.name.replace(/\s*\(Deutsch.*$/, ""))}</option>`).join("")}</select></label>` : ""}
        <button class="dp-btn vt-neu">Neu zusammenstellen</button></div>
      <p class="cp-fuss">Tippe auf einen Satz, um dort weiterzuhören. Stand ${new Date(V.zeit).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })} Uhr. Gesprochen wird auf diesem Gerät, dein Depot verlässt es nicht.${vtEigene().length ? "" : " Natürlicher klingt es in der Mac-App."}</p>`
    : `<p class="br-gruss">Ein kurzer Vortrag erklärt dir, wie dein Depot aufgebaut ist, wo das Risiko steckt und welche Änderungen etwas bewirken würden. Zum Anhören und Mitlesen.</p>`}</div></div>`;
  if (V.stand) zeigeStand(box.querySelector(".vt-lade"), V.stand, "Vortrag wird vorbereitet");
  box.querySelector("#vtlos").onclick = () => V.spielt ? vtPause() : V.saetze.length ? vtSpiele() : vtStarte();
  box.querySelectorAll(".vt-neu").forEach(b => b.onclick = () => { vtPause(); V.saetze = []; V.kapitel = null; V.i = 0; vtStarte(); });
  if (V.stand || !da) return;
  const text = box.querySelector(".vt-text");
  text.scrollTop = oben; text.onscroll = () => { V.rollt = text.scrollTop; };
  text.onclick = ev => { const s = ev.target.closest("[data-i]"); if (s && !String(getSelection())) vtSpiele(+s.dataset.i); };
  box.querySelectorAll("[data-kap]").forEach(b => b.onclick = () => vtSpiele(V.saetze.findIndex(s => s.k === +b.dataset.kap)));
  box.querySelector("#vttempo").onchange = ev => { V.tempo = +ev.target.value; vtMerke(); if (V.spielt) vtSpiele(); else vtMarkiere(); };
  const sw = box.querySelector("#vtstimme"); if (sw) sw.onchange = () => { V.stimme = sw.value; vtMerke(); if (V.spielt) vtSpiele(); };
  vtMarkiere();
}
if (vtKann()) {
  speechSynthesis.getVoices();                            // stoesst in Chrome das Laden der Liste an
  if (speechSynthesis.addEventListener) speechSynthesis.addEventListener("voiceschanged", () => { if (!Vortrag.spielt) vtZeichne(); });
  window.addEventListener("pagehide", () => { Vortrag.spielt = false; Vortrag.marke++; speechSynthesis.cancel(); });
}
