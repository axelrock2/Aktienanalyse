"use strict";
/* Ehrlicher Fortschritt: Die Prozentzahl zaehlt erledigte Abrufe, bei grossen
   Dateien die empfangenen Daten. Innerhalb eines laufenden Abrufs waechst sie nach
   der Dauer der bisherigen, aber hoechstens um 80 % dieses einen Schritts: Bleibt
   ein Abruf haengen, bleibt auch die Zahl stehen. Ein Sprachmodell hat nur ein, zwei
   lange Schritte; dort ist es ueberwiegend Schaetzung und "etwa" steht davor. */

let standAbruf = 1200;                                   // uebliche Dauer eines Abrufs in ms, lernt mit

function stand(gesamt) {
  const hoerer = new Set();
  const offen = new Set(); let takt = 0;
  const laufend = () => { let x = 0; offen.forEach(o => { const t = (Date.now() - o.start) / o.dauer; x += o.n * (o.lang ? Math.min(0.95, t) : 0.8 * (1 - Math.exp(-t))); }); return x; };
  const beginne = (n, dauer, lang) => { const o = { n, dauer, lang, start: Date.now() }; offen.add(o); if (!takt) takt = setInterval(() => s.melde(), 200); return o; };
  const beende = o => { offen.delete(o); if (!offen.size) { clearInterval(takt); takt = 0; } return Date.now() - o.start; };
  const verfolge = (p, n, fertig) => {
    const o = beginne(n, standAbruf), f = () => { const ms = beende(o); if (ms > 60) standAbruf += (Math.min(ms, 8000) - standAbruf) * 0.2; fertig(); };
    Promise.resolve(p).then(f, f); return p;
  };
  const s = {
    gesamt, fertig: 0, etwa: false,
    get anteil() { return s.gesamt > 0 ? Math.min(1, (s.fertig + laufend()) / s.gesamt) : 1; },
    get aus() { return s.fertig >= s.gesamt - 1e-9; },
    /* Abgerundet, und 100 erst, wenn wirklich alles da ist. */
    get prozent() { return s.aus ? 100 : Math.min(99, Math.floor(s.anteil * 100 + 1e-9)); },
    melde() { hoerer.forEach(f => f(s)); },
    weiter(n = 1) { s.fertig = Math.min(s.gesamt, s.fertig + n); s.melde(); },
    /** Zaehlt weiter, sobald p beendet ist - auch bei einem Fehler. Gibt p zurueck. */
    folge(p, n = 1) { return verfolge(p, n, () => s.weiter(n)); },
    /** Ein Stueck aus n Schritten; ende() holt nach, was uebersprungen wurde. */
    stueck(n) {
      let rest = n;
      const t = { weiter(k = 1) { k = Math.min(k, rest); rest -= k; if (k) s.weiter(k); }, ende() { t.weiter(rest); },
        folge: p => verfolge(p, 1, () => t.weiter()) };
      return t;
    },
    /** Uebernimmt den Verlauf eines anderen Standes als n eigene Schritte. */
    binde(anderer, n = 1) { let bisher = 0; anderer.hoere(o => { const d = o.anteil - bisher; bisher = o.anteil; if (d > 0) s.weiter(d * n); }); },
    /** Schritt ohne messbaren Verlauf: laeuft nach der Uhr bis hoechstens 95 %. */
    async schaetze(p, name, dauer, n = 1) {
      const key = "ak.dauer." + name;
      try { dauer = +localStorage.getItem(key) || dauer; } catch (e) {}
      s.etwa = true;
      const o = beginne(n, dauer, true);
      try { const r = await p; try { localStorage.setItem(key, Date.now() - o.start); } catch (e) {} return r; }
      finally { beende(o); s.weiter(n); }
    },
    /** Meldet jede Aenderung an f, sofort auch den jetzigen Stand. */
    hoere(f) { hoerer.add(f); f(s); return () => hoerer.delete(f); },
  };
  return s;
}

const standZahl = s => (s.etwa && !s.aus ? "etwa " : "") + s.prozent + " %";

/** Balken mit Text und Prozentzahl. Endet von selbst, wenn er ersetzt wurde. */
function zeigeStand(ziel, s, text) {
  ziel.innerHTML = `<div class="lade" role="progressbar" aria-valuemin="0" aria-valuemax="100"><p><span></span><b aria-hidden="true"></b></p><i><u></u></i></div>`;
  const box = ziel.firstElementChild, zahl = box.querySelector("b"), balken = box.querySelector("u");
  box.querySelector("span").textContent = text; box.setAttribute("aria-label", text);
  let ab = null;
  ab = s.hoere(() => {
    if (!box.isConnected) { if (ab) ab(); return; }
    zahl.textContent = standZahl(s); balken.style.width = s.prozent + "%"; box.setAttribute("aria-valuenow", s.prozent);
  });
  return t => { box.querySelector("span").textContent = t; box.setAttribute("aria-label", t); };
}

/** Nur als Text, fuer Knoepfe und Zeilen: "Kurs wird geladen … 50 %" */
function textStand(ziel, s, text) {
  let zuletzt = null, ab = null;
  ab = s.hoere(() => {
    if (zuletzt != null && ziel.textContent !== zuletzt) { if (ab) ab(); return; }   // jemand anderes schreibt dort jetzt
    ziel.textContent = text + " " + standZahl(s); zuletzt = ziel.textContent;
  });
}

/** Grosse JSON-Datei mit Verlauf. Die Laenge im Antwortkopf gilt fuer die gepackte
    Datei, gelesen wird ausgepackt - verglichen wird deshalb mit der Groesse vom
    letzten Mal, beim ersten Mal mit der Vorgabe. */
async function ladeJson(url, s, vorgabe, opt) {
  const r = await fetch(url, opt);
  if (!r.ok) throw new Error("HTTP " + r.status);
  if (!r.body || !r.body.getReader) { const j = await r.json(); s.weiter(s.gesamt); return j; }
  const key = "ak.groesse." + url, leser = r.body.getReader(), text = new TextDecoder(), teile = [];
  let ziel = vorgabe, n = 0, gemeldet = 0;
  try { ziel = +localStorage.getItem(key) || vorgabe; } catch (e) {}
  for (;;) {
    const { done, value } = await leser.read();
    if (done) break;
    n += value.length; teile.push(text.decode(value, { stream: true }));
    const jetzt = Math.min(0.99, n / ziel) * s.gesamt;
    if (jetzt - gemeldet >= s.gesamt / 100) { s.weiter(jetzt - gemeldet); gemeldet = jetzt; }
  }
  try { localStorage.setItem(key, n); } catch (e) {}
  const j = JSON.parse(teile.join("") + text.decode());
  s.weiter(s.gesamt);
  return j;
}
