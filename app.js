"use strict";
/* =====================================================================
   AKTIEN-COCKPIT  ·  Kernanwendung
   ---------------------------------------------------------------------
   Enthält: Hilfsfunktionen, Zwischenspeicher, Datenabruf, Indikatoren,
   Analyse, Suche, Favoriten, Detailansicht, Dossier, Anzeigewährung,
   Aktualisierung und Newsfeed.
   Das Depot liegt in depot.js und wird danach geladen.
   ===================================================================== */

/* =====================================================================
   Aktien-Cockpit – Suche, Favoriten, Scoring, Zonen
   ===================================================================== */

/* ---------- Hilfsfunktionen ---------- */
const $ = s => document.querySelector(s);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lin = (x, x0, x1) => x == null || !isFinite(x) ? null : clamp((x - x0) / (x1 - x0) * 100, 0, 100);
const fmtNum = (v, cur, dig) => v == null || !isFinite(v) ? "–" :
  new Intl.NumberFormat("de-DE", cur ? {style:"currency",currency:cur,maximumFractionDigits:dig??2,minimumFractionDigits:dig??2} : {maximumFractionDigits:dig??2}).format(v);
const fmtPct = (v, signed=true) => v == null || !isFinite(v) ? "–" :
  (signed && v > 0 ? "+" : "") + new Intl.NumberFormat("de-DE",{maximumFractionDigits:1,minimumFractionDigits:1}).format(v*100) + " %";
const fmtBig = v => {
  if (v == null || !isFinite(v)) return "–";
  const a = Math.abs(v);
  if (a >= 1e12) return (v/1e12).toFixed(2).replace(".",",") + " Bio.";
  if (a >= 1e9)  return (v/1e9).toFixed(2).replace(".",",") + " Mrd.";
  if (a >= 1e6)  return (v/1e6).toFixed(1).replace(".",",") + " Mio.";
  return fmtNum(v);
};
const raw = v => (v && typeof v === "object") ? (isFinite(v.raw) ? v.raw : null) : (isFinite(v) ? v : null);
const chgCls = v => v == null ? "neu" : v > 0.0001 ? "pos" : v < -0.0001 ? "neg" : "neu";

/* ---------- Lokaler Cache (localStorage, mit Ablauf) ---------- */
/* Wie lange ein Zwischenspeicher-Eintrag hoechstens liegen bleiben darf, egal
   wofuer er gedacht war. Ohne diese Grenze sammeln sich Kurse und Kennzahlen
   von Titeln an, die man einmal angesehen und danach nie wieder geoeffnet hat -
   geloescht wurde bisher erst, wenn der Speicher voll lief. */
const CACHE_MAX_ALTER = 7 * 24 * 60 * 60 * 1000;      // sieben Tage

const Cache = {
  /* Abgelaufenes aufraeumen. Laeuft einmal beim Start, nicht bei jedem Zugriff:
     Es geht um Speicherplatz, nicht um Genauigkeit - die Frische pruefen die
     Aufrufer ohnehin einzeln ueber ihre eigene Haltbarkeit. */
  prune() {
    let weg = 0;
    try {
      const jetzt = Date.now();
      for (const k of Object.keys(localStorage)) {
        if (!k.startsWith("ak.cache.")) continue;
        try {
          const it = JSON.parse(localStorage.getItem(k));
          if (!it || typeof it.t !== "number" || jetzt - it.t > CACHE_MAX_ALTER) {
            localStorage.removeItem(k); weg++;
          }
        } catch (e) { localStorage.removeItem(k); weg++; }
      }
    } catch (e) {}
    return weg;
  },

  /* wie get(), liefert zusätzlich den Speicherzeitpunkt */
  getEntry(key, ttlMs) {
    try {
      const it = JSON.parse(localStorage.getItem("ak.cache." + key));
      if (it && Date.now() - it.t < ttlMs) return it;
    } catch (e) {}
    return null;
  },
  /* zwischengespeicherte Daten verwerfen (optional nur ein Präfix) */
  clear(prefix) {
    try {
      const p = "ak.cache." + (prefix || "");
      Object.keys(localStorage).filter(k => k.startsWith(p)).forEach(k => localStorage.removeItem(k));
    } catch (e) {}
  },
  get(key, ttlMs) {
    try {
      const it = JSON.parse(localStorage.getItem("ak.cache." + key));
      if (it && Date.now() - it.t < ttlMs) return it.v;
    } catch (e) {}
    return null;
  },
  set(key, v) {
    try { localStorage.setItem("ak.cache." + key, JSON.stringify({ t: Date.now(), v })); }
    catch (e) { // Speicher voll -> Cache leeren und erneut versuchen
      try {
        Object.keys(localStorage).filter(k => k.startsWith("ak.cache.")).forEach(k => localStorage.removeItem(k));
        localStorage.setItem("ak.cache." + key, JSON.stringify({ t: Date.now(), v }));
      } catch (e2) {}
    }
  }
};

/* ---------- Netzwerkschicht: mehrere Wege mit automatischem Failover ----------
   Yahoo sendet selbst keine CORS-Kopfzeilen; ein Zwischenweg ist deshalb Pflicht,
   nicht Komfort. Stand der Pruefung (siehe README): corsproxy.io verlangt
   inzwischen einen bezahlten Tarif (HTTP 403), allorigins und codetabs
   antworteten mit 502/522. Der Textleser r.jina.ai lieferte stabil und spiegelt
   die eigene Herkunft in Access-Control-Allow-Origin - er steht daher zuerst.
   Die uebrigen Wege bleiben als Reserve stehen: sie kosten nichts, wenn sie
   schnell scheitern, und waren zeitweise wieder erreichbar. */
const PROXIES = [
  { name: "jina",
    url: u => "https://r.jina.ai/" + u,
    kopf: { "x-respond-with": "text" },
    text: true },   // kann auch ganze Seiten als Klartext liefern
  { name: "codetabs",
    url: u => "https://api.codetabs.com/v1/proxy?quest=" + encodeURIComponent(u) },
  { name: "allorigins-get",
    url: u => "https://api.allorigins.win/get?url=" + encodeURIComponent(u),
    schale: d => (typeof d.contents === "string" ? JSON.parse(d.contents) : d) },
  { name: "allorigins-raw",
    url: u => "https://api.allorigins.win/raw?url=" + encodeURIComponent(u) },
  { name: "corsproxy",
    url: u => "https://corsproxy.io/?url=" + encodeURIComponent(u) },
];

/* Antwort als Text lesen und das JSON herausschneiden. Der Textleser stellt der
   Antwort je nach Betriebsart ein paar Zeilen Klartext voran ("URL Source: ...");
   ohne dieses Zurechtschneiden scheitert JSON.parse daran. */
function jsonAusText(txt) {
  const i = txt.indexOf("{");
  if (i < 0) throw new Error("Kein JSON in der Antwort");
  return JSON.parse(i === 0 ? txt : txt.slice(i));
}

/* Bruecke zur Mac-App (mac/main.swift). Sie laesst nur Yahoo und das lokale Ollama zu. */
async function nativHole(url, { method = "GET", body = null } = {}) {
  const a = await window.akNativ(url, method, body);
  return new Response(a.text, { status: a.status });
}

async function fetchDurch(url, { alsText = false, validate, timeout = 12000 } = {}) {
  const start = +(sessionStorage.getItem("ak.proxy") || 0);
  let lastErr = null;
  /* In der Mac-App ohne Zwischenweg: schneller und ohne dessen Abruflimit. */
  if (window.akNativ && !alsText && /^https:\/\/query[12]\.finance\.yahoo\.com\//.test(url)) {
    try {
      const res = await nativHole(url);
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      if (validate && !validate(data)) throw new Error("Unerwartetes Format");
      return data;
    } catch (e) { lastErr = e; }
  }
  for (let i = 0; i < PROXIES.length; i++) {
    const idx = (start + i) % PROXIES.length;
    const weg = PROXIES[idx];
    /* Seiten in Textform koennen nur Wege liefern, die das ausdruecklich
       anbieten - die uebrigen reichen HTML durch, das hier niemand braucht. */
    if (alsText && !weg.text) continue;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    try {
      const res = await fetch(weg.url(url), {
        signal: ctrl.signal,
        headers: weg.kopf || undefined,
      });
      clearTimeout(timer);
      if (!res.ok) throw new Error("HTTP " + res.status);
      const roh = await res.text();
      let data;
      if (alsText) {
        data = roh;
      } else {
        data = jsonAusText(roh);
        if (weg.schale) data = weg.schale(data);
      }
      if (validate && !validate(data)) throw new Error("Unerwartetes Format");
      sessionStorage.setItem("ak.proxy", String(idx));   // erfolgreichen Weg merken
      return data;
    } catch (e) { clearTimeout(timer); lastErr = e; }
  }
  throw lastErr || new Error("Keine Datenquelle erreichbar");
}

function fetchJson(url, validate, timeout = 12000) {
  return fetchDurch(url, { validate, timeout });
}

/* ---------- Kursdaten (Yahoo Chart-API) ---------- */
/* ---------- Eigene Kursdateien ----------
   Stuendlich legt eine GitHub Action fuenf Jahre Tageskurse der verbreiteten Titel
   auf dem Zweig "kurse" ab (scripts/build_kurse.js). Damit steht die Seite sofort;
   der Live-Kurs kommt danach im Hintergrund ueber die Zwischenwege. */
let KURS_QUELLE = "https://raw.githubusercontent.com/axelrock2/Aktienanalyse/kurse/";
const KURS_ALT = 4 * 864e5;            // aelter ist die Datei kein Ersatz mehr (langes Wochenende)
const KursDatei = {
  prom: null, seit: 0, reihen: new Map(),
  hol(pfad) {
    const ab = new AbortController(), uhr = setTimeout(() => ab.abort(), 6000);
    return fetch(KURS_QUELLE + pfad, { signal: ab.signal }).then(r => r.ok ? r.json() : Promise.reject(new Error("HTTP " + r.status))).finally(() => clearTimeout(uhr));
  },
  /* Verzeichnis: { titel: { "SAP.DE": Zeitpunkt } }. Alle zehn Minuten neu. */
  index() {
    if (!KURS_QUELLE) return Promise.resolve(null);
    if (!this.prom || Date.now() - this.seit > 600000) {
      this.seit = Date.now(); this.reihen.clear();
      this.prom = this.hol("index.json").catch(() => null);
    }
    return this.prom;
  },
  async lade(symbol, range) {
    if (!["3mo", "2y", "5y"].includes(range)) return null;
    const ix = await this.index(), stand = ix && ix.titel && ix.titel[symbol];
    if (!stand || Date.now() - stand > KURS_ALT) return null;
    if (!this.reihen.has(symbol)) this.reihen.set(symbol, this.hol(symbol.replace(/[^\w.-]/g, "_") + ".json").then(packeAus));
    const k = await this.reihen.get(symbol).catch(() => { this.reihen.delete(symbol); return null; });
    return k && kursSchnitt(k, range);
  },
};
function packeAus(d) {
  let t = 0;
  return { meta: d.meta, stand: d.stand, t: d.t.map(x => (t += x) * 1000), c: d.c, a: d.a, o: d.o, h: d.h, l: d.l, v: d.v };
}
/** Schneidet wie Yahoo: ab demselben Kalendertag vor zwei Jahren (oder drei Monaten), am Ort der Boerse. */
function kursSchnitt(k, range, jetzt = Date.now()) {
  if (range === "5y") return k;
  const d = new Date(boersenTag(jetzt, zoneVon(k)) + "T00:00:00Z");
  if (range === "2y") d.setUTCFullYear(d.getUTCFullYear() - 2); else d.setUTCMonth(d.getUTCMonth() - 3);
  const ab = d.toISOString().slice(0, 10), i = k.t.findIndex(t => boersenTag(t, zoneVon(k)) >= ab);
  if (i <= 0) return k;
  const aus = { meta: k.meta, stand: k.stand };
  for (const f of ["t", "c", "a", "o", "h", "l", "v"]) aus[f] = k[f].slice(i);
  return aus;
}

/** Kursspanne, die bis zu diesem Zeitpunkt reicht. Nicht "max": Dort schickt Yahoo trotz
    interval=1d nur Monats- oder Quartalskurse, und jede Linie ueber 200 Tage waere falsch. */
function spanneSeit(ms, jetzt = Date.now()) {
  const j = (jetzt - ms) / (365 * 864e5);
  return j > 9 ? "ab" + Math.max(1970, new Date(ms).getUTCFullYear() - 1) : j > 4 ? "10y" : j > 1.8 ? "5y" : "2y";
}
/** Lange Reihen bleiben nur im Arbeitsspeicher, im Browserspeicher verdraengten sie alles andere. */
const LangeReihen = new Map();

/** Tageskurse. live: Kursdatei uebergehen und den aktuellen Kurs holen. */
/* mind: So viele Kurstage braucht der Aufrufer. Analysen 30; wer nur den Kurs will
   (Depot, Einlesen), kommt mit zwei aus - sonst fehlte jeder Boersenneuling. */
async function loadChart(symbol, range = "2y", live = false, mind = 30) {
  /* "chart2": seit es bereinigte Kurse gibt. Mit dem alten Schluessel kaemen
     aus dem Zwischenspeicher Reihen ohne das Feld a zurueck. */
  const key = "chart2." + symbol + "." + range, lang = /^ab\d{4}$/.test(range);
  const entry = lang ? (e => e && Date.now() - e.t < 600000 ? e : null)(LangeReihen.get(key)) : Cache.getEntry(key, 10 * 60 * 1000);
  if (entry) { if (entry.v.c.length < mind) throw new Error("Zu wenige Kursdaten"); Fresh.note(symbol, entry.t); return entry.v; }
  if (!live) {
    const k = await KursDatei.lade(symbol, range).catch(() => null);
    if (k && k.c.length >= 30) { Fresh.note(symbol, k.stand); return k; }
  }
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?${
    lang ? `period1=${Date.UTC(+range.slice(2), 0, 1) / 1000}&period2=${Math.ceil(Date.now() / 36e5) * 3600}` : "range=" + range}&interval=1d&events=div`;
  const data = await fetchJson(url, d => d && d.chart && d.chart.result && d.chart.result[0], lang ? 25000 : undefined);
  const r = data.chart.result[0];
  const q = r.indicators.quote[0] || {};
  /* a = um Ausschuettungen bereinigter Schlusskurs. c bleibt der gehandelte
     Kurs: Zonen, Chart und Anzeige brauchen ihn. Jede RENDITE dagegen muss die
     Dividende enthalten - Allianz brachte ueber fuenf Jahre 24 statt 18 Prozent
     im Jahr, der Unterschied sind allein die Ausschuettungen. */
  const adj = r.indicators.adjclose && r.indicators.adjclose[0] && r.indicators.adjclose[0].adjclose;
  const out = { meta: r.meta || {}, stand: Date.now(), t: [], c: [], a: [], o: [], h: [], l: [], v: [] };
  (r.timestamp || []).forEach((ts, i) => {
    const c = q.close ? q.close[i] : null;
    if (c == null || !isFinite(c)) return;
    out.t.push(ts * 1000); out.c.push(c);
    out.a.push(adj && adj[i] != null && isFinite(adj[i]) ? adj[i] : c);
    /* Eröffnung: echte, sonst Schluss des Vortags (reale Marktmechanik,
       keine Erfindung). Der erste Tag nimmt seinen eigenen Schluss. */
    /* Number.isFinite, nicht isFinite: isFinite(null) ist true, und eine Luecke im
       Tagestief wuerde als Kurs 0 zum 52-Wochen-Tief. */
    const da = feld => q[feld] && Number.isFinite(q[feld][i]) ? q[feld][i] : null;
    const openReal = da("open");
    out.o.push(openReal != null ? openReal : (out.c.length > 1 ? out.c[out.c.length - 2] : c));
    out.h.push(da("high") ?? c);
    out.l.push(da("low") ?? c);
    out.v.push(da("volume") ?? 0);
  });
  if (out.c.length) lang ? LangeReihen.set(key, { t: Date.now(), v: out }) : Cache.set(key, out);
  if (out.c.length < mind) throw new Error("Zu wenige Kursdaten");
  Fresh.note(symbol, out.stand);
  return out;
}

/* ---------- Fundamentaldaten (bestmöglich, mit sanftem Scheitern) ---------- */
/* ---------- Bilanzkennzahlen aus data/fundamentals.json ----------
   Wird von der GitHub Action taeglich befuellt (SEC EDGAR + optional
   Alpha Vantage). Fehlt die Datei oder der Titel, bleiben die Felder leer –
   wie bisher, nur eben oft gefuellt. */
const Fundamentals = {
  data: null,
  notierung: null,
  prom: null,
  /* Das laufende Versprechen merken, nicht ein Ja/Nein-Kennzeichen.
     Zuvor wurde "geladen" gesetzt, BEVOR der Abruf zurueck war. Rufen mehrere
     Karten gleichzeitig auf - und genau das tun sie -, bekamen alle ausser der
     ersten sofort data = null zurueck, fielen auf Yahoo zurueck und schrieben
     dort ein "none" in den Zwischenspeicher. Ergebnis waren Karten, denen die
     Kennzahlen scheinbar zufaellig fehlten. Gleiches Muster wie bei
     loadBenchmark() weiter unten. */
  load() {
    if (!this.prom) {
      this.prom = fetch("data/fundamentals.json?v=" + Date.now())
        /* Eine Fehlerantwort muss in den catch laufen. Zuvor stand hier
           ": null", und die naechste Stufe machte daraus this.data = {} -
           ein leeres, aber WAHRES Objekt. Die Seite hielt die Datei dann fuer
           geladen und fand nur nie einen Titel: keine Kennzahlen, kein
           Faktorprofil, kein Score, und nirgends ein Hinweis warum. */
        .then(r => r.ok ? r.json() : Promise.reject(new Error("HTTP " + r.status)))
        .then(j => {
          if (!j || !j.data) throw new Error("Datei ohne data-Abschnitt");
          this.data = j.data;
          this.notierung = j.notierung || {};
          return this.data;
        })
        .catch(() => {
          /* Den Fehlschlag NICHT merken. Das Versprechen wird oben
             zwischengespeichert, damit gleichzeitige Aufrufe nicht
             durcheinanderlaufen - gespeichert bleiben soll aber nur der
             Erfolg. Sonst schaltet ein einziger misslungener Abruf die
             Fundamentaldaten fuer die ganze Sitzung ab, und seit dem Cockpit
             haengen daran drei Abschnitte und der Gesamt-Score.

             Genau das ist beim Ausrollen passiert: Die GitHub Action hatte
             die Datei gerade ersetzt, ein Abruf fiel hinein, und die Seite
             zeigte bis zum Neuladen weder Faktorprofil noch Bewertung. */
          this.prom = null;
          this.data = null;
          return null;
        });
    }
    return this.prom;
  },
  /* Welcher Datensatz gehoert zu dieser Notierung?

     Frueher wurde das Boersenkuerzel abgeschnitten. MRK.DE - die Merck KGaA -
     bekam dadurch die Bilanz der amerikanischen Merck & Co., und Apple in
     Frankfurt (APC.DE) bekam gar keine. Die Zuordnung kommt jetzt aus der
     Datei selbst und beruht auf dem Firmennamen. */
  schluessel(symbol) {
    const s = String(symbol || "").toUpperCase();
    if (!this.data) return null;
    if (this.data[s]) return s;
    const z = this.notierung && this.notierung[s];
    return z && this.data[z] ? z : null;
  },
  get(symbol) {
    const k = this.schluessel(symbol);
    return k ? this.data[k] : null;
  },

  /* Marktkennzahlen in der Form, die loadFundamentals liefert.
     Zwei Einheiten muessen dabei umgerechnet werden, sonst rechnen die Scores
     mit falschen Groessenordnungen:
       - debtToEquity kommt als Verhaeltnis (0,78), die Bewertung erwartet
         Yahoos Prozentskala (78) - siehe lin(...,20,250) weiter unten.
       - recommendation kommt als "Strong Buy", der Rest des Programms liest
         Yahoos Schluessel "strong_buy". */
  async marktKennzahlen(symbol, kursWaehrung) {
    await this.load();
    const e = this.get(symbol);
    const m = e && e.markt;
    if (!m) return null;
    const z = v => (typeof v === "number" && isFinite(v)) ? v : null;

    /* Verhaeltniszahlen (KGV, ROE, Margen, Beta) sind waehrungsneutral und
       gelten fuer jede Notierung desselben Unternehmens. Betragsgroessen sind
       es nicht: die Watchlist fuehrt "SAP", das ist der US-Hinterlegungsschein
       in USD; wer SAP.DE ansieht, sieht EUR. Ein USD-Kursziel neben einem
       EUR-Kurs waere stillschweigend falsch - deshalb hier weglassen, statt
       eine Zahl zu zeigen, der man glauben koennte. */
    const gleicheWaehrung = !kursWaehrung || !m.kursWaehrung
      || String(kursWaehrung).toUpperCase() === String(m.kursWaehrung).toUpperCase();
    const betrag = v => (gleicheWaehrung ? z(v) : null);

    const out = {
      opMargin: z(m.opMargin), profitMargin: z(m.profitMargin),
      roe: z(m.roe), revGrowth: z(m.revGrowth),
      debtToEquity: z(m.debtToEquity) != null ? m.debtToEquity * 100 : null,
      fcf: betrag(m.fcf),
      trailingPE: z(m.trailingPE), forwardPE: z(m.forwardPE),
      divYield: z(m.divYield), marketCap: betrag(m.marketCap),
      peg: z(m.peg), beta: z(m.beta),
      targetMean: betrag(m.targetMean),
      recommendation: m.recommendation
        ? String(m.recommendation).toLowerCase().replace(/\s+/g, "_") : null,
      quelle: m.source || "data/fundamentals.json",
      kursWaehrung: m.kursWaehrung || null,
      finanz: istFinanzwert(e.sec && e.sec.sic),
    };
    return Object.values(out).some(v => v != null && v !== out.quelle) ? out : null;
  },
};

/* Banken, Versicherer, Immobilien: Ihre Schulden sind Rohstoff, nicht Last.
   Verschuldungsgrad, freier Cashflow, Altman Z und Current Ratio messen bei
   ihnen nichts. Geprueft wird der SIC-Schluessel, wo er vorliegt; sonst der
   Sektorname der Tickerdatenbank. */
function istFinanzwert(sic, sektor) {
  const n = parseInt(sic, 10);
  if (isFinite(n)) return (n >= 6000 && n <= 6599) || n === 6798;
  return sektor === "Financials" || sektor === "Real Estate";
}

/* Aus SEC-Rohdaten die Dossier-Scores rechnen. Gibt nur zurueck, was die
   Datenlage hergibt; fehlende Bausteine fuehren zu null, nicht zu Schaetzwerten. */
/* Modellwert gegen Marktwert, mit dem Diskontsatz DIESES Titels.
     Eigenkapitalkosten = Zins + bereinigtes Beta · Marktpraemie
     WACC = EK-Anteil · EK-Kosten + FK-Anteil · (Zins + Aufschlag) · (1 − Steuer)
   Verglichen werden Gesamtwerte, nicht Werte je Aktie: Ein Hinterlegungsschein
   verbrieft oft mehrere Aktien, und SAP kostet in Frankfurt etwas anderes als in
   New York - das Verhaeltnis ist in beiden Faellen dasselbe. */
function dcfAbstand(e, rf) {
  const d = e && e.dcf, mw = marktwertBilanz(e);
  if (!d) return null;
  if (d.nicht_anwendbar) return { grund: d.grund };
  if (!d.je_wacc || !(mw > 0) || !(d.anteile_mio > 0)) return null;
  if (rf === null) return { grund: `Für Bilanzen in ${e.sec.waehrung} fehlt ein passender risikofreier Zins – mit dem Dollarzins gerechnet wäre das Ergebnis irreführend.` };
  const K = AK_CONFIG.dcf, zins = rf ?? AK_CONFIG.capm.rfFallback;
  /* Dasselbe bereinigte Beta wie bei den Eigenkapitalkosten im Cockpit. */
  const betaRoh = d.beta != null ? betaBlume(d.beta) : null;
  const beta = betaRoh != null ? clamp(betaRoh, K.betaMin, K.betaMax) : 1;
  const ek = zins + beta * AK_CONFIG.capm.marktpraemie;
  const fk = Math.max(0, schuldenBilanz(e).schuld || 0);
  const wacc = (mw * ek + fk * (zins + K.kreditaufschlag) * (1 - K.steuersatz)) / (mw + fk);
  /* Wert zum WACC, linear zwischen den Stuetzstellen der Datei. Ausserhalb des
     Rasters gibt es keinen Wert statt eines geratenen. */
  const stuetz = Object.keys(d.je_wacc).map(Number).sort((a, b) => a - b);
  const bei = w => {
    const p = w * 100, o = stuetz.findIndex(x => x >= p);
    if (o < 0 || (o === 0 && stuetz[0] > p)) return null;
    const x1 = stuetz[o], y1 = d.je_wacc[String(x1.toFixed(1))].je_anteil;
    if (x1 === p) return y1;
    const x0 = stuetz[o - 1], y0 = d.je_wacc[String(x0.toFixed(1))].je_anteil;
    return y0 + (y1 - y0) * (p - x0) / (x1 - x0);
  };
  const abstand = w => { const v = bei(w); return v == null ? null : v * d.anteile_mio * 1e6 / mw - 1; };
  const mitte = abstand(wacc);
  /* Die Datei fuehrt nur positive Werte. Liegt der Satz im gerechneten Raster und
     fehlt trotzdem ein Wert, zehren die Schulden den Modellwert auf. */
  if (mitte == null && wacc >= 0.05 && wacc <= 0.16) return { grund: "Nach Abzug der Schulden bleibt im Modell kein positiver Wert. Das spricht für ein untypisches Basisjahr (Investitionswelle), nicht für ein wertloses Unternehmen." };
  if (mitte == null) return { grund: `Der Diskontsatz von ${(wacc * 100).toFixed(1).replace(".", ",")} % liegt außerhalb des gerechneten Bereichs.` };
  /* Ein Modell, das den Markt um mehr als das Anderthalbfache ueber- oder um 80
     Prozent unterbietet, hat fast immer ein untypisches Basisjahr erwischt -
     Amazon in einer Investitionswelle, eine Reederei am Ratenhoch. */
  const gt = d.terminal_wachstum / 100, netto = d.nettoverschuldung_mio;
  const rechne = (g1, g2) => dcfGesamt(d.basis_fcf_mio, wacc, gt, g1, g2, d.jahre_seit_stichtag || 0);
  const beiWachstum = g => (rechne(g, Math.max(gt, g / 2)) - netto) * 1e6 / mw - 1;
  const g1 = d.wachstum_phase1 / 100, rechenbar = d.basis_fcf_mio > 0 && netto != null;
  if (mitte > K.unplausibelOben || mitte < K.unplausibelUnten) return { grund:
    `Das Modell läge ${mitte > 0 ? "beim " + (1 + mitte).toFixed(1).replace(".", ",") + "-Fachen des" : Math.round(-mitte * 100) + " % unter dem"} Börsenwert. Das spricht für ein untypisches Basisjahr (Investitionswelle, Zyklusspitze), nicht für eine Fehlbewertung – deshalb kein Wert.` };
  return { abstand: mitte, tief: abstand(wacc + 0.01), hoch: abstand(wacc - 0.01),
           wacc, beta, betaBegrenzt: betaRoh != null && betaRoh !== beta, zins,
           wenigWachstum: rechenbar ? beiWachstum(g1 - K.wachstumsfehler) : null,
           vielWachstum: rechenbar ? beiWachstum(g1 + K.wachstumsfehler) : null,
           imKurs: rechenbar ? wachstumImKurs(g => rechne(g, g), mw / 1e6 + netto) : null,
           g1, g2: d.wachstum_phase2 / 100, gt, wachstumQuelle: d.wachstum_quelle,
           verguetung: d.verguetung_anteil, verguetungFehlt: d.verguetung_mio === null,
           basisJahre: d.basis_jahre || 1, basisAnstieg: d.basis_anstieg || 0 };
}

/* Unternehmenswert in Mio.: zehn Jahre Cashflow plus ewige Rente. Dieselbe
   Rechnung wie rechne_dcf() in scripts/dcf_core.py; die Formelpruefung
   vergleicht beide. */
function dcfGesamt(fcf0, wacc, gt, g1, g2, vergangen) {
  let fcf = fcf0, summe = 0;
  for (let jahr = 1; jahr <= 10; jahr++) {
    fcf *= 1 + (jahr <= 5 ? g1 : g2);
    const rest = Math.max(0, jahr - Math.max(jahr - 1, vergangen));
    summe += fcf * rest / (1 + wacc) ** (jahr - 0.5 * rest - vergangen);
  }
  return summe + fcf * (1 + gt) / (wacc - gt) / (1 + wacc) ** (9.5 - vergangen);
}

/* Die umgekehrte Frage: Um wie viel muesste der Cashflow zehn Jahre lang jedes
   Jahr wachsen, damit das Modell genau den Boersenwert ergibt? Der Wert steigt
   mit dem Wachstum, also genuegt Halbieren. Ausserhalb von -20 bis +60 Prozent
   gibt es keine Zahl. */
function wachstumImKurs(wert, ziel) {
  let u = -0.2, o = 0.6;
  if (!(ziel > wert(u) && ziel < wert(o))) return null;
  for (let i = 0; i < 40; i++) { const m = (u + o) / 2; if (wert(m) < ziel) u = m; else o = m; }
  return (u + o) / 2;
}

/* Einordnung an der Verteilung in AK_CONFIG.dcf.wachstumBisher. */
function wachstumEinordnung(g) {
  const V = AK_CONFIG.dcf.wachstumBisher, i = V.findIndex(v => g < v[0]);
  if (i === 0) return `mehr als ${V[0][1]} %`;
  if (i < 0) return `weniger als ${V[V.length - 1][1]} %`;
  return `${V[i][1]} bis ${V[i - 1][1]} %`;
}
const dcfImKursText = d => d.imKurs == null ? "" :
  `Der Kurs setzt voraus, dass der Cashflow zehn Jahre lang um ${(Math.abs(d.imKurs) * 100).toFixed(1).replace(".", ",")} % pro Jahr ${d.imKurs < 0 ? "schrumpft" : "wächst"}.`
  + (d.imKurs > 0 ? ` Mindestens so stark wuchs der Betriebsgewinn früher bei ${wachstumEinordnung(d.imKurs)} der großen US-Firmen.` : "");

/* Von welchem Cashflow aus gerechnet wurde. Regel und Messung: basis_cashflow()
   in scripts/dcf_core.py. */
const dcfBasisText = d => (d.basisJahre > 1
  ? `Ausgangspunkt ist der Dreijahresschnitt, weil der Cashflow zuletzt ungewöhnlich schwach war; er liegt ${Math.round(d.basisAnstieg * 100)} % über dem letzten Jahr.`
  : "Ausgangspunkt ist das letzte Geschäftsjahr.")
  + (d.verguetung >= 0.01 ? ` Abgezogen ist die Vergütung in Aktien, zuletzt ${Math.round(d.verguetung * 100)} % des freien Cashflows.`
    : d.verguetungFehlt ? " Eine Vergütung in Aktien ist nicht gemeldet und deshalb nicht abgezogen." : "");

function computeScores(entry, live) {
  if (!entry) return null;
  const s = entry.sec || {};
  const av = entry.av || {};
  const ser = s._series || {};
  const out = { source: entry.sec ? "SEC EDGAR" : (entry.av ? "Alpha Vantage" : null) };
  const num = v => (typeof v === "number" && isFinite(v)) ? v : null;

  /* --- Altman Z ---
     Zwei Formeln, weil es zwei Zwecke sind:
       Industrie (Altman 1968):  Z  = 1,2·A + 1,4·B + 3,3·C + 0,6·D + 1,0·E
                                 sicher ueber 2,99, kritisch unter 1,81
       uebrige (Altman 1995):    Z" = 6,56·A + 3,26·B + 6,72·C + 1,05·D'
                                 sicher ueber 2,60, kritisch unter 1,10
     Die erste ist an Industriebetrieben geschaetzt; ihr Umsatzglied haengt so
     stark am Geschaeftsmodell, dass Dienstleister und Softwarefirmen damit
     falsch liegen. Fuer Banken und Versicherer gibt es keine von beiden.
     D setzt den Marktwert ins Verhaeltnis zu den Schulden und braucht deshalb
     beides in EINER Waehrung. Fehlt ein Glied, gibt es keinen Wert - eine
     Summe ohne eines ihrer Glieder gegen dieselbe Schwelle zu halten, hiesse
     das fehlende mit null anzusetzen. */
  const ta = num(s.totalAssets), tl = num(s.totalLiabilities);
  const wc = (num(s.currentAssets) != null && num(s.currentLiabilities) != null)
    ? s.currentAssets - s.currentLiabilities : null;
  const re = num(s.retainedEarnings), ebit = num(s.ebit ?? s.operatingIncome);
  const rev = num(s.revenue), ek = num(s.equity);
  const mktCap = marktwertBilanz(entry);
  const sic = parseInt(s.sic, 10);
  if (ta > 0 && tl > 0 && wc != null && re != null && ebit != null && !(s.finanz || istFinanzwert(s.sic))) {
    const industrie = sic >= 2000 && sic <= 3999;
    const A = wc / ta, B = re / ta, C = ebit / ta;
    let z = null, oben, unten;
    if (industrie && mktCap != null && rev != null) {
      z = 1.2 * A + 1.4 * B + 3.3 * C + 0.6 * mktCap / tl + rev / ta;
      oben = 2.99; unten = 1.81; out.altmanFormel = "Z (Industrie, 1968)";
      /* Traegt der Boersenwert den groessten Teil, misst Z die Bewertung. */
      out.altmanKursgetrieben = 0.6 * mktCap / tl > z / 2;
    } else if (!industrie && ek != null) {
      z = 6.56 * A + 3.26 * B + 6.72 * C + 1.05 * ek / tl;
      oben = 2.6; unten = 1.1; out.altmanFormel = "Z″ (Nicht-Industrie, 1995)";
    }
    if (z != null) {
      out.altmanZ = z;
      out.altmanZone = z > oben ? "sicher" : z > unten ? "grau" : "kritisch";
    }
  }

  /* --- Piotroski F-Score (0–9) ---
     Piotroski (2000): Innerhalb guenstig bewerteter Aktien trennt ein
     Neun-Punkte-Check der Bilanzqualitaet die Gewinner von den Verlierern.

     Zwei Dinge waren hier vorher falsch:

     1. Kriterium 3 verglich den Nettogewinn mit dem Vorjahr, nicht die
        Gesamtkapitalrendite. Bei einem Unternehmen, das seine Bilanzsumme
        schneller ausweitet als den Gewinn, steigt der Gewinn und die Rendite
        faellt - das Kriterium sagte dann das Gegenteil dessen, was Piotroski
        prueft.

     2. Die Kriterien 6 (Current Ratio) und 7 (Verwaesserung) fehlten ganz,
        weil die noetigen Reihen nie mitgeschrieben wurden. Der Score konnte
        ueber sieben von neun Punkten nicht hinaus - und sieben von sieben las
        sich wie sieben von neun.

     Die Rendite wird wie bei Piotroski auf die Bilanzsumme zu JAHRESBEGINN
     bezogen, nicht auf die zum Jahresende: Der Gewinn ist ueber das Jahr mit
     dem Kapital erwirtschaftet worden, das am Anfang da war. */
  /* Alle Reihen am SELBEN Geschaeftsjahr festmachen. Zuvor nahm jede Reihe
     ihre eigenen juengsten Jahre: Bei Amazon verglich Kriterium 8 so die
     Bruttomarge von 2009 mit dem Umsatz von 2025. Fehlt ein Jahr, bleibt das
     Kriterium offen. */
  /* Das juengste Jahr, das Gewinn UND Bilanzsumme hat. */
  const j0 = Math.max(0, ...Object.keys(ser.netIncome || {}).filter(j => (ser.totalAssets || {})[j] != null).map(Number));
  out.geschaeftsjahr = j0 || null;
  const jahre = (k) => [0, 1, 2].map(i => num((ser[k] || {})[String(j0 - i)]));
  const [ni0, ni1] = jahre("netIncome");
  const [cfo0] = jahre("cashFlowOps");
  const [ta0, ta1, ta2] = jahre("totalAssets");
  const [rev0, rev1] = jahre("revenue");
  const [gp0, gp1] = jahre("grossProfit");
  const [ltd0, ltd1] = jahre("longTermDebt");
  const [ca0, ca1] = jahre("currentAssets");
  const [cl0, cl1] = jahre("currentLiabilities");
  const [sh0, sh1] = jahre("sharesOutstanding");

  const teile = (a, b) => (a != null && b > 0) ? a / b : null;
  const roa0 = teile(ni0, ta1);          // Rendite auf das Kapital zu Jahresbeginn
  const roa1 = teile(ni1, ta2);
  const cur0 = teile(ca0, cl0), cur1 = teile(ca1, cl1);

  const liste = [];
  let f = 0, fmax = 0;
  /* Jedes Kriterium mit Namen und beiden Jahreswerten - die Oberflaeche soll
     die Checkliste zeigen koennen, nicht nur die Summe. */
  const krit = (nr, name, bedingung, wert) => {
    if (bedingung == null) { liste.push({ nr, name, erfuellt: null, wert }); return; }
    fmax++; if (bedingung) f++;
    liste.push({ nr, name, erfuellt: !!bedingung, wert });
  };
  /* Deutsche Schreibweise samt Minuszeichen - toFixed liefert einen
     Bindestrich, der Rest der Seite zeigt ein echtes Minus. */
  const fmtK = (v, d = 2) => (v < 0 ? "−" : "") + Math.abs(v).toFixed(d).replace(".", ",");
  const fmtQ = (a, b, d = 2) => (a == null || b == null) ? null
    : `${fmtK(a, d)} → ${fmtK(b, d)}`;

  // Rentabilitaet
  krit(1, "Gesamtkapitalrendite positiv", roa0 == null ? null : roa0 > 0,
       roa0 == null ? null : fmtK(roa0 * 100, 1) + " %");
  /* Vorzeichen selbst setzen: fmtBig liefert einen Bindestrich, in derselben
     Tabelle steht daneben ein echtes Minus. */
  krit(2, "Operativer Cashflow positiv", cfo0 == null ? null : cfo0 > 0,
       cfo0 == null ? null : (cfo0 < 0 ? "−" : "")
         + (typeof fmtBig === "function" ? fmtBig(Math.abs(cfo0)) : String(Math.abs(cfo0))));
  krit(3, "Gesamtkapitalrendite gestiegen",
       (roa0 == null || roa1 == null) ? null : roa0 > roa1,
       fmtQ(roa1 != null ? roa1 * 100 : null, roa0 != null ? roa0 * 100 : null, 1));
  krit(4, "Cashflow über dem Gewinn", (cfo0 == null || ni0 == null) ? null : cfo0 > ni0,
       (cfo0 != null && ni0 != null && ta1 > 0)
         ? fmtQ(ni0 / ta1 * 100, cfo0 / ta1 * 100, 1) : null);
  // Verschuldung, Liquiditaet, Finanzierung
  /* Bezogen auf die MITTLERE Bilanzsumme des Jahres, wie bei Piotroski. Wer keine
     Schulden hat, kann keine abbauen - das ist bestanden, nicht verfehlt. */
  const hebel = (l, e, a) => teile(l, ta2 != null && e != null && a != null ? (e + a) / 2 : e);
  const hb0 = hebel(ltd0, ta0, ta1), hb1 = hebel(ltd1, ta1, ta2);
  krit(5, "Langfristige Verschuldung gesunken",
       (hb0 == null || hb1 == null) ? null : hb0 < hb1 || (hb0 === 0 && hb1 === 0),
       fmtQ(hb1 != null ? hb1 * 100 : null, hb0 != null ? hb0 * 100 : null, 1));
  krit(6, "Current Ratio gestiegen", (cur0 == null || cur1 == null) ? null : cur0 > cur1,
       fmtQ(cur1, cur0));
  /* Die Aktienzahl meldet die SEC so, wie sie im jeweiligen Jahr war - nach
     einem Split springt sie um den Splitfaktor. Nvidia teilte 2024 im
     Verhaeltnis 10:1; das als "neue Aktien ausgegeben" zu werten, waere falsch.
     Aendert sich die Zahl um mehr als die Haelfte nach oben oder ein Drittel
     nach unten, ist ein Split die weit wahrscheinlichere Erklaerung als eine
     Emission dieser Groesse - das Kriterium bleibt dann offen statt falsch. */
  const shVerhaeltnis = (sh0 != null && sh1 > 0) ? sh0 / sh1 : null;
  const splitVerdacht = shVerhaeltnis != null && (shVerhaeltnis >= 1.5 || shVerhaeltnis <= 0.67);
  krit(7, "Keine neuen Aktien ausgegeben",
       (shVerhaeltnis == null || splitVerdacht) ? null : shVerhaeltnis <= 1.001,
       shVerhaeltnis == null ? null
         : splitVerdacht ? "Aktienzahl ×" + fmtK(shVerhaeltnis) + " – Split?"
         : fmtK((shVerhaeltnis - 1) * 100, 1) + " %");
  // Operative Effizienz
  krit(8, "Bruttomarge gestiegen",
       (teile(gp0, rev0) == null || teile(gp1, rev1) == null) ? null
         : teile(gp0, rev0) > teile(gp1, rev1),
       fmtQ(teile(gp1, rev1) != null ? teile(gp1, rev1) * 100 : null,
            teile(gp0, rev0) != null ? teile(gp0, rev0) * 100 : null, 1));
  krit(9, "Kapitalumschlag gestiegen",
       (teile(rev0, ta1) == null || teile(rev1, ta2) == null) ? null
         : teile(rev0, ta1) > teile(rev1, ta2),
       fmtQ(teile(rev1, ta2), teile(rev0, ta1)));

  /* Eine Verwaesserung von bis zu 0,1 Prozent gilt als keine: Die gemeldete
     Aktienzahl schwankt durch Rundung und Stichtag auch ohne Ausgabe. */
  if (fmax >= 6 && !(s.finanz || istFinanzwert(s.sic))) {
    out.piotroski = f;
    out.piotroskiMax = fmax;
    out.piotroskiListe = liste;
  }

  /* --- DCF ---
     Aus dem Rechenkern scripts/dcf_core.py, nicht mehr nachgebaut. Hier stand
     eine zweite, einfachere Rechnung: operativer Cashflow OHNE Abzug der
     Investitionen, fester Diskontsatz, keine Schulden - und sie lief auch fuer
     Banken. Zwei Modelle auf einer Seite, die sich widersprechen, sind eines
     zu viel. */
  const dcf = dcfAbstand(entry, live && live.rf);
  if (dcf) out.dcf = dcf;

  /* Alpha-Vantage-Kennzahlen durchreichen */
  if (av.PriceToBookRatio != null) out.priceToBook = av.PriceToBookRatio;
  if (av.EVToEBITDA != null) out.evEbitda = av.EVToEBITDA;
  if (av.PriceToSalesRatioTTM != null) out.priceToSales = av.PriceToSalesRatioTTM;
  if (av.ReturnOnEquityTTM != null) out.roe = av.ReturnOnEquityTTM;
  if (av.PEGRatio != null) out.peg = av.PEGRatio;

  return out;
}

async function loadFundamentals(symbol, kursWaehrung) {
  const key = "fund4." + symbol + (kursWaehrung ? "." + kursWaehrung : "");
  const cached = Cache.get(key, 12 * 60 * 60 * 1000);
  if (cached) return cached === "none" ? null : cached;

  /* Zuerst die taeglich per GitHub Action gefuellte Datei: kein Netzweg, sofort
     verfuegbar. Der Yahoo-Baustein quoteSummary verlangt seit 2024 ein
     Cookie-und-Crumb-Paar; ueber einen CORS-Zwischenweg ist das grundsaetzlich
     nicht zu erfuellen und endet mit "Invalid Crumb". Ihn zuerst zu versuchen
     hiesse, bei jedem Titel alle Zwischenwege leerlaufen zu lassen. */
  try {
    const lokal = await Fundamentals.marktKennzahlen(symbol, kursWaehrung);
    if (lokal) {
      /* Bei Titeln, deren Zahlen von der US-Notierung stammen (SAP.DE von SAP),
         fehlen Boersenwert und Cashflow. Beides steht in den Jahresabschluessen. */
      if (lokal.marketCap == null || (lokal.fcf == null && !lokal.finanz)) {
        try {
          const b = await ladeBilanz(symbol);
          if (b) {
            const c = (await loadChart(symbol)).c;
            const eigen = rdKennzahlen(b, c[c.length - 1], kursWaehrung, await rdFx(b.waehrung, kursWaehrung));
            /* Nur als Paar: Beide in der Kurswaehrung, sonst waere die Rendite schief. */
            if (eigen.marketCap != null) { lokal.marketCap = eigen.marketCap; lokal.fcf = eigen.fcf; }
          }
        } catch (e) { return lokal; /* Netzfehler: ohne die zwei Werte, aber nicht merken */ }
      }
      Cache.set(key, lokal); return lokal;
    }
  } catch (e) { /* Datei fehlt oder ist unlesbar -> Yahoo versuchen */ }

  /* Zweitens aus den Jahresabschluessen selbst rechnen (rundum.js). Das deckt
     alle Titel ausserhalb der Watchlist ab. Bis Dezember 2026 las die Seite hier
     stockanalysis.com ueber einen Textleser; die Quelle verlangt dort inzwischen
     eine Bot-Pruefung, und die umgeht dieses Projekt nicht. Kursziel, erwartetes
     KGV und PEG gibt es deshalb nur noch fuer die Watchlist. */
  try {
    const b = await ladeBilanz(symbol);
    if (b) {
      const c = (await loadChart(symbol)).c;
      const live = rdKennzahlen(b, c[c.length - 1], kursWaehrung, await rdFx(b.waehrung, kursWaehrung));
      Cache.set(key, live);
      return live;
    }
  } catch (e) { return null; /* Netzfehler nicht merken */ }

  /* Frueher folgte hier ein Rueckfall auf Yahoos quoteSummary. Der ist ersatzlos
     entfallen: Der Baustein verlangt ein Cookie-und-Crumb-Paar, das ein
     CORS-Zwischenweg prinzipiell nicht mitliefern kann - die Antwort lautet
     ausnahmslos {"error":{"code":"Unauthorized","description":"Invalid Crumb"}}.
     Er konnte also nie etwas beitragen, kostete aber bei jedem nicht
     auffindbaren Titel zwei Hosts mal fuenf Zwischenwege an Wartezeit, bevor
     die Karte aufgab. Jetzt steht das Ergebnis sofort fest. */
  Cache.set(key, "none");
  return null;
}

/* ---------- Benchmark (MSCI-ACWI-ETF) für Relative Stärke ---------- */
/* Verfolgt, wie alt die ältesten angezeigten Kursdaten sind */
/* Alter der angezeigten Kurse: der aelteste unter den Favoriten. */
const Fresh = {
  stand: new Map(),
  note(symbol, ts) { if (ts) this.stand.set(symbol, ts); },
  get oldest() { const a = Favs.list().map(f => this.stand.get(f.s)).filter(Boolean); return a.length ? Math.min(...a) : null; },
};

/* In der Waehrung der Aktie: ACWI notiert in Dollar. Wer eine Euro-Rendite
   dagegenhaelt, misst den Wechselkurs mit - faellt der Dollar um fuenf Prozent,
   schien jede Euro-Aktie fuenf Prozent Schwaeche zu haben. */
const benchProm = new Map();
function loadBenchmark(waehrung) {
  const w = (fxBase(waehrung || "USD") || "USD").toUpperCase();
  if (!benchProm.has(w)) {
    benchProm.set(w, (async () => {
      const welt = await loadChart("ACWI", "2y");
      return w === "USD" ? welt : inWaehrung(welt, w);
    })().catch(() => { benchProm.delete(w); return null; }));
  }
  return benchProm.get(w);
}

/* Rechnet eine Kursreihe Tag fuer Tag in eine andere Waehrung um. An Tagen ohne
   Devisenkurs gilt der letzte bekannte. Der Tag ist der am Ort der jeweiligen
   Boerse, siehe boersenTag(). Yahoo nennt unter "EUR=X" die Euro je
   Dollar; jede Umrechnung laeuft deshalb ueber den Dollar. Pence werden zu Pfund.
   meta.kursWaehrung behaelt die urspruengliche Waehrung. */
async function inWaehrung(reihe, ziel, spanne = "2y") {
  const roh = (reihe.meta && reihe.meta.currency) || "";
  const von = fxBase(roh).toUpperCase(), nach = fxBase(ziel).toUpperCase();
  if (!von || !nach || roh === ziel) return reihe;
  const jeDollar = async w => {
    if (w === "USD" || von === nach) return () => 1;
    const fx = await loadChart(w + "=X", spanne);
    const tage = fx.t.map(t => boersenTag(t, zoneVon(fx)));
    let i = 0;                              // die Reihe laeuft vorwaerts, der Zeiger auch
    return t => { const tag = boersenTag(t, zoneVon(reihe)); while (i + 1 < tage.length && tage[i + 1] <= tag) i++; return fx.c[i]; };
  };
  const [a, b] = await Promise.all([jeDollar(von), jeDollar(nach)]);
  const mass = fxScale(roh);
  const faktor = reihe.t.map(t => mass * b(t) / a(t));
  const mal = feld => reihe[feld] && reihe[feld].map((x, i) => x * faktor[i]);
  return { meta: { ...reihe.meta, currency: nach, kursWaehrung: roh }, t: reihe.t, v: reihe.v,
           c: mal("c"), a: mal("a") || mal("c"), o: mal("o"), h: mal("h"), l: mal("l") };
}

/* ---------- Indikatoren ---------- */
function sma(arr, n) { if (arr.length < n) return null; let s = 0; for (let i = arr.length - n; i < arr.length; i++) s += arr[i]; return s / n; }
function rsi14(closes) {
  const n = 14;
  if (closes.length < n + 1) return null;
  let g = 0, l = 0;
  for (let i = 1; i <= n; i++) { const d = closes[i] - closes[i-1]; if (d > 0) g += d; else l -= d; }
  let ag = g / n, al = l / n;
  for (let i = n + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i-1];
    ag = (ag * (n-1) + Math.max(d,0)) / n;
    al = (al * (n-1) + Math.max(-d,0)) / n;
  }
  if (al === 0) return ag === 0 ? 50 : 100;   // ohne jede Bewegung weder ueberkauft noch ueberverkauft
  return 100 - 100 / (1 + ag / al);
}
function retOver(closes, days) {
  if (closes.length <= days) return null;
  const a = closes[closes.length - 1 - days], b = closes[closes.length - 1];
  return a > 0 ? b / a - 1 : null;
}
function pivots(chart, lookback = 140, w = 4) {
  const n = chart.c.length, from = Math.max(w, n - lookback);
  const highs = [], lows = [];
  for (let i = from; i < n - w; i++) {
    let isH = true, isL = true;
    for (let j = i - w; j <= i + w; j++) {
      if (chart.h[j] > chart.h[i]) isH = false;
      if (chart.l[j] < chart.l[i]) isL = false;
    }
    if (isH) highs.push(chart.h[i]);
    if (isL) lows.push(chart.l[i]);
  }
  return { highs, lows };
}

/* ---------- Analyse: Scores + Zonen ---------- */
function analyse(chart, fund, bench) {
  const c = chart.c, price = c[c.length - 1];
  const s50 = sma(c, 50), s200 = sma(c, 200);
  const rsi = rsi14(c.slice(-260));
  const ber = chart.a || c;             // Renditen einschliesslich Ausschuettungen
  const J = kerzenJahr(chart), Q = Math.round(J / 4);
  const r63 = retOver(ber, Q), r126 = retOver(ber, Math.round(J / 2));
  /* Der Schluss des Vortags aus der Reihe. chartPreviousClose klingt danach,
     ist aber der Kurs VOR dem abgerufenen Zeitraum - bei zwei Jahren also der
     von vor zwei Jahren. Apple stand dadurch mit +34,5 % statt −0,55 % da. */
  const prevClose = c[c.length - 2];
  const dayChg = prevClose ? price / prevClose - 1 : null;
  const wk = c.slice(-J);
  const hi52 = Math.max(...wk, ...chart.h.slice(-J));
  const lo52 = Math.min(...wk, ...chart.l.slice(-J));
  const vol20 = sma(chart.v, 20), vol60 = sma(chart.v, 60);

  let rel = null;
  if (bench && r63 != null) {
    const z = zoneVon(chart), n = chart.t.length - 1;
    const br = renditeZwischen(bench, boersenTag(chart.t[n - Q], z), boersenTag(chart.t[n], z));
    if (br != null) rel = r63 - br;
  }

  /* --- Timing-Score --- */
  const trendUp = s200 != null && price > s200 && (s50 == null || s50 > s200 * 0.985);
  let trendComp = 0;
  if (s200 != null) { if (price > s200) trendComp += 40; if (s50 != null && price > s50) trendComp += 30; if (s50 != null && s50 > s200) trendComp += 30; }
  else trendComp = price > (s50 ?? price) ? 60 : 30;
  const comps = {
    "Trend (GD 50/200)":            { v: trendComp, w: .30 },
    "Momentum (6 Mon.)":            { v: lin(r126, -0.30, 0.40), w: .25 },
    "RSI-Lage":                     { v: rsi == null ? null : clamp(100 - Math.abs(rsi - 55) * 2.4, 0, 100), w: .15 },
    "Relative Stärke vs. Welt-Index": { v: rel == null ? null : lin(rel, -0.15, 0.15), w: .20 },
    "Volumen-Trend":                { v: vol60 ? lin(vol20 / vol60, 0.7, 1.4) : null, w: .10 },
  };
  let tw = 0, ts = 0;
  for (const k in comps) { const x = comps[k]; if (x.v != null) { ts += x.v * x.w; tw += x.w; } }
  const timing = tw > 0 ? Math.round(ts / tw) : null;

  /* --- Qualitäts-Score --- */
  let quality = null, qcomps = null;
  if (fund) {
    qcomps = {
      "Operative Marge":   fund.opMargin  != null ? lin(fund.opMargin, 0, 0.30) : null,
      "Eigenkapitalrendite": fund.roe     != null ? lin(fund.roe, 0, 0.30) : null,
      "Umsatzwachstum":    fund.revGrowth != null ? lin(fund.revGrowth, -0.05, 0.25) : null,
      /* Nicht bei Banken, Versicherern und Immobilien - siehe istFinanzwert. */
      "Verschuldung":      (fund.debtToEquity != null && !fund.finanz) ? 100 - lin(fund.debtToEquity, 20, 250) : null,
      "FCF-Rendite":       (fund.fcf != null && fund.marketCap && !fund.finanz) ? lin(fund.fcf / fund.marketCap, 0, 0.08) : null,
      "Bewertung (KGVe)":  fund.forwardPE != null ? (fund.forwardPE <= 0 ? 20 : 100 - lin(fund.forwardPE, 9, 48)) : null,
    };
    const vals = Object.values(qcomps).filter(v => v != null);
    if (vals.length >= 3) quality = Math.round(vals.reduce((a,b) => a+b, 0) / vals.length);
  }

  /* --- Ampel --- */
  let ampel = "y";
  if (timing != null) {
    if (timing >= 65 && (quality == null ? trendUp : quality >= 55)) ampel = "g";
    else if (timing < 40 || (quality != null && quality < 35)) ampel = "r";
  } else ampel = "n";

  /* --- Zonen ---
     Stop und Ziele werden in ATR gemessen, also in Tagesspannen. Zuvor lag der
     Stop fest 4,5 Prozent unter der Basis und Ziel 1 war der naechste
     Widerstand ueberhaupt. An 32 Titeln nachgemessen war beides untauglich:
     Der feste Stop entsprach je nach Titel 0,69 bis 2,84 ATR - Faktor vier
     Unterschied im echten Risiko bei gleicher Prozentzahl. Und weil Ziel 1
     typisch 2,8 Prozent entfernt lag, der Stop aber 4,3, kam das
     Chance/Risiko-Verhaeltnis strukturell unter 1 heraus (Median 0,98), obwohl
     die Seite selbst 2:1 als Richtwert nennt. Jetzt tragen beide Seiten
     denselben Massstab. Die Werte hier muessen mit scripts/chancen_core.py
     uebereinstimmen - sonst zeigen Karte und Chancenraum verschiedene Zahlen
     zum selben Titel. */
  const ZONENBREITE = 0.035, STOP_ATR = 1.5, RAUSCH_ATR = 1.0;
  const spanne = dsAtr(chart.h, chart.l, chart.c);
  const pv = pivots(chart);
  const support = Math.max(...pv.lows.filter(x => x < price * 0.995), -Infinity);
  const belowCands = [support, s50, s200].filter(x => x != null && isFinite(x) && x < price * 0.995);
  const zoneFloor = belowCands.length ? Math.max(...belowCands) : lo52;
  const entryLow = zoneFloor, entryHigh = Math.min(price, zoneFloor * (1 + ZONENBREITE));
  /* Ohne Tagesspanne kein ATR-Mass - dann die alte feste Regel als Rueckfall,
     damit die Karte nicht voellig leer bleibt. */
  const stop = spanne ? zoneFloor - STOP_ATR * spanne : zoneFloor * 0.955;

  /* Ein Widerstand naeher als eine Tagesspanne ist kein Niveau, sondern
     Rauschen - er wird uebersprungen, nicht zum Ziel erklaert. */
  const schwelle = price + (spanne ? RAUSCH_ATR * spanne : price * 0.005);
  const ueberKurs = pv.highs.filter(x => x > schwelle).sort((a, b) => a - b);
  const t1 = ueberKurs.length ? ueberKurs[0] : (hi52 > schwelle ? hi52 : null);
  /* Ziel 2 ist der naechste Widerstand UEBER Ziel 1 - sonst das 52-Wochen-Hoch,
     sonst gar keines. Frueher stand hier max(hi52, t1 * 1.06): mal das eine,
     mal das andere, der Abstand reichte von 6 bis 120 Prozent. Zwei Begriffe
     unter einem Namen. Fehlt ein zweites Niveau, wird jetzt keines erfunden. */
  const t2 = t1 == null ? null
    : (ueberKurs.find(x => x > t1 * 1.01) ?? (hi52 > t1 * 1.01 ? hi52 : null));
  const mid = (entryLow + entryHigh) / 2;
  const crv = (t1 != null && mid > stop && t1 > mid) ? (t1 - mid) / (mid - stop) : null;
  const resistance = t1;

  return { price, dayChg, s50, s200, rsi, r63, r126, rel, hi52, lo52,
           timing, comps, quality, qcomps, ampel, trendUp,
           zones: { stop, entryLow, entryHigh, t1, t2, support: isFinite(support) ? support : null,
                    resistance: isFinite(resistance) ? resistance : null, crv } };
}

/* ---------- Newsfeed --------------------------------------------------------
   Daten stammen aus data/news.json, das eine GitHub Action stuendlich
   serverseitig aus RSS-Feeds erzeugt. Dadurch keine CORS-Proxys noetig und
   unabhaengig von der Kursdatenquelle. Angezeigt werden ausschliesslich
   Ueberschrift, Quelle, Zeitpunkt und Link - keine Artikeltexte.
--------------------------------------------------------------------------- */
/* ---------- Aktualisieren, Frische-Anzeige, Auto-Takt --------------------- */
/* Minuten; 0 = aus. Der Minutentakt nur in der Mac-App: Sie fragt Yahoo direkt,
   der freie Zwischenweg im Browser haelt so viele Abrufe nicht aus. */
const AUTO_STEPS = window.akNativ ? [0, 1, 5, 15, 30] : [0, 5, 15, 30];
const Refresh = { busy: false, autoMin: 0, timer: null, lastRun: Date.now(), depot: 0, daten: Date.now() };

function freshText() {
  const box = $("#freshness");
  if (!box) return;
  if (!Favs.list().length) { box.textContent = ""; return; }
  if (favStand && !favStand.aus) { box.innerHTML = `Kursdaten laden <b>${standZahl(favStand)}</b>`; box.classList.remove("stale"); return; }
  if (Fresh.oldest == null) { box.innerHTML = "Kursdaten <b>nicht erreichbar</b>"; box.classList.remove("stale"); return; }
  const min = Math.floor((Date.now() - Fresh.oldest) / 60000);
  const txt = min < 1 ? "gerade eben" : min < 60 ? "vor " + min + " Min" : "vor " + Math.floor(min / 60) + " Std";
  box.innerHTML = "Kursdaten <b>" + txt + "</b>";
  box.classList.toggle("stale", min >= 15);
}

/* Erneuerung: Zwischenspeicher leeren und alles neu holen */
async function doRefresh(full) {
  if (Refresh.busy) return;
  Refresh.busy = true;
  const btn = $("#refreshbtn");
  if (btn) { btn.classList.add("busy"); btn.disabled = true; }
  try {
    if (full) Cache.clear();                       // alles, inkl. Kennzahlen
    else { Cache.clear("chart2."); Cache.clear("fx."); }
    analysisCache.clear();
    benchProm.clear();
    rdFertig.clear();
    if (full) FX.rates = {};
    freshText();
    renderFavs(!full, true);
    /* Die Kursbewegungen mitnehmen: Sie koennen seit dem Seitenaufbau neu
       gebaut worden sein. Nur neu zu zeichnen brachte nichts - die Daten
       lagen ja schon im Speicher. */
    Mover.daten = null;
    try { await Mover.load(); } catch (e) {}
    renderMover();
    /* Das Depot rechnet lange Reihen und zeichnet mehrere Diagramme neu -
       hoechstens alle fuenf Minuten. */
    if (typeof renderDepot === "function" && (full || Date.now() - Refresh.depot > 290000)) {
      Refresh.depot = Date.now(); renderDepot();
    }
    /* Was nur einmal am Tag entsteht, reicht alle halbe Stunde. */
    if (full || Date.now() - Refresh.daten > 1800000) {
      Refresh.daten = Date.now();
      Chancen.prom = null; await Chancen.load(); renderChancen();
      Fundamentals.prom = null; Fundamentals.load();
      ladeNischen();
    }
    await loadNews();
    Refresh.lastRun = Date.now();
  } finally {
    Refresh.busy = false;
    if (btn) { btn.classList.remove("busy"); btn.disabled = false; }
    setTimeout(freshText, 1200);
  }
}

function autoLabel() {
  const b = $("#autoref");
  if (!b) return;
  b.textContent = Refresh.autoMin ? "Auto: " + Refresh.autoMin + " Min" : "Auto: aus";
  b.classList.toggle("on", Refresh.autoMin > 0);
  b.title = Refresh.autoMin
    ? "Aktualisiert automatisch alle " + Refresh.autoMin + " Minuten, solange dieser Tab sichtbar ist"
    : "Automatische Aktualisierung ist ausgeschaltet";
}

function autoArm() {
  clearInterval(Refresh.timer);
  if (!Refresh.autoMin) return;
  Refresh.timer = setInterval(() => {
    /* Im Hintergrund: Browser gar nicht, Mac-App alle fuenf Minuten (Kursmarken). */
    if (document.visibilityState !== "visible" && !(window.akMelden && Date.now() - Refresh.lastRun > 290000)) return;
    doRefresh(false);
  }, Refresh.autoMin * 60000);
}

function initRefresh() {
  try { Refresh.autoMin = parseInt(localStorage.getItem("ak.auto") || (window.akNativ ? "1" : "0"), 10) || 0; } catch (e) {}
  autoLabel(); autoArm();
  const btn = $("#refreshbtn");
  if (btn) btn.onclick = () => doRefresh(true);
  const auto = $("#autoref");
  if (auto) auto.onclick = () => {
    const i = AUTO_STEPS.indexOf(Refresh.autoMin);
    Refresh.autoMin = AUTO_STEPS[(i + 1) % AUTO_STEPS.length];
    try { localStorage.setItem("ak.auto", String(Refresh.autoMin)); } catch (e) {}
    autoLabel(); autoArm();
  };
  /* Bei Rückkehr auf den Tab nachziehen, wenn der Takt überfällig ist */
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || !Refresh.autoMin) return;
    if (Date.now() - Refresh.lastRun >= Refresh.autoMin * 60000) doRefresh(false);
  });
  setInterval(freshText, 30000);
  freshText();
}

const News = {
  data: null, cat: "alle", favOnly: false, shown: 12, loaded: false,
  CATS: [["alle","Alle"],["zentralbank","Zentralbanken"],["konjunktur","Konjunktur"],
         ["maerkte","Märkte"],["unternehmen","Unternehmen"],["rohstoffe","Rohstoffe"]],
};

/* Suchbegriffe aus den Favoriten ableiten (zu kurze/generische werden verworfen) */
const NEWS_STOP = new Set(["the","inc","corp","corporation","company","group","holding","holdings",
  "plc","ag","se","sa","nv","co","ltd","limited","international","technologies","technology"]);
function newsFavTerms() {
  const terms = [];
  for (const f of Favs.list()) {
    const base = (f.s || "").split(".")[0].replace(/[^A-Za-z0-9]/g, "");
    if (base.length >= 3 && /[A-Za-z]/.test(base)) terms.push({ q: base.toLowerCase(), sym: f.s });
    for (const w of String(f.n || "").split(/[\s,\.]+/)) {
      const c = w.replace(/[^A-Za-zÀ-ÿ0-9&]/g, "").toLowerCase();
      if (c.length >= 4 && !NEWS_STOP.has(c)) { terms.push({ q: c, sym: f.s }); break; }
    }
  }
  return terms;
}
function newsHit(title, terms) {
  const low = " " + title.toLowerCase().replace(/[^\wÀ-ÿ&]+/g, " ") + " ";
  for (const t of terms) if (low.includes(" " + t.q + " ")) return t.sym;
  return null;
}

function newsAgo(ts) {
  if (!ts) return "–";
  const m = Math.round((Date.now() / 1000 - ts) / 60);
  if (m < 1) return "jetzt";
  if (m < 60) return m + " Min";
  const hrs = Math.round(m / 60);
  if (hrs < 24) return hrs + " Std";
  return Math.round(hrs / 24) + " Tg";
}

async function loadNews() {
  const list = $("#newslist"), meta = $("#newsmeta");
  try {
    const bust = Math.floor(Date.now() / (5 * 60 * 1000));
    const res = await fetch("data/news.json?v=" + bust, { cache: "no-cache" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const d = await res.json();
    if (!d || !Array.isArray(d.items)) throw new Error("Format");
    News.data = d; News.loaded = true;
    renderNews();
  } catch (e) {
    meta.textContent = "";
    list.innerHTML = `<div class="nb-note"><b>Noch keine Nachrichten vorhanden.</b><br>
      Die Datei <code>data/news.json</code> wird von der GitHub Action „Nachrichten aktualisieren“ erzeugt.
      Starte sie einmalig im Reiter <b>Actions</b> über <b>Run workflow</b> – danach läuft sie stündlich von allein.</div>`;
    $("#newsmore").hidden = true;
  }
}

function renderNews() {
  const d = News.data;
  if (!d) return;
  const terms = newsFavTerms();
  const chips = $("#newschips"), list = $("#newslist"), meta = $("#newsmeta");

  /* Meldungen filtern */
  let items = d.items.map(i => ({ ...i, hit: newsHit(i.t, terms) }));
  const favCount = items.filter(i => i.hit).length;
  if (News.favOnly) items = items.filter(i => i.hit);
  if (News.cat !== "alle") items = items.filter(i => i.c === News.cat);

  /* Filterleiste */
  chips.innerHTML = "";
  for (const [key, label] of News.CATS) {
    const n = key === "alle" ? d.items.length : d.items.filter(i => i.c === key).length;
    if (n === 0 && key !== "alle") continue;
    const b = el("button", "nb-chip" + (News.cat === key && !News.favOnly ? " on" : ""),
                 `${label}<small>${n}</small>`);
    b.onclick = () => { News.cat = key; News.favOnly = false; News.shown = 12; renderNews(); };
    chips.append(b);
  }
  if (terms.length) {
    const b = el("button", "nb-chip fav" + (News.favOnly ? " on" : ""), `Meine Favoriten<small>${favCount}</small>`);
    b.onclick = () => { News.favOnly = !News.favOnly; News.cat = "alle"; News.shown = 12; renderNews(); };
    chips.append(b);
  }

  /* Liste */
  const slice = items.slice(0, News.shown);
  if (!slice.length) {
    list.innerHTML = `<div class="nb-note">${News.favOnly
      ? "Zu deinen Favoriten gibt es in den aktuellen Meldungen gerade nichts. Der Abgleich läuft über Firmenname und Ticker in der Überschrift."
      : "Keine Meldungen in dieser Kategorie."}</div>`;
  } else {
    list.innerHTML = slice.map(i => `<a class="nb-item${i.hit ? " hit" : ""}" href="${esc(i.u)}" target="_blank" rel="noopener noreferrer">
        <span class="nb-t">${esc(i.t)}</span>
        <span class="nb-badge">${esc(i.s)}</span>
        <span class="nb-time">${newsAgo(i.d)}</span></a>`).join("");
  }
  const more = $("#newsmore");
  more.hidden = items.length <= News.shown;
  more.textContent = `Weitere Meldungen (${Math.max(0, items.length - News.shown)})`;

  /* Kopfzeile und Quellenstatus */
  const ok = (d.sources || []).filter(s => s.ok);
  meta.innerHTML = `Stand <b>vor ${newsAgo(d.generated)}</b> · ${d.items.length} Meldungen aus ${ok.length} Quellen`;
  const failed = (d.sources || []).filter(s => !s.ok).map(s => s.n);
  $("#newssrc").innerHTML = ok.length
    ? `Quellen: ${ok.map(s => esc(s.n)).join(" · ")}${failed.length ? `<br>Nicht erreichbar: ${failed.map(esc).join(" · ")}` : ""}`
    : "";
}

function initNews() {
  const body = $("#newsbody"), tgl = $("#newstoggle");
  let open = true;
  try { open = localStorage.getItem("ak.news.open") !== "0"; } catch (e) {}
  const paint = () => { body.style.display = open ? "" : "none"; tgl.textContent = open ? "Einklappen" : "Ausklappen"; };
  paint();
  tgl.onclick = () => { open = !open; try { localStorage.setItem("ak.news.open", open ? "1" : "0"); } catch (e) {} paint(); };
  $("#newsmore").onclick = () => { News.shown += 15; renderNews(); };
  loadNews();
}

/* ---------- Kennzahl-Erklaerungen ------------------------------------------
   Ein kleines i neben schwer verstaendlichen Groessen. Beim Ueberfahren mit der
   Maus erscheint ein Kaestchen, beim Wegbewegen verschwindet es wieder; ein
   Klick haelt es fest, damit es auf Tastatur und Fingerbedienung ebenfalls
   funktioniert - dort gibt es kein "Ueberfahren".

   Die Texte erklaeren, WAS die Zahl misst und WIE man sie liest, nicht was man
   kaufen soll. Wo eine uebliche Spanne hilft, steht sie dabei - immer als
   Anhaltspunkt, nie als Regel. */
const INFO = {
  crv: ["Chance/Risiko-Verhältnis (C/R)",
    "Wie viel Kursgewinn bis Ziel 1 auf einen Euro Risiko bis zum Stop kommt. 3,0 heißt: drei Euro mögliche Bewegung nach oben je Euro, den du bei Erreichen des Stops verlierst.\n\nBeide Seiten werden ab der Mitte der Einstiegszone gemessen – also ab dem Kurs, zu dem man kaufen würde, nicht ab dem heutigen. Der Stop liegt 1,5 Tagesspannen (ATR) unter der Zonenbasis, damit er nicht im normalen Rauschen steht.\n\nViele Anleger sehen 2,0 als Untergrenze. Die Zahl sagt nichts über die Wahrscheinlichkeit – ein hohes Verhältnis mit sehr unwahrscheinlichem Ziel bleibt eine schlechte Idee."],
  chance: ["Chance",
    "Der Weg bis Ziel 1, gemessen ab der Mitte der Einstiegszone – also ab dem Kurs, zu dem man kaufen würde.\n\nBewusst nicht ab dem heutigen Kurs: Nur mit demselben Bezugspunkt wie beim Risiko ergibt das Verhältnis der beiden (C/R) eine nachvollziehbare Zahl."],
  risiko: ["Risiko",
    "Der Weg von der Mitte der Einstiegszone bis zum Stop – was du verlierst, wenn die Unterstützung nicht hält.\n\nDer Stop liegt 1,5 Tagesspannen (ATR) unter der Zonenbasis. Ein fester Prozentsatz wäre hier untauglich: Bei einem ruhigen Titel läge er weit außerhalb, bei einem schwankungsfreudigen mitten im normalen Rauschen."],
  rsi: ["RSI (14)",
    "Relative-Stärke-Index über 14 Tage, Skala 0 bis 100. Er setzt die Aufwärts- gegen die Abwärtsbewegungen der letzten Tage.\n\nÜber 70 gilt herkömmlich als überkauft, unter 30 als überverkauft. Vorsicht: In starken Trends bleibt der RSI wochenlang im Extrem – „überkauft“ heißt nicht „fällt gleich“."],
  gd: ["Gleitende Durchschnitte (GD 50 / GD 200)",
    "Der Mittelwert der Schlusskurse der letzten 50 bzw. 200 Handelstage. Sie glätten das Rauschen und zeigen die Richtung.\n\nKurs über dem GD 200 gilt weithin als Aufwärtstrend, darunter als Abwärtstrend. Der GD 50 reagiert schneller, dreht aber auch öfter falsch."],
  relstaerke: ["Relative Stärke",
    "Die eigene Kursentwicklung im Vergleich zum Welt-Index über denselben Zeitraum. +8 % bedeutet: acht Prozentpunkte besser als der Index.\n\nMisst nicht, ob der Titel gestiegen ist, sondern ob er sich besser gehalten hat als der Markt – in fallenden Märkten kann das auch ein kleineres Minus sein."],
  beta: ["Beta",
    "Wie stark der Kurs auf Marktbewegungen ausschlägt. 1,0 heißt: bewegt sich im Gleichschritt mit dem Markt. 1,5 heißt: schwankt rund 50 % stärker, in beide Richtungen. Unter 1,0 ruhiger als der Markt.\n\nBeta misst Schwankung, nicht Qualität – ein niedriges Beta macht ein schlechtes Unternehmen nicht sicher."],
  sharpe: ["Sharpe Ratio",
    "Rendite je Einheit Schwankung: Wie viel Ertrag hat das eingegangene Auf und Ab gebracht? Abgezogen wird, was sicheres Geld im selben Zeitraum gebracht hätte.\n\nÜber 1,0 gilt als ordentlich, über 2,0 als sehr gut, negativ heißt: die Schwankung hat sich nicht ausgezahlt. Der Haken: Sharpe bestraft Ausschläge nach oben genauso wie nach unten – dafür gibt es Sortino."],
  sortino: ["Sortino Ratio",
    "Wie Sharpe, aber es zählen nur die Ausschläge nach unten. Aufwärtsschwankungen stören einen Anleger schließlich nicht.\n\nDeshalb meist höher als Sharpe. Ein großer Abstand zwischen beiden heißt: Die Schwankung entstand überwiegend nach oben."],
  var: ["Value at Risk 95 % (1 Tag)",
    "Der Verlust, der an 19 von 20 Handelstagen nicht überschritten wird. −2,4 % heißt: An etwa einem Tag im Monat war das Minus größer.\n\nWichtig: Die Kennzahl sagt nichts darüber, WIE viel größer. Genau das beantwortet der CVaR."],
  cvar: ["CVaR 95 % (1 Tag)",
    "Der durchschnittliche Verlust an genau den schlechten Tagen, die der Value at Risk nicht mehr abdeckt – also das Mittel der schlimmsten fünf Prozent.\n\nAussagekräftiger als der VaR, weil er die Ausreißer nicht abschneidet, sondern misst."],
  drawdown: ["Maximaler Drawdown",
    "Der größte Rückgang vom Höchststand bis zum darauffolgenden Tief im betrachteten Zeitraum.\n\nBeantwortet die Frage: Wie schmerzhaft war es im schlimmsten Fall, dabeizubleiben? −55 % heißt, aus 10.000 € wurden zwischenzeitlich 4.500 €."],
  kgv: ["KGV – Kurs-Gewinn-Verhältnis",
    "Der Kurs geteilt durch den Gewinn je Aktie. 20 heißt: Du zahlst das Zwanzigfache eines Jahresgewinns.\n\nNur innerhalb derselben Branche vergleichbar. Wachstumswerte tragen dauerhaft höhere KGV, zyklische Werte zeigen ausgerechnet am Hochpunkt niedrige – dort ist ein tiefes KGV eher Warnung als Schnäppchen."],
  kgve: ["KGV erwartet (Forward-KGV)",
    "Wie das KGV, aber mit dem für das kommende Jahr GESCHÄTZTEN Gewinn.\n\nDeshalb meist niedriger als das aktuelle KGV – es beruht auf Analystenschätzungen, die sich irren können und in Abschwüngen typischerweise zu optimistisch sind."],
  peg: ["PEG-Ratio",
    "Das KGV geteilt durch das erwartete Gewinnwachstum in Prozent. Setzt den Preis ins Verhältnis zum Wachstum.\n\nUnter 1,0 gilt herkömmlich als günstig bewertet. Steht und fällt mit der Wachstumsschätzung – bei schwankendem Gewinn ist die Zahl kaum brauchbar."],
  kbv: ["KBV – Kurs-Buchwert-Verhältnis",
    "Der Kurs geteilt durch das bilanzielle Eigenkapital je Aktie. Unter 1,0 heißt: Die Börse bewertet das Unternehmen unter seinem Buchwert.\n\nAussagekräftig bei Banken und Industrie. Bei Software oder Marken kaum – deren Wert steht gar nicht in der Bilanz."],
  kuv: ["KUV – Kurs-Umsatz-Verhältnis",
    "Der Kurs geteilt durch den Umsatz je Aktie. Nützlich, wenn ein Unternehmen noch keinen Gewinn schreibt.\n\nBlendet aus, ob vom Umsatz etwas übrig bleibt – ein niedriges KUV bei dauerhaften Verlusten ist kein Argument."],
  evebitda: ["EV/EBITDA",
    "Unternehmenswert (Börsenwert plus Nettoschulden) geteilt durch den operativen Gewinn vor Abschreibungen.\n\nFairer als das KGV, weil Schulden mitzählen und Steuer- sowie Abschreibungsunterschiede herausfallen. Deshalb bei Übernahmen die übliche Größe."],
  roe: ["Eigenkapitalrendite (ROE)",
    "Gewinn im Verhältnis zum eingesetzten Eigenkapital, möglichst im Mittel des Jahres. 20 % heißt: Je 100 € Eigenkapital entstehen 20 € Gewinn im Jahr.\n\nHoch ist gut – aber Vorsicht: Viele Schulden treiben die Kennzahl nach oben, ohne dass das Geschäft besser wird. Immer zusammen mit der Verschuldung lesen."],
  opmarge: ["Operative Marge",
    "Wie viel vom Umsatz nach den laufenden Kosten übrig bleibt, vor Zinsen und Steuern. 25 % heißt: 25 Cent je Euro Umsatz.\n\nEin guter Hinweis auf Preissetzungsmacht. Nur innerhalb einer Branche vergleichbar – Handel arbeitet naturgemäß mit dünnen Margen."],
  de: ["Verschuldung (Debt/Equity)",
    "Schulden im Verhältnis zum Eigenkapital. 50 heißt: 50 € Schulden je 100 € Eigenkapital.\n\nUnter 100 gilt breit als solide, über 200 als hoch. Versorger und Immobilien tragen üblicherweise mehr, Softwarehäuser fast nichts."],
  fcfrendite: ["FCF-Rendite",
    "Freier Cashflow im Verhältnis zum Börsenwert – die Verzinsung, die das Unternehmen aus eigener Kraft erwirtschaftet.\n\nSchwerer zu beschönigen als der Gewinn, weil tatsächlich geflossenes Geld gemessen wird. 5 % und mehr gelten als ordentlich."],
  altman: ["Altman Z-Score",
    "Ein Frühwarnwert für Zahlungsschwierigkeiten, aus fünf Bilanzkennzahlen.\n\nÜber 2,99 gilt als sicher, unter 1,81 als gefährdet, dazwischen als Graubereich. Entwickelt für Industriebetriebe – bei Banken und Softwarehäusern kaum aussagekräftig."],
  piotroski: ["Piotroski F-Score",
    "Neun Ja/Nein-Prüfungen zu Ertragskraft, Verschuldung und Effizienz, je ein Punkt.\n\n8 bis 9 heißt: Die Bilanz hat sich auf breiter Front verbessert. Unter 3 ist ein Warnsignal. Misst die Veränderung zum Vorjahr, nicht die absolute Qualität.\n\nPiotroski (2000) fand den Effekt unter günstig bewerteten US-Aktien. Nachgerechnet brachten starke gegen schwache Bilanzen dort 1,05 % pro Monat von 1976 bis 1996, seit 2001 noch 0,56 % und seit 2010 0,07 %. Als Bilanzprüfung bleibt der Wert brauchbar, als Renditesignal nicht."],
  timing: ["Timing-Score",
    "Fasst Trend, RSI, relative Stärke und Volumen zu einem Wert von 0 bis 100 zusammen – die Frage lautet: Läuft es gerade?\n\nSagt nichts über die Qualität des Unternehmens. Ein hoher Timing-Score bei schwacher Bilanz ist ein Momentum-Trade, keine Beteiligung."],
  qualitaet: ["Qualitäts-Score",
    "Fasst Margen, Eigenkapitalrendite, Wachstum, Verschuldung, Cashflow und Bewertung zu einem Wert von 0 bis 100 zusammen – die Frage lautet: gutes Unternehmen zu vernünftigem Preis?\n\nBraucht mindestens drei der sechs Bausteine, sonst bleibt er leer."],
  selten: ["Selten gehandelt",
    "Der Hinweis erscheint, wenn der Schlusskurs an mindestens jedem zehnten Handelstag des letzten Jahres unverändert blieb. Bei den meisten Aktien ist das höchstens an jedem zwanzigsten Tag so.\n\nLesmond, Ogden & Trzcinka (1999) nutzen genau solche Tage, um zu schätzen, was ein Kauf und Verkauf kostet: Lohnt sich der Handel wegen der Kosten nicht, bleibt der Kurs stehen.\n\nDie Schwankung stimmt trotzdem ungefähr – aus Monatskursen gerechnet kommt fast dasselbe heraus."],
  zonenbasis: ["Zonenbasis",
    "Die nächste Unterstützung UNTERHALB des Kurses – je nachdem welche am höchsten liegt: ein vorheriges Kurstief, der GD 50 oder der GD 200.\n\nSie wandert mit dem Kurs mit. Ein Titel kann deshalb nie unter seiner eigenen Einstiegszone stehen; aussagekräftig ist der Abstand dorthin."],
  einstiegszone: ["Einstiegszone",
    "Der Bereich zwischen der Zonenbasis und rund 3,5 % darüber – dort, wo ein Rücklauf auf Unterstützung trifft.\n\nKeine Kaufempfehlung, sondern eine Beobachtungsspanne. Ob die Unterstützung hält, weiß man erst danach."],
  stop: ["Stop-Idee",
    "Ein Kurs 1,5 Tagesspannen (ATR) unter der Zonenbasis, an dem die Annahme als widerlegt gälte.\n\nBewusst in Tagesspannen statt in Prozent: Ein fester Prozentsatz entspricht je nach Titel dem Vierfachen an tatsächlichem Risiko. Wer enger setzt als eine Tagesspanne, wird mit hoher Wahrscheinlichkeit vom normalen Rauschen ausgestoppt.\n\nEin Vorschlag zur Orientierung, kein gesetzter Auftrag."],
  ziel: ["Ziel 1 und Ziel 2",
    "Ziel 1 ist der nächste Widerstand über dem Kurs, der weiter als eine Tagesspanne (ATR) entfernt liegt – dort stockte die Bewegung zuletzt. Näher liegende Hochpunkte werden übersprungen: Sie sind Tagesrauschen, kein Niveau.\n\nZiel 2 ist der nächste Widerstand darüber, sonst das 52-Wochen-Hoch. Gibt es keinen, bleibt Ziel 2 leer – es wird keines errechnet.\n\nMarken aus dem Kursverlauf, keine Prognose."],
  atr: ["ATR (14)",
    "Durchschnittliche Tagesspanne der letzten 14 Tage – wie weit sich der Kurs an einem gewöhnlichen Tag bewegt.\n\nNützlich für den Abstand des Stops: Wer enger setzt als eine ATR, wird mit hoher Wahrscheinlichkeit vom normalen Rauschen erwischt."],
  macd: ["MACD",
    "Der Abstand zweier gleitender Durchschnitte plus eine Signallinie. Kreuzt der MACD die Signallinie nach oben, gilt das als Hinweis auf drehendes Momentum.\n\nWie alle gleitenden Verfahren reagiert er verzögert und liefert in Seitwärtsphasen viele Fehlsignale."],
  bollinger: ["Bollinger %B",
    "Wo der Kurs innerhalb des Bollinger-Bandes steht: 0 heißt am unteren Band, 1 am oberen, 0,5 in der Mitte.\n\nDas Band liegt zwei Standardabweichungen um den 20-Tage-Schnitt. Über 1 oder unter 0 heißt: außerhalb des Bandes – in Trends durchaus normal, kein Signal für sich."],
  korrelation: ["Korrelation zum Welt-Index",
    "Wie im Gleichschritt sich der Titel mit dem Weltmarkt bewegt. 1,0 heißt völlig gleichläufig, 0 kein Zusammenhang, negativ gegenläufig.\n\nEntscheidend für Streuung: Zehn Titel mit Korrelation 0,9 sind kaum breiter aufgestellt als einer."],
  pos52: ["52-Wochen-Position",
    "Wo der Kurs zwischen dem Tief und dem Hoch der letzten 52 Wochen steht. 0 % heißt am Jahrestief, 100 % am Jahreshoch.\n\nEinordnung, kein Signal – nahe am Hoch heißt sowohl „starker Trend“ als auch „wenig Luft nach oben“, je nach Lesart."],
  analystenziel: ["Analysten-Kursziel Ø",
    "Der Mittelwert der Kursziele der beobachtenden Analysten, meist auf zwölf Monate.\n\nMit Abstand zu lesen: Kursziele werden oft dem Kurs nachgezogen statt ihm voraus, und Verkaufsempfehlungen sind selten."],
  dividendenrendite: ["Dividendenrendite",
    "Die Dividende der letzten zwölf Monate im Verhältnis zum aktuellen Kurs.\n\nEine hohe Rendite entsteht auch dadurch, dass der Kurs gefallen ist – prüfe, ob die Ausschüttung aus dem freien Cashflow gedeckt ist."],
  trefferchance: ["Trefferchance",
    "In wie vielen von 100 ähnlichen Fällen erreichte der Kurs Ziel 1, bevor er den Stop berührte? Gezählt ab dem Kauf in der Einstiegszone, höchstens 60 Handelstage lang.\n\nSie hängt nur davon ab, wie weit Ziel und Stop entfernt sind. Ein nahes Ziel wird oft erreicht, bringt aber wenig. Ein fernes wird selten erreicht, bringt dafür mehr. Eine hohe Zahl ist deshalb kein besseres Geschäft: Unter dem Strich lagen beide bisher etwa gleichauf.\n\nGelernt an den Jahren 2011 bis 2018, geprüft an 2019 bis 2026 und an Firmen, die nicht auf der Liste stehen. Dort lag sie im Mittel weniger als einen Prozentpunkt daneben. Für die einzelne Aktie bleibt es eine Quote, keine Vorhersage."],
  kosten: ["Nach Kosten",
    "Was in Euro übrig bleibt, wenn Ziel 1 erreicht wird, und was weg ist, wenn der Stop greift. Abgezogen sind zwei Gebühren, die Kursspanne und die Steuer auf den Gewinn.\n\nGerechnet ab dem oberen Rand der Einstiegszone, denn dort wird zuerst gekauft. Die Prozentwerte darüber gelten ab der Zonenmitte und sehen deshalb etwas besser aus.\n\nBetrag, Gebühr, Spanne und Steuersatz stellst du über der Liste ein. Dass Verluste spätere Steuern mindern können, ist nicht berücksichtigt."],
  chancenpunkte: ["Lage-Punkte",
    "Ein Wert von 0 bis 100 aus zwei Teilen: Nähe des Kurses zur Zonenbasis (60 %) und Chance/Risiko-Verhältnis (40 %).\n\nDie Punkte beschreiben nur die Lage im Chart. Sie sind keine Erfolgsaussicht: Pläne ab 90 Punkten erreichten ihr Ziel seit 2011 nur in etwa jedem vierten Fall, weil es besonders weit weg liegt. Besser als andere Aktien liefen sie nicht nachweisbar. Die Zahlen stehen in der Trefferbilanz unter dem Chancenraum."],
  vergleichsindex: ["Vergleich mit dem Welt-Index",
    "Deine Beträge zu deinen Kaufzeitpunkten, angelegt im Welt-Index statt in deinen Titeln – verglichen werden die beiden Endwerte.\n\nDadurch unabhängig davon, wie lange und wie gestaffelt du gekauft hast. Braucht ein „gehalten seit“ oder einzelne Käufe bei jeder Position.\n\nDie Rendite pro Jahr ist geldgewichtet: Jeder Euro zählt ab dem Tag, an dem er angelegt wurde. Sie erscheint ab einem Jahr Haltedauer."],
};

/* Beschriftung -> Glossareintrag. Damit haengt sich das Symbol von selbst an,
   wo immer eine dieser Kennzahlen ausgegeben wird - statt an dutzenden
   Aufrufstellen einzeln. Der Abgleich laeuft ueber den auf Kleinschreibung
   normierten Text ohne Klammerzusaetze. */
const INFO_LABELS = {
  "chance/risiko": "crv", "c/r": "crv", "chance/risiko-verhältnis": "crv",
  "rsi": "rsi", "rsi 14": "rsi",
  "gd 50 / 200": "gd", "gd 50/200": "gd", "trend gd 50/200": "gd",
  "rel. stärke 3 m vs. welt": "relstaerke", "relative stärke vs. welt-index": "relstaerke",
  "relative stärke": "relstaerke",
  "beta": "beta", "beta 5y": "beta",
  "sharpe ratio": "sharpe", "sharpe 2 j": "sharpe", "sharpe": "sharpe",
  "sortino ratio": "sortino", "sortino": "sortino",
  "value at risk 95% 1 t": "var", "value at risk": "var",
  "cvar 95% 1 t": "cvar", "cvar": "cvar",
  "max. drawdown": "drawdown", "maximaler drawdown": "drawdown",
  "kgv aktuell": "kgv", "kgv": "kgv",
  "kgv erwartet": "kgve",
  "peg": "peg", "kbv": "kbv", "kuv": "kuv",
  "ev/ebitda": "evebitda",
  "eigenkapitalrendite": "roe", "operative marge": "opmarge",
  "verschuldung d/e": "de", "verschuldung": "de",
  "fcf-rendite": "fcfrendite",
  "altman z-score": "altman", "piotroski f-score": "piotroski",
  "timing-score": "timing", "timing": "timing",
  "qualitäts-score": "qualitaet", "qualität": "qualitaet",
  "atr 14": "atr", "macd": "macd", "bollinger %b": "bollinger",
  "korrelation z. welt-index": "korrelation",
  "52-w-position": "pos52", "52-wochen-position": "pos52",
  "analysten-kursziel ø": "analystenziel",
  "dividendenrendite": "dividendenrendite",
  "einstiegszone": "einstiegszone", "stop-idee": "stop", "zonenbasis": "zonenbasis",
  "nettomarge": "nettomarge", "bruttomarge": "bruttomarge",
  "umsatzwachstum": "umsatzwachstum", "free cash flow": "fcf",
  "marktkapitalisierung": "marktkap",
  "dcf fairer wert näherung": "dcfwert",
  "institutioneller besitz": "instbesitz", "insider-besitz": "insiderbesitz",
  "volatilität annual.": "volatilitaet", "volatilität": "volatilitaet",
  "empfehlung": "empfehlung", "analystenkonsens": "empfehlung",
};

/* Passenden Eintrag zu einer Beschriftung finden; "" wenn es keinen gibt. */
function infoFuer(label) {
  const k = String(label)
    .replace(/<[^>]*>/g, "")
    .replace(/[()]/g, "")
    .replace(/\s+/g, " ")
    .trim().toLowerCase();
  return INFO_LABELS[k] ? infoIcon(INFO_LABELS[k]) : "";
}

/* Das kleine i. Bewusst ein <button>, damit es mit der Tastatur erreichbar ist. */
function infoIcon(key) {
  return INFO[key] ? `<button type="button" class="ii" data-info="${key}" aria-label="Erklärung">i</button>` : "";
}

/* Ein einziges Kaestchen fuer die ganze Seite, statt eines je Kennzahl.

   Zur Groesse: Sie ist in der Formatvorlage fest gesetzt und haengt bewusst
   NICHT vom Sichtfenster ab. Der erste Anlauf bemass sie mit
   calc(100vw - 24px); meldet der Browser waehrend eines Umbruchs
   voruebergehend 0 als Fensterbreite, ergibt das einen negativen Wert, und der
   Kasten faellt zu einem senkrechten Streifen zusammen. Eine Untergrenze per
   clamp haette das nur abgefangen - eine feste Breite laesst es gar nicht erst
   entstehen. Ins Bild geholt wird ueber die POSITION, nicht ueber die Groesse.

   Zur Verankerung: position:fixed statt absolute. Damit entfaellt das Rechnen
   mit der Scrollposition, und der Kasten kann beim Scrollen einfach mitwandern,
   statt zu schliessen. */
const INFO_ABSTAND = 10;        // Abstand zwischen Symbol und Kasten
const INFO_RAND = 8;            // Mindestabstand zum Fensterrand
const INFO_AUF_MS = 120;        // Verzoegerung vor dem Einblenden
const INFO_ZU_MS = 140;         // Nachlauf, damit man in den Kasten fahren kann

const InfoBox = {
  el: null, pfeil: null, fest: false, aktiv: null,
  aufTimer: null, zuTimer: null, folge: null,

  hole() {
    if (!this.el) {
      this.el = document.createElement("div");
      this.el.className = "iibox";
      this.el.id = "iibox";
      this.el.setAttribute("role", "tooltip");
      this.el.hidden = true;
      this.pfeil = document.createElement("i");
      this.pfeil.className = "iibox-pfeil";
      document.body.appendChild(this.el);
      /* In den Kasten fahren haelt ihn offen - sonst waeren laengere
         Erklaerungen weder in Ruhe lesbar noch markierbar. */
      this.el.addEventListener("mouseenter", () => clearTimeout(this.zuTimer));
      this.el.addEventListener("mouseleave", () => this.spaeterVerstecken());
    }
    return this.el;
  },

  /* Verzoegert oeffnen: Beim Ueberstreichen einer Reihe von Symbolen soll nicht
     jedes kurz aufblitzen. */
  spaeterZeigen(knopf) {
    clearTimeout(this.zuTimer);
    if (this.aktiv === knopf && !this.el.hidden) return;
    clearTimeout(this.aufTimer);
    this.aufTimer = setTimeout(() => this.zeige(knopf, false), INFO_AUF_MS);
  },
  spaeterVerstecken() {
    if (this.fest) return;
    clearTimeout(this.aufTimer);
    clearTimeout(this.zuTimer);
    this.zuTimer = setTimeout(() => this.verstecke(), INFO_ZU_MS);
  },

  zeige(knopf, fest) {
    const eintrag = INFO[knopf.dataset.info];
    if (!eintrag) return;
    clearTimeout(this.aufTimer); clearTimeout(this.zuTimer);

    const b = this.hole();
    b.innerHTML = `<b>${esc(eintrag[0])}</b>`
      + eintrag[1].split("\n\n").map(a => `<p>${esc(a)}</p>`).join("");
    b.appendChild(this.pfeil);
    b.hidden = false;
    this.fest = !!fest;
    if (this.aktiv && this.aktiv !== knopf) {
      this.aktiv.classList.remove("on");
      this.aktiv.removeAttribute("aria-describedby");
    }
    this.aktiv = knopf;
    knopf.classList.add("on");
    knopf.setAttribute("aria-describedby", "iibox");

    this.platziere();
    this.folgeStarten();
  },

  /* Ausrichten. Bevorzugt oberhalb des Symbols, sonst darunter; waagerecht
     mittig, aber in den Fensterrand hineingezogen. Der Pfeil bleibt dabei am
     Symbol stehen, auch wenn der Kasten verschoben wurde - sonst zeigte er bei
     Kennzahlen am Rand ins Leere. */
  platziere() {
    const b = this.el, k = this.aktiv;
    if (!b || !k) return;
    const fb = window.innerWidth, fh = window.innerHeight;
    /* Bei entarteter Fenstergroesse gar nicht erst rechnen - das Ergebnis waere
       Unsinn. Kommt beim Umbruch und in eingebetteten Ansichten vor. */
    if (fb < 60 || fh < 60) { b.hidden = true; return; }

    const a = k.getBoundingClientRect();
    const m = b.getBoundingClientRect();

    let x = a.left + a.width / 2 - m.width / 2;
    x = Math.max(INFO_RAND, Math.min(x, fb - m.width - INFO_RAND));

    let oben = true;
    let y = a.top - m.height - INFO_ABSTAND;
    if (y < INFO_RAND) { y = a.bottom + INFO_ABSTAND; oben = false; }
    /* Reicht es auch darunter nicht, ins Bild ziehen. */
    y = Math.max(INFO_RAND, Math.min(y, fh - m.height - INFO_RAND));

    b.style.left = Math.round(x) + "px";
    b.style.top = Math.round(y) + "px";
    b.classList.toggle("unten", !oben);

    const pfeilX = a.left + a.width / 2 - x;
    this.pfeil.style.left = Math.round(Math.max(12, Math.min(pfeilX, m.width - 12))) + "px";
  },

  /* Beim Scrollen mitwandern statt schliessen. Verlaesst das Symbol das Bild,
     wird geschlossen - ein Kasten ohne sichtbaren Bezug hilft niemandem.

     Ueber Ereignisse statt einer Dauerschleife: Eine Schleife mit
     requestAnimationFrame liefe sechzig Mal je Sekunde, obwohl sich nur beim
     Scrollen etwas aendert - und sie pausiert, sobald der Tab in den
     Hintergrund geht. scroll mit capture faengt auch Scrollen in inneren
     Behaeltern, nicht nur am Fenster. */
  folgeStarten() {
    if (this.folge) return;
    this.folge = () => {
      if (!this.aktiv || !this.el || this.el.hidden) return;
      const a = this.aktiv.getBoundingClientRect();
      if (a.bottom < 0 || a.top > window.innerHeight) { this.verstecke(true); return; }
      this.platziere();
    };
    window.addEventListener("scroll", this.folge, { passive: true, capture: true });
    window.addEventListener("resize", this.folge);
  },
  folgeBeenden() {
    if (!this.folge) return;
    window.removeEventListener("scroll", this.folge, { capture: true });
    window.removeEventListener("resize", this.folge);
    this.folge = null;
  },

  verstecke(erzwingen) {
    if (this.fest && !erzwingen) return;
    clearTimeout(this.aufTimer); clearTimeout(this.zuTimer);
    this.folgeBeenden();
    if (this.el) this.el.hidden = true;
    if (this.aktiv) {
      this.aktiv.classList.remove("on");
      this.aktiv.removeAttribute("aria-describedby");
    }
    this.aktiv = null; this.fest = false;
  },
};

/* Ein Satz Zuhoerer fuer die ganze Seite - die Symbole entstehen laufend neu,
   einzelne Bindungen muessten dabei jedes Mal erneuert werden. */
function initInfo() {
  document.addEventListener("mouseover", e => {
    const k = e.target.closest(".ii");
    if (k && !InfoBox.fest) InfoBox.spaeterZeigen(k);
  });
  document.addEventListener("mouseout", e => {
    const k = e.target.closest(".ii");
    /* Nur schliessen, wenn der Zeiger das Symbol wirklich verlaesst und nicht
       in den Kasten hinueberwechselt. */
    if (k && !InfoBox.fest && !(e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest(".iibox")))
      InfoBox.spaeterVerstecken();
  });
  /* Tastaturbedienung: Beim Anspringen zeigen, beim Verlassen schliessen. */
  document.addEventListener("focusin", e => {
    const k = e.target.closest(".ii");
    if (k) InfoBox.zeige(k, true);
  });
  document.addEventListener("focusout", e => {
    const k = e.target.closest(".ii");
    if (k && InfoBox.aktiv === k) InfoBox.verstecke(true);
  });
  /* Klick haelt fest - fuer Finger und Tastatur, wo es kein Ueberfahren gibt. */
  document.addEventListener("click", e => {
    const k = e.target.closest(".ii");
    if (k) {
      e.preventDefault(); e.stopPropagation();
      if (InfoBox.fest && InfoBox.aktiv === k) InfoBox.verstecke(true);
      else InfoBox.zeige(k, true);
      return;
    }
    if (!e.target.closest(".iibox")) InfoBox.verstecke(true);
  });
  document.addEventListener("keydown", e => { if (e.key === "Escape") InfoBox.verstecke(true); });
  /* Kein Schliessen mehr beim Scrollen: folgeStarten() haengt sich waehrend der
     Anzeige an scroll und resize und schliesst erst, wenn das Symbol das Bild
     verlaesst. */
}

/* ---------- Chancenraum -----------------------------------------------------
   Zeigt Titel, deren Kurs nahe an der Zonenbasis steht und die noch Luft bis
   Ziel 1 haben. Die Liste wird taeglich serverseitig gerechnet
   (scripts/build_chancen.py) und liegt als data/chancen.json bereit - im
   Browser ist damit kein einziger Kursabruf noetig, der Raum steht sofort.

   Zur Zonenlogik: Die Zonenbasis ist die naechste Unterstuetzung UNTERHALB des
   Kurses. Sie wandert mit dem Kurs mit, ein Titel kann also nie unter seiner
   eigenen Einstiegszone stehen. Gemessen wird deshalb der ABSTAND zur Basis:
   je kleiner, desto naeher ist der Kurs zurueckgekommen.

   Drei Lagen, vom Server vergeben:
     in_zone  - bis 3,5 Prozent ueber der Basis (die Zonenbreite selbst)
     nahe     - bis 8 Prozent darueber
     umfeld   - bis 20 Prozent darueber; weiter entfernt kommt nichts hinein   */
const Chancen = {
  daten: null, prom: null, lage: "alle", sortier: "treffer", alle: false,
  load() {
    if (!this.prom) {
      this.prom = fetch("data/chancen.json?v=" + Date.now())
        .then(r => r.ok ? r.json() : null)
        .then(j => { this.daten = j; return j; })
        .catch(() => { this.daten = null; return null; });
    }
    return this.prom;
  },
};

const CH_LAGEN = { in_zone: "In der Zone", nahe: "Nahe", umfeld: "Umfeld" };

/* Stammdaten. Bevorzugt aus der Datei selbst - der Server legt Name, Land und
   Sektor bei, damit die Anzeige nicht auf die 1,8 MB grosse Tickerdatenbank
   warten muss. Nur wenn dort nichts steht, wird sie befragt. */
function chStamm(sym) {
  const t = (Chancen.daten && Chancen.daten.titel || []).find(x => x.sym === sym);
  if (t && t.name && t.name !== sym) {
    return { s: sym, n: t.name, c: t.land || "", e: "", sec: t.sektor || "" };
  }
  const r = (typeof DB !== "undefined" && DB.rows && DB.rows.length)
    ? DB.rows.find(x => x[0] === sym) : null;
  return r ? { s: sym, n: r[1], c: r[2] || "", e: r[3] || "", sec: r[4] || "" }
           : { s: sym, n: (t && t.name) || sym, c: "", e: "", sec: "" };
}
const chNameFuer = sym => chStamm(sym).n;

const chTreffer = t => trefferChance({ ein: t.einstieg_hoch, stop: t.stop, ziel: t.ziel1, atr: t.atr });

/** Vom Stop (links) bis Ziel 1 (rechts), massstaeblich: Wo steht der Kurs, wo die Zone? */
function chLeiter(t) {
  const lo = t.stop, sp = Math.max(t.ziel1, t.kurs) - lo, x = v => clamp((v - lo) / sp * 100, 0, 100).toFixed(1);
  return `<div class="ch-leiter"><div class="ch-werte"><span>Risiko${infoIcon("risiko")} <b class="neg">−${fmtNum(t.risiko_prozent, "", 1)} %</b></span>
      <span>Chance${infoIcon("chance")} <b class="pos">+${fmtNum(t.chance_prozent, "", 1)} %</b></span></div>
    <div class="ch-bahn" title="Links der Stop, rechts Ziel 1. Türkis: Einstiegszone, Strich: Kurs."><u style="left:${x(t.einstieg_tief)}%;width:${Math.max(2, x(t.einstieg_hoch) - x(t.einstieg_tief)).toFixed(1)}%"></u><i style="left:${x(t.kurs)}%"></i></div>${koZeile({ ein: t.einstieg_hoch, stop: t.stop, ziel: t.ziel1 })}</div>`;
}

function renderChancen() {
  const body = $("#chancenbody"), meta = $("#chancenmeta");
  if (!body) return;
  const d = Chancen.daten;

  if (!d || !Array.isArray(d.titel)) {
    meta.textContent = "nicht verfügbar";
    body.innerHTML = `<div class="ch-leer">Die Liste <code>data/chancen.json</code> fehlt oder ist
      unlesbar. Sie entsteht täglich über die Aktion „Chancenraum aktualisieren“.</div>`;
    return;
  }
  if (!d.titel.length) {
    meta.textContent = "0 Treffer";
    body.innerHTML = `<div class="ch-leer">Zurzeit steht kein Titel des Korbs nahe genug an seiner
      Zonenbasis. Das ist ein Ergebnis, kein Fehler – in steigenden Märkten bleibt der Raum oft leer.</div>`;
    return;
  }

  const alter = d.generated ? Math.round((Date.now() / 1000 - d.generated) / 3600) : null;
  meta.textContent = `${d.titel.length} von ${d.geprueft} Titeln`
    + (alter != null ? ` · Stand vor ${alter < 24 ? alter + " Std" : Math.round(alter / 24) + " Tg"}` : "");

  const gefiltert = d.titel.filter(t => Chancen.lage === "alle" || t.lage === Chancen.lage);
  gefiltert.sort((a, b) => Chancen.sortier === "naehe"
    ? a.naehe_prozent - b.naehe_prozent
    : Chancen.sortier === "crv" ? (b.crv ?? 0) - (a.crv ?? 0)
    : Chancen.sortier === "punkte" ? b.punkte - a.punkte
    : (chTreffer(b) ?? -1) - (chTreffer(a) ?? -1));

  const zaehl = k => d.titel.filter(t => t.lage === k).length;
  const chips = ["alle", "in_zone", "nahe", "umfeld"].map(k => {
    const n = k === "alle" ? d.titel.length : zaehl(k);
    const txt = k === "alle" ? "Alle" : CH_LAGEN[k];
    return `<button class="nb-chip${Chancen.lage === k ? " on" : ""}" data-lage="${k}">${txt}<i>${n}</i></button>`;
  }).join("");

  const sortChips = [["treffer", "Trefferchance"], ["naehe", "Nähe zur Basis"], ["crv", "Chance/Risiko"], ["punkte", "Lage-Punkte"]]
    .map(([k, l]) => `<button class="ch-sort${Chancen.sortier === k ? " on" : ""}" data-sort="${k}">${l}</button>`).join("");

  const KURZ = 12, zeilen = gefiltert.slice(0, Chancen.alle ? undefined : KURZ).map(t => {
    const gemerkt = Favs.has(t.sym);
    const w = t.waehrung || "";
    return `<div class="ch-row" data-sym="${esc(t.sym)}">
      <div class="ch-pkt"><b>${chTreffer(t) == null ? "–" : Math.round(chTreffer(t) * 100) + " %"}</b>${infoIcon("trefferchance")}<small>${t.punkte} Punkte${infoIcon("chancenpunkte")}</small></div>
      <div class="ch-titel">
        <button data-oeffnen="${esc(t.sym)}" title="Analyse öffnen">${esc(chNameFuer(t.sym))}</button>
        <i>${esc(t.sym)} · <span class="ch-lage ch-${t.lage}">${CH_LAGEN[t.lage] || t.lage}</span>${
          t.trend_auf ? "" : ' · <span class="ch-warn">unter GD 200</span>'}${t.selten ? ' · <span class="ch-warn">selten gehandelt</span>' : ""}</i>
      </div>
      ${chLeiter(t)}
      <div class="ch-zahl"><span>Kurs</span><b>${moneyNum(t.kurs, w, t.kurs < 10 ? 2 : 1)}</b></div>
      <div class="ch-zahl"><span>zur Basis${infoIcon("zonenbasis")}</span><b>+${fmtNum(t.naehe_prozent, "", 1)} %</b></div>
      <div class="ch-zahl"><span>C/R${infoIcon("crv")}</span><b>${t.crv != null ? fmtNum(t.crv, "", 1) : "–"}</b></div>
      <div class="ch-akt">
        <button class="ch-btn ch-merk${gemerkt ? " on" : ""}" data-merk="${esc(t.sym)}"
          title="${gemerkt ? "Aus der Merkliste entfernen" : "Zur Merkliste hinzufügen"}">${gemerkt ? "Gemerkt" : "+ Merken"}</button>
      </div>
    </div>`;
  }).join("");

  body.innerHTML = `
    <div class="nb-chips">${chips}</div>
    <div class="ch-sortzeile"><span>Sortieren:</span>${sortChips}</div>
    ${typeof biTrefferSatz === "function" ? biTrefferSatz() : ""}
    ${koHtml(typeof biStudie !== "undefined" && biStudie ? biStudie.ertrag : null)}
    <div class="ch-list">${zeilen || '<div class="ch-leer">Kein Titel in dieser Lage.</div>'}</div>
    ${gefiltert.length > KURZ && !Chancen.alle ? `<button class="nb-more" data-mehr>Alle ${gefiltert.length} Titel zeigen</button>` : ""}
    <p class="ch-fuss"><b>Chance und Risiko werden beide ab der Mitte der Einstiegszone gemessen</b> – also ab dem Kurs, zu dem man kaufen würde, nicht ab dem heutigen. Nur so ist ihr
      Verhältnis (C/R) nachvollziehbar. Aufgenommen wird nur, wessen Chance mindestens so groß ist
      wie sein Risiko. Der Stop liegt 1,5 Tagesspannen unter der Zonenbasis, und als Ziel zählt nur
      ein Widerstand weiter als eine Tagesspanne entfernt – näher ist Rauschen, kein Niveau.
      Die Skalen sind an 151 Titeln über drei Größenklassen geeicht. Täglich gerechnet, Kurse also
      bis zu einen Tag alt. Kein Kaufsignal: ein Titel steht hier, weil er zurückgekommen ist,
      nicht weil er steigen wird.</p>`;

  koVerdrahte(body, renderChancen);
  const mehr = body.querySelector("[data-mehr]");
  if (mehr) mehr.onclick = () => { Chancen.alle = true; renderChancen(); };
  const zurBilanz = body.querySelector("[data-zurbilanz]");
  if (zurBilanz) zurBilanz.onclick = () => $("#bilanzbox").scrollIntoView({ behavior: "smooth", block: "start" });
  body.querySelectorAll("[data-lage]").forEach(b => {
    b.onclick = () => { Chancen.lage = b.dataset.lage; renderChancen(); };
  });
  body.querySelectorAll("[data-sort]").forEach(b => {
    b.onclick = () => { Chancen.sortier = b.dataset.sort; renderChancen(); };
  });
  body.querySelectorAll("[data-merk]").forEach(b => {
    b.onclick = e => {
      e.stopPropagation();
      const sym = b.dataset.merk;
      if (Favs.has(sym)) Favs.remove(sym);
      else Favs.add(chStamm(sym));
      renderChancen();
    };
  });
  body.querySelectorAll("[data-oeffnen]").forEach(b => {
    b.onclick = e => {
      e.stopPropagation();
      const sym = b.dataset.oeffnen;
      openDetail(chStamm(sym));
    };
  });
}

async function initChancen() {
  const body = $("#chancenbody"), tgl = $("#chancentoggle");
  if (!body || !tgl) return;
  let offen = true;
  try { offen = localStorage.getItem("ak.chancen.open") !== "0"; } catch (e) {}
  const male = () => { body.style.display = offen ? "" : "none"; tgl.textContent = offen ? "Einklappen" : "Ausklappen"; };
  male();
  tgl.onclick = () => { offen = !offen; try { localStorage.setItem("ak.chancen.open", offen ? "1" : "0"); } catch (e) {} male(); };
  await Chancen.load();
  renderChancen();
}

/* =====================================================================
   Top Mover - das Laufband ganz oben

   Zwei gegenlaeufige Reihen: oben der letzte abgeschlossene Handelstag,
   darunter die letzten fuenf. Beide zeigen Gewinner UND Verlierer, sortiert
   nach dem Betrag der Bewegung - "Top Mover" meint den groessten Ausschlag,
   nicht nur den nach oben. Die Richtung traegt die Farbe.

   Die Daten kommen fertig aus data/mover.json; 108 Titel im Browser
   abzurufen waere beim Seitenaufbau nicht vertretbar. Erzeugt wird die
   Datei wie chancen.json im Repository.
   ===================================================================== */

const MOVER_QUELLE = "data/mover.json";
/** Verschiebung je gescrolltem Pixel. Das Band steht ganz oben und ist nur
    kurz im Blick - zu klein, und es passiert sichtbar nichts. */
const MOVER_TEMPO = 0.30;

const Mover = {
  daten: null,
  async load() {
    if (this.daten) return this.daten;
    const res = await fetch(MOVER_QUELLE + "?v=" + Date.now(), { cache: "no-cache" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    this.daten = await res.json();
    return this.daten;
  },
};

/** Prozentwert in deutscher Schreibweise - echtes Minuszeichen, kein Bindestrich. */
function moverProz(v) {
  return (v >= 0 ? "+" : "−")
    + Math.abs(v).toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 })
    + " %";
}

/** Eine Kachel. Klickbar - sie fuehrt in die Detailansicht des Titels. */
function moverKachel(t, stand) {
  const hoch = t.wert >= 0;
  /* Boersenplaetze schliessen nicht am selben Tag. Weicht der Stichtag vom
     Stand der Liste ab, steht er dabei - sonst waere die Zahl auf einen
     Handelstag bezogen, den es fuer diesen Titel gar nicht gab. */
  const abweichend = t.stichtag && stand && t.stichtag !== stand;
  const datum = t.stichtag ? new Date(t.stichtag).toLocaleDateString("de-DE",
    { day: "2-digit", month: "2-digit" }) : "";
  return `<button class="tm-kachel" data-sym="${esc(t.sym)}"
      title="${esc(t.name)} · ${moverProz(t.wert)}${abweichend ? " · Schluss " + datum : ""}">
    <span class="tm-kopf">
      <b>${esc(t.sym)}</b>
      <span class="tm-wert ${hoch ? "up" : "down"}">${moverProz(t.wert)}</span>
    </span>
    <span class="tm-name">${esc(t.name)}</span>
    <span class="tm-fuss">
      <span class="tm-kurs">${moneyNum(t.kurs, t.cur)}</span>
      ${abweichend ? `<span class="tm-datum">Schluss ${datum}</span>` : ""}
    </span>
  </button>`;
}

function renderMover() {
  const koerper = $("#moverbody"), kopf = $("#movermeta");
  const d = Mover.daten;
  if (!koerper) return;
  if (!d) {
    koerper.innerHTML = `<div class="tm-leer">Die Kursbewegungen sind gerade nicht erreichbar.</div>`;
    return;
  }
  const tag = d.tag || [], woche = d.woche || [];
  if (!tag.length && !woche.length) {
    koerper.innerHTML = `<div class="tm-leer">Für den letzten Handelstag liegen keine Bewegungen vor.</div>`;
    return;
  }
  if (kopf) {
    kopf.innerHTML = `Stärkste Bewegungen aus <b>${d.grundmenge}</b> Titeln ·
      Schlusskurse vom ${new Date(d.stand).toLocaleDateString("de-DE")}`;
  }

  /* Keine Doppelung mehr. Solange das Band nur von selbst lief, brauchte es
     eine zweite Kopie fuer den nahtlosen Umlauf. Jetzt kann man selbst
     scrollen - und derselbe Ticker zweimal in einer Bestenliste wuerde nur
     verwirren. Zwoelf eindeutige Kacheln je Reihe. */
  const reihe = (liste) => liste.map(t => moverKachel(t, d.stand)).join("");

  const pfeil = (ziel, richtung) => `<button class="tm-pfeil tm-${richtung}"
      data-ziel="${ziel}" data-richtung="${richtung === "links" ? -1 : 1}"
      aria-label="${richtung === "links" ? "Weiter nach links" : "Weiter nach rechts"}">
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none"
        stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
        <polyline points="${richtung === "links" ? "15 5 8 12 15 19" : "9 5 16 12 9 19"}"/>
      </svg></button>`;

  /* Das Fenster scrollt selbst (overflow-x). Damit funktionieren Wischen,
     Zweifingergeste und Umschalt+Rad ohne eigenen Code; die Pfeile sind nur
     die sichtbare Zugabe fuer Maus ohne waagerechtes Rad. */
  const zeile = (id, etikett, inhalt) => `<div class="tm-zeile">
      <span class="tm-etikett">${etikett}</span>
      <div class="tm-lauf">
        <div class="tm-fenster" id="tm-f${id}" tabindex="0" role="group"
          aria-label="${etikett} – waagerecht scrollbar">
          <div class="tm-reihe" id="tm-r${id}">${inhalt}</div>
        </div>
        ${pfeil("tm-f" + id, "links")}${pfeil("tm-f" + id, "rechts")}
      </div>
    </div>`;

  koerper.innerHTML = `<div class="tm-band">
      ${zeile(1, "Handelstag", reihe(tag))}
      ${zeile(2, `Woche · ${d.woche_tage} Handelstage`, reihe(woche))}
    </div>`;

  koerper.querySelectorAll(".tm-kachel").forEach(b => {
    b.onclick = () => {
      const sym = b.dataset.sym;
      const t = [...tag, ...woche].find(x => x.sym === sym);
      const r = DB.rows && DB.rows.length ? DB.rows.find(x => x[0] === sym) : null;
      openDetail(r ? { s: sym, n: r[1], c: r[2] || "", e: r[3] || "", sec: r[4] || "" }
                   : { s: sym, n: (t && t.name) || sym, c: "", e: "", sec: "" });
    };
  });

  moverBewegung();
}

/* Zustand der Bewegung. Modulweit, weil die Listener nur EINMAL haengen
   duerfen: renderMover() laeuft auch beim Waehrungswechsel und beim
   Aktualisieren erneut, und jeder Aufruf haette sonst einen weiteren
   Scroll-Listener angehaengt - jeder mit eigener Rechenarbeit. */
const MoverLauf = { reihen: [], sichtbar: true, laeuft: false, verdrahtet: false };

/* Ueber wie viele Bildschirmhoehen Scrollweg eine Reihe einmal ganz
   durchlaeuft. Die zweite braucht laenger, damit nicht beide starr im
   Gleichschritt gehen.

   Was diese Bewegung NICHT leistet: alle Kacheln zeigen. Das Band steht ganz
   oben und ist nur die ersten rund 250 Scrollpixel im Bild - in dieser Zeit
   wandert eine Reihe knapp ein Fuenftel ihrer Breite. Sie ist ein Hinweis
   darauf, dass rechts mehr steht, keine Anzeige des Bestands. Vollstaendig
   erreichbar sind die Kacheln ueber die Pfeile, Wischen und die Tastatur. */
const MOVER_WEG = [1.4, 2.2];

/** Pfeilschritt: knapp eine Fensterbreite, damit der Anschluss sichtbar bleibt. */
const moverSchritt = (f) => Math.max(160, f.clientWidth * 0.8);

/** Was die Pfeile anbieten - am Ende gibt es nichts mehr zu holen. */
function moverPfeileStand() {
  for (const r of MoverLauf.reihen) {
    const rest = r.fenster.scrollWidth - r.fenster.clientWidth;
    const x = r.fenster.scrollLeft;
    if (r.links) r.links.disabled = x <= 1;
    if (r.rechts) r.rechts.disabled = x >= rest - 1;
  }
}

/**
 * Treibt die Reihen mit der Seitenposition.
 *
 * Anders als frueher wird nicht mehr im Kreis verschoben, sondern der
 * vorhandene Scrollbereich abgefahren. Der Umbau war noetig, weil ein Umlauf
 * bei 2244 Pixeln lag und das Tempo bei 0,30: Fuer eine volle Runde haette
 * man 7480 Pixel scrollen muessen, mehr als die Seite hoch ist. Ein Teil der
 * Kacheln war so ueberhaupt nicht erreichbar - jetzt fuehren Pfeile und
 * Wischen zuverlaessig hin.
 */
function moverSchieben() {
  const L = MoverLauf;
  L.laeuft = false;
  L.reihen.forEach((r, i) => {
    if (r.uebernommen) return;              // Wer selbst gescrollt hat, behaelt die Reihe
    const rest = r.fenster.scrollWidth - r.fenster.clientWidth;
    if (rest <= 0) return;
    const weg = window.innerHeight * (MOVER_WEG[i] || 1.4);
    const fortschritt = Math.min(1, Math.max(0, window.scrollY / weg));
    r.fenster.scrollLeft = fortschritt * rest;
  });
  moverPfeileStand();
}

function moverAnstossen() {
  const L = MoverLauf;
  if (L.sichtbar && !L.laeuft) { L.laeuft = true; requestAnimationFrame(moverSchieben); }
}

/** Haengt Bedienung und Bewegung an. Mehrfach aufrufbar. */
function moverBewegung() {
  const L = MoverLauf;
  const band = $("#moverbody");
  if (!band) return;

  L.reihen = [1, 2].map(n => {
    const fenster = $("#tm-f" + n);
    if (!fenster) return null;
    const lauf = fenster.parentElement;
    return { fenster,
             links: lauf.querySelector(".tm-links"),
             rechts: lauf.querySelector(".tm-rechts"),
             uebernommen: false };
  }).filter(Boolean);
  if (!L.reihen.length) return;

  for (const r of L.reihen) {
    // Pfeile: eine Fensterbreite weiter, weich.
    for (const b of [r.links, r.rechts]) {
      if (!b) continue;
      b.onclick = () => {
        r.uebernommen = true;
        r.fenster.scrollBy({ left: (+b.dataset.richtung) * moverSchritt(r.fenster), behavior: "smooth" });
      };
    }
    /* Sobald jemand die Reihe selbst bewegt, gehoert sie ihm - die
       Seitenbewegung tritt zurueck. Ohne das wuerde die eigene Position beim
       naechsten Scrollen der Seite ueberschrieben. Bewusst an den Gesten und
       nicht am scroll-Ereignis festgemacht: Letzteres loest auch die eigene
       Bewegung aus und liesse sich davon nicht unterscheiden. */
    ["pointerdown", "touchstart", "wheel", "keydown"].forEach(art =>
      r.fenster.addEventListener(art, () => { r.uebernommen = true; }, { passive: true }));
    r.fenster.addEventListener("scroll", moverPfeileStand, { passive: true });
  }

  moverSchieben();
  moverPfeileStand();
  if (L.verdrahtet) return;
  L.verdrahtet = true;

  window.addEventListener("scroll", moverAnstossen, { passive: true });
  window.addEventListener("resize", () => { moverPfeileStand(); moverAnstossen(); }, { passive: true });

  /* Ist das Band aus dem Bild gescrollt, gibt es nichts zu verschieben. Ohne
     das rechnet die Seite bei jedem Scrollen weiter an einem Element, das
     niemand sieht - und das Band steht ganz oben, ist also die meiste Zeit
     ausser Sicht. */
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(([e]) => {
      L.sichtbar = e.isIntersecting;
      if (L.sichtbar) moverAnstossen();
    }, { rootMargin: "120px" }).observe(band);
  }
}

async function initMover() {
  const body = $("#moverbody"), tgl = $("#movertoggle");
  if (!body || !tgl) return;
  let offen = true;
  try { offen = localStorage.getItem("ak.mover.open") !== "0"; } catch (e) {}
  const male = () => { body.style.display = offen ? "" : "none"; tgl.textContent = offen ? "Einklappen" : "Ausklappen"; };
  male();
  tgl.onclick = () => { offen = !offen; try { localStorage.setItem("ak.mover.open", offen ? "1" : "0"); } catch (e) {} male(); };
  try { await Mover.load(); } catch (e) {}
  renderMover();
}

/* ---------- Anzeigewährung (reine Darstellungs-Umrechnung) -----------------
   WICHTIG: Sämtliche Analysen (Renditen, RSI, Momentum, Scores, Risikomaße,
   Zonen) rechnen ausschließlich mit den Originalkursen. Hier wird nur die
   *Anzeige* mit einem einzigen aktuellen Kurs skaliert. Eine gleichmäßige
   Skalierung verändert keine Verhältnisse – die Ergebnisse bleiben identisch.
--------------------------------------------------------------------------- */
const FX = { mode: "native", rates: {} };
try { FX.mode = localStorage.getItem("ak.fx") || "native"; } catch (e) {}

/* Pence-Notierung (London) sauber behandeln */
function fxBase(cur) { return (cur === "GBp" || cur === "GBX") ? "GBP" : (cur || ""); }
function fxScale(cur) { return (cur === "GBp" || cur === "GBX") ? 0.01 : 1; }

async function fxFetchPair(from, to) {
  const key = from + to;
  if (FX.rates[key] != null) return FX.rates[key];
  const cached = Cache.get("fx." + key, 6 * 60 * 60 * 1000);
  if (cached != null) { FX.rates[key] = cached; return cached; }
  /* Aus den eigenen Dateien: beide Waehrungen je Dollar, dann geteilt. */
  const jeDollar = async w => { if (w === "USD") return 1; const k = await KursDatei.lade(w + "=X", "3mo").catch(() => null); return k ? k.c[k.c.length - 1] : null; };
  const [a, b] = await Promise.all([jeDollar(from), jeDollar(to)]);
  if (a > 0 && b > 0) { FX.rates[key] = b / a; Cache.set("fx." + key, b / a); return b / a; }
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${from}${to}=X?range=5d&interval=1d`;
    const d = await fetchJson(url, x => x && x.chart && x.chart.result && x.chart.result[0], 8000);
    const meta = d.chart.result[0].meta || {};
    const r = meta.regularMarketPrice ?? meta.previousClose;
    if (isFinite(r) && r > 0) { FX.rates[key] = r; Cache.set("fx." + key, r); return r; }
  } catch (e) {}
  return null;
}

/* Kurs beschaffen; bei Bedarf Umweg über USD */
async function fxEnsure(cur) {
  if (FX.mode === "native") return;
  const base = fxBase(cur);
  if (!base || base === FX.mode) return;
  const key = base + FX.mode;
  if (FX.rates[key] != null) return;
  let r = await fxFetchPair(base, FX.mode);
  if (r == null) {
    const a = base === "USD" ? 1 : await fxFetchPair(base, "USD");
    const b = FX.mode === "USD" ? 1 : await fxFetchPair("USD", FX.mode);
    if (a != null && b != null) { r = a * b; FX.rates[key] = r; Cache.set("fx." + key, r); }
  }
}

/* Anzeige-Währungscode */
function dispCur(cur) { return FX.mode === "native" ? cur : FX.mode; }

/* Betrag mit Währungssymbol */
function money(v, cur, dig) {
  if (v == null || !isFinite(v)) return "–";
  if (FX.mode === "native") return fmtNum(v, cur, dig);
  const base = fxBase(cur), x = v * fxScale(cur);
  if (base === FX.mode) return fmtNum(x, base, dig);
  const r = FX.rates[base + FX.mode];
  if (!r) return fmtNum(v, cur, dig) + ' <span class="fx-approx">(nicht umrechenbar)</span>';
  return fmtNum(x * r, FX.mode, dig);
}
/* Blanke Zahl (für kompakte Beschriftungen) */
function moneyNum(v, cur, dig) {
  if (v == null || !isFinite(v)) return "–";
  if (FX.mode === "native") return fmtNum(v, null, dig);
  const base = fxBase(cur), x = v * fxScale(cur);
  if (base === FX.mode) return fmtNum(x, null, dig);
  const r = FX.rates[base + FX.mode];
  return r ? fmtNum(x * r, null, dig) : fmtNum(v, null, dig);
}
/* Große Beträge (Marktkapitalisierung) */
function moneyBig(v, cur) {
  if (v == null || !isFinite(v)) return "–";
  if (FX.mode === "native") return fmtBig(v) + (cur ? " " + cur : "");
  const base = fxBase(cur), x = v * fxScale(cur);
  if (base === FX.mode) return fmtBig(x) + " " + FX.mode;
  const r = FX.rates[base + FX.mode];
  return r ? fmtBig(x * r) + " " + FX.mode : fmtBig(v) + (cur ? " " + cur : "");
}
/* Hinweiszeile für die Detailansicht */
function fxBanner(cur) {
  if (FX.mode === "native") return "";
  const base = fxBase(cur);
  if (base === FX.mode) return "";
  const r = FX.rates[base + FX.mode];
  if (!r) return `<div class="fx-banner">Umrechnung nach ${FX.mode} für <b>${esc(cur)}</b> gerade nicht verfügbar – Beträge werden in der Originalwährung angezeigt.</div>`;
  return `<div class="fx-banner">Beträge umgerechnet mit <b>1 ${base} = ${fmtNum(r, null, 4)} ${FX.mode}</b> (aktueller Kurs, näherungsweise). <b>Nur die Anzeige</b> ist umgerechnet – alle Scores, Renditen, Risikomaße und Zonenverhältnisse basieren unverändert auf den Originalkursen.</div>`;
}

/* Umschalter verdrahten */
function initFx() {
  const seg = $("#fxseg");
  if (!seg) return;
  const paint = () => seg.querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.fx === FX.mode));
  paint();
  seg.querySelectorAll("button").forEach(b => b.onclick = async () => {
    if (FX.mode === b.dataset.fx) return;
    FX.mode = b.dataset.fx;
    try { localStorage.setItem("ak.fx", FX.mode); } catch (e) {}
    paint();
    renderFavs();
    // Die Kachelpreise folgen der Anzeigewaehrung wie alles andere auch.
    if (Mover.daten) renderMover();
    if (typeof renderDepot === "function") renderDepot();
    if (panel.classList.contains("open") && currentItem) openDetail(currentItem);
  });
}

/* ---------- Ticker-Datenbank + Suche ---------- */
const DB = { rows: [], norm: [], ready: false };
async function initDB() {
  const state = $("#dbstate");
  try {
    const st = stand(1);
    textStand(state, st, "Datenbank lädt");
    DB.rows = await ladeJson("data/tickers.json", st, 2800000);
    DB.norm = DB.rows.map(r => suchNorm(r[0] + " " + r[1]));
    DB.ready = true;
    /* Der Chancenraum steht oft schon, bevor die Namen da sind - dann traegt er
       nur Symbole. Einmal nachziehen. */
    if (typeof Chancen !== "undefined" && Chancen.daten) renderChancen();
    state.innerHTML = "<b>" + DB.rows.length.toLocaleString("de-DE") + "</b> Titel · sofort durchsuchbar";
  } catch (e) {
    state.innerHTML = "Lokale Datenbank nicht geladen – Online-Suche aktiv";
  }
}
/* Börsen-Priorität: Heimat-/Hauptbörsen vor Zweitnotierungen */
const EXCH_MAIN = new Set(["", "DE", "T", "HK", "L", "PA", "AS", "MI", "MC", "SW", "VX", "TO", "AX", "KS", "KQ", "NS", "BO", "SA", "ST", "OL", "CO", "HE", "SS", "SZ", "TW", "SI", "JK", "BK", "NZ", "IR", "WA", "AT", "LS", "BR", "IS", "MX", "JO", "TA"]);
const EXCH_MINOR = new Set(["F", "SG", "BE", "DU", "MU", "HA", "HM", "BA", "BD", "PR", "TI", "IL", "NE", "CN", "V", "VI"]);
const SUF_HOME = { "": "United States", DE: "Germany", T: "Japan", HK: "China", L: "United Kingdom", PA: "France",
  AS: "Netherlands", MI: "Italy", MC: "Spain", SW: "Switzerland", VX: "Switzerland", TO: "Canada", AX: "Australia",
  KS: "South Korea", KQ: "South Korea", NS: "India", BO: "India", SA: "Brazil", ST: "Sweden", OL: "Norway",
  CO: "Denmark", HE: "Finland", SS: "China", SZ: "China", TW: "Taiwan", SI: "Singapore", JK: "Indonesia",
  BK: "Thailand", NZ: "New Zealand", IR: "Ireland", WA: "Poland", AT: "Greece", LS: "Portugal", BR: "Belgium",
  VI: "Austria", IS: "Turkey", MX: "Mexico", JO: "South Africa", TA: "Israel" };
function symPrio(sym, country) {
  const dot = sym.lastIndexOf(".");
  const suf = dot < 0 ? "" : sym.slice(dot + 1).toUpperCase();
  let p;
  if (dot < 0) p = /^[A-Z]{5}$/.test(sym) && /[FY]$/.test(sym) ? 1 : 0; // 5-Buchstaben-OTC (…F/…Y) nach hinten
  else if (EXCH_MINOR.has(suf)) p = 2;
  else if (EXCH_MAIN.has(suf)) p = 0;
  else p = 1;
  if (country && SUF_HOME[suf] === country) p -= 0.5;  // Heimatbörsen-Bonus
  return p;
}
/* Akzente weg: "nestle" findet "Nestlé", "munchener" findet "Münchener". */
const suchNorm = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
/* "Siemens Aktiengesellschaft" ist gemeint, nicht "Siemens Energy AG". */
const RECHTSFORM = new Set("aktiengesellschaft ag se kgaa gmbh inc incorporated corp corporation co company plc ltd limited sa s a nv n v spa p ab asa oyj group holding holdings the pbc".split(" "));
const GROESSE = { XL: 0, L: 1, M: 2, S: 3, ETF: 1 };
/* Reihenfolge: genaues Symbol, dann Name beginnt mit dem Wort, dann Symbol- oder
   Wortanfang, dann irgendwo. Innerhalb einer Stufe zaehlen Groesse und Heimatboerse -
   vorher gewann schon ein Symbol, das zufaellig so anfing: "siemens" zeigte
   SIEMENS.BO und liess SIE.DE ganz weg. */
function localSearch(q, limit = 9) {
  if (!DB.ready) return [];
  const needle = suchNorm(q).trim().replace(/\s+/g, " ");
  if (!needle) return [];
  const teile = needle.split(" "), scored = [];
  for (let i = 0; i < DB.rows.length; i++) {
    const ln = DB.norm[i];
    if (!teile.every(t => ln.includes(t))) continue;
    const [sym, name, land, , , art] = DB.rows[i];
    const ls = sym.toLowerCase(), n = ln.slice(ls.length + 1);
    let sc;
    if (ls === needle) sc = 0;
    else if (n.startsWith(needle) && !/[a-z0-9]/.test(n[needle.length] || " ")) sc = n.slice(needle.length).split(/[^a-z0-9]+/).every(w => !w || RECHTSFORM.has(w)) ? 0.5 : 1;
    else if (ls.startsWith(needle) || n.startsWith(needle)) sc = 2;
    else if (ln.includes(" " + needle)) sc = 3;
    else if (ln.includes(needle)) sc = 4;
    else sc = 5;
    /* Vor dem Index steht meist der Anbieter: "S&P 500 VIX" ist nicht naeher dran als "iShares Core S&P 500". */
    if (art === "ETF" && sc >= 1 && sc < 3 && !ls.startsWith(needle)) sc = 3;
    /* ETF: "Land" ist dort der Anbieter; Xetra vor anderen Boersen, Kernprodukte zuerst. */
    const p = symPrio(sym, land) - (art === "ETF" ? (/\.DE$/.test(sym) ? 0.5 : 0) + (/ core /.test(ln) ? 0.4 : 0) : 0);
    scored.push({ i, sc, p: p * 2 + (GROESSE[art] ?? 2), l: art === "ETF" ? 0 : name.length });   // ETFs stehen in der Datei nach Umsatz
  }
  scored.sort((a, b) => a.sc - b.sc || a.p - b.p || a.l - b.l || a.i - b.i);
  const out = [], perName = new Map();
  for (const x of scored) {
    const r = DB.rows[x.i];
    const nkey = r[1].toLowerCase() + "|" + r[2];
    const cnt = perName.get(nkey) || 0;
    if (cnt >= 2) continue;              // max. 2 Listings je Unternehmen
    perName.set(nkey, cnt + 1);
    out.push({ s: r[0], n: r[1], c: r[2], e: r[3], sec: r[4], etf: r[5] === "ETF" });
    if (out.length >= limit) break;
  }
  return out;
}
async function remoteSearch(q) {
  const key = "search2." + q.toLowerCase();
  const cached = Cache.get(key, 60 * 60 * 1000);
  if (cached) return cached;
  const url = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=8&newsCount=0&listsCount=0`;
  const data = await fetchJson(url, d => d && Array.isArray(d.quotes));
  const out = data.quotes
    .filter(x => x.symbol && RD_ART[x.quoteType])
    .map(x => ({ s: x.symbol, n: x.longname || x.shortname || x.symbol, c: "", e: x.exchDisp || x.exchange || "",
                 sec: x.quoteType === "ETF" ? "ETF" : "", etf: x.quoteType === "ETF",
                 art: x.quoteType === "EQUITY" || x.quoteType === "ETF" ? "" : RD_ART[x.quoteType], remote: true }));
  Cache.set(key, out);
  return out;
}

/* ---------- Favoriten ---------- */
const Favs = {
  list() { try { return JSON.parse(localStorage.getItem("ak.favs")) || []; } catch (e) { return []; } },
  has(sym) { return this.list().some(f => f.s === sym); },
  add(item) { const l = this.list(); if (!l.some(f => f.s === item.s)) { l.push({ s: item.s, n: item.n, c: item.c || "", e: item.e || "", sec: item.sec || "" }); localStorage.setItem("ak.favs", JSON.stringify(l)); } renderFavs(); },
  remove(sym) { Marken.schreibe(sym, []); localStorage.setItem("ak.favs", JSON.stringify(this.list().filter(f => f.s !== sym))); renderFavs(); },
};

/* ---------- Lade-Warteschlange (max. 2 parallel, schont die Datenquelle) ---------- */
/* Hoechstens zwei Auftraege zugleich. Zuerst kommt, was zum sichtbaren Bereich
   gehoert, und dafuer gibt es notfalls einen dritten Platz: Wer das Depot oeffnet,
   wartet nicht auf die Karten der Uebersicht. */
const Queue = (() => {
  const active = [], q = [];
  const next = () => {
    const hier = document.body && document.body.dataset.ansicht, i = q.findIndex(x => x.fuer === hier);
    if (!q.length || active.length >= (i >= 0 && !active.some(x => x.fuer === hier) ? 3 : 2)) return;
    const x = q.splice(Math.max(0, i), 1)[0]; active.push(x);
    x.job().finally(() => { active.splice(active.indexOf(x), 1); next(); }); };
  return { push(job, fuer = "heute") { q.push({ job, fuer }); next(); } };
})();

/* ---------- Dashboard ---------- */
const analysisCache = new Map();
/* Fortschritt ueber alle Karten: je Titel Kurs, Vergleichsindex, Kennzahlen. */
let favStand = null;
function favStandNeu(n, live) {
  const s = favStand = stand(3 * n);
  s.live = live;
  s.seit = Date.now();
  s.hoere(() => { if (s !== favStand) return; freshText(); bhLaden(s); if (s.aus) { bhBald(); tbBald(); if (!s.live) favsLive(); } });
  return s;
}
/* Karten, deren Kurs aus der stuendlichen Datei stammt, einzeln auf den Live-Kurs
   heben. Ohne Ladeanzeige: Zu sehen ist ja schon alles. Scheitert es, bleibt der
   Stand der Datei, und die Frische-Anzeige sagt sein Alter. */
const favLiveZuletzt = new Map();
function favsLive() {
  document.querySelectorAll("#favarea .card").forEach(k => {
    const f = Favs.list().find(x => x.s === k.dataset.sym), alt = f && Fresh.stand.get(f.s);
    if (!alt || Date.now() - alt < 1200000 || Date.now() - (favLiveZuletzt.get(f.s) || 0) < 600000) return;
    favLiveZuletzt.set(f.s, Date.now());
    Queue.push(() => k.isConnected ? fillCard(k, f, null, true) : Promise.resolve(), "nachher");
  });
}
/* still: vorhandene Karten behalten und nur ihre Werte erneuern. Sonst blitzte
   bei jedem Takt die ganze Uebersicht als leeres Geruest auf. */
function renderFavs(still, live = false) {
  siBald();
  if (News.loaded) renderNews();
  const area = $("#favarea"), favs = Favs.list();
  if (still === true && favs.length) {
    const karten = [...area.querySelectorAll(".card")];
    if (karten.length === favs.length && karten.every((k, i) => k.dataset.sym === favs[i].s)) {
      const st = favStandNeu(favs.length, live);
      karten.forEach((k, i) => Queue.push(() => fillCard(k, favs[i], st, live)));
      return;
    }
  }
  $("#favcount").textContent = favs.length ? favs.length + (favs.length === 1 ? " Titel" : " Titel") : "";
  area.innerHTML = "";
  bhBald();
  if (!favs.length) {
    area.append(el("div", "empty",
      `<h3>Noch keine Favoriten</h3>
       <p>Nutze die Suche oben – tippe einen Namen wie <kbd>Toyota</kbd>, <kbd>SAP</kbd> oder einen Ticker wie <kbd>NVDA</kbd> und füge Titel mit <b>+</b> zu deinen Favoriten hinzu. Sie erscheinen dann hier mit Kurs, Scores und Ampel.</p>`));
    return;
  }
  const grid = el("div", "grid");
  area.append(grid);
  const st = favStandNeu(favs.length, live);
  favs.forEach(f => {
    const card = el("article", "card");
    card.dataset.sym = f.s;
    card.innerHTML = cardSkeleton(f);
    card.addEventListener("click", ev => { if (ev.target.closest(".rm") || ev.target.closest(".retry")) return; openDetail(f); });
    grid.append(card);
    Queue.push(() => fillCard(card, f, st, live));
  });
}
/* Kompaktes Zonenband für die Übersichtskarte.
   Nutzt ausschließlich bereits berechnete Werte aus analyse() – kein Nachladen.
   Alle Angaben in Prozent, daher unabhängig von der eingestellten Anzeigewährung. */
/** Kurs der letzten sechs Monate, dahinter Einstiegszone, Ziel und Stop als Flaechen. */
function cardBild(c, z) {
  const k = c.slice(-126), werte = [...k, z.stop, z.entryLow, z.t1 ?? z.entryHigh], lo = Math.min(...werte), hi = Math.max(...werte), sp = hi - lo;
  if (!(sp > 0) || k.length < 20) return "";
  const y = v => 3 + (hi - v) / sp * 94, hoehe = (a, b) => Math.max(1.6, y(a) - y(b));
  const flaeche = (art, von, bis) => `<rect class="cb-${art}" width="100" y="${y(bis).toFixed(1)}" height="${hoehe(von, bis).toFixed(1)}"/>`;
  return `<div class="cb"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      ${flaeche("zone", z.entryLow, z.entryHigh)}
      ${z.t1 != null ? `<path class="cb-ziel" d="M0 ${y(z.t1).toFixed(1)}H100"/>` : ""}<path class="cb-stop" d="M0 ${y(z.stop).toFixed(1)}H100"/>
      <path class="cb-kurs" d="M${k.map((v, i) => (i / (k.length - 1) * 98.5).toFixed(2) + " " + y(v).toFixed(1)).join("L")}"/></svg>
      <i style="top:${y(k[k.length - 1]).toFixed(1)}%"></i></div>`;
}

function cardZone(a, chart) {
  const z = a.zones, p = a.price;
  /* z.t1 ist null, wenn ueber dem Kurs kein belastbares Niveau liegt, etwa am
     Hoch. Stop und Einstiegszone gibt es dann trotzdem. */
  const ziel = z && z.t1 != null;
  if (!z || !isFinite(p) || !isFinite(z.stop) || !isFinite(z.entryLow))
    return `<div class="cz-na">Zonen für diesen Titel nicht berechenbar</div>`;

  const lo = Math.min(z.stop, p) * 0.99;
  const hi = Math.max(z.t2 ?? 0, z.t1 ?? 0, z.entryHigh, p) * 1.01;
  const span = hi - lo;
  if (!(span > 0)) return `<div class="cz-na">Zonen für diesen Titel nicht berechenbar</div>`;
  const pos = v => clamp((v - lo) / span * 100, 0, 100);

  /* Zustand gegenüber der Einstiegszone */
  const inZone = p <= z.entryHigh * 1.0005;
  const overZone = inZone ? 0 : (p / z.entryHigh - 1);
  const reached = ziel && z.t1 <= p * 1.0005;
  const upside = !ziel || reached ? 0 : (z.t1 / p - 1);

  /* Abstand zur Zonenbasis (Unterstützung bzw. gleitender Durchschnitt).
     Innerhalb der Zone differenziert dieser Wert weiter, statt bei allen
     Titeln dasselbe „in der Zone" anzuzeigen. */
  const cushion = z.entryLow > 0 ? (p / z.entryLow - 1) : null;
  const left = inZone
    ? `<span class="cz-in">In Zone · ${cushion == null ? "–" : fmtPct(cushion, false)}</span>`
    : `<span>${fmtPct(overZone, false)} über Zone</span>`;
  const right = !ziel ? `<span>kein Widerstand darüber</span>` : reached
    ? `<b class="cz-up">Ziel erreicht</b>`
    : `<b>${fmtPct(upside)} bis Ziel</b>`;

  const segStop = `<span class="cz-seg cz-stop" style="left:0;width:${pos(z.stop)}%"></span>`;
  const segEntry = `<span class="cz-seg cz-entry" style="left:${pos(z.entryLow)}%;width:${Math.max(1.5, pos(z.entryHigh) - pos(z.entryLow))}%"></span>`;
  const segTarget = !ziel ? "" : `<span class="cz-seg cz-target" style="left:${pos(z.t1)}%;width:${100 - pos(z.t1)}%"></span>`;

  const bild = chart && isFinite(z.entryHigh) ? cardBild(chart.c, z) : "";
  return `<div class="cz" title="${bild ? "Kurs der letzten sechs Monate. Türkis: Einstiegszone, grün: Ziel 1, rot: Stop." : "Band: Stop · Einstiegszone · aktueller Kurs · Zielbereich."} Links: Abstand des Kurses zur Zonenbasis (Unterstützung bzw. gleitender Durchschnitt) bzw. zur Zonenobergrenze. Rechts: Abstand bis Ziel 1.">
      ${bild || `<div class="cz-track">${segStop}${segEntry}${segTarget}
        <i class="cz-price" style="left:calc(${pos(p)}% - 1px)"></i></div>`}
      <div class="cz-lab">${left}${right}</div>
    </div>`;
}

function cardSkeleton(f) {
  return `<button class="rm" title="Aus Favoriten entfernen" aria-label="Entfernen">✕</button>
    <div class="c-name">${esc(f.n)}</div><div class="c-sym">${esc(f.s)}${f.e ? " · " + esc(dtBoerse(f.e)) : ""}</div>
    <div class="c-priceline"><span class="c-price skel">0000,00</span><span class="c-chg skel">+0,0 %</span></div>
    <div class="cb skel"></div>
    <div class="cz"><div class="cz-track"></div><div class="cz-lab"><span class="skel">Zone</span><b class="skel">Ziel</b></div></div>
    <div class="c-foot">wartet …</div><span class="ampel a-n"></span>`;
}
async function fillCard(card, f, gesamt, live = false) {
  card.querySelector(".rm").onclick = () => Favs.remove(f.s);
  const eigen = stand(3), alle = (gesamt || stand(3)).stueck(3), fuss = card.querySelector(".c-foot");
  const zaehl = p => alle.folge(eigen.folge(p));
  if (!card.dataset.t && fuss) textStand(fuss, eigen, "lädt");
  try {
    /* Live zuerst; antwortet kein Zwischenweg und steht noch nichts da, dann die Datei. */
    const chart = await zaehl(live ? loadChart(f.s, "2y", true).catch(e => { if (card.dataset.t) throw e; return loadChart(f.s); }) : loadChart(f.s));
    const bench = await zaehl(loadBenchmark(chart.meta.currency));
    const fund = await zaehl(loadFundamentals(f.s, chart.meta && chart.meta.currency).catch(() => null));
    const a = analyse(chart, fund, bench);
    analysisCache.set(f.s, { chart, fund, a, t: Date.now() });
    const cur = chart.meta.currency || "";
    /* Eine Kursmarke nur an einem frischen Kurs pruefen, nicht am Stand der letzten Stunde. */
    if (!(Date.now() - chart.stand > 1200000)) mkPruefe(f, a, cur);
    await fxEnsure(cur);
    card.innerHTML = `<button class="rm" title="Aus Favoriten entfernen" aria-label="Entfernen">✕</button>
      <div class="c-name">${esc(f.n)}</div><div class="c-sym">${esc(f.s)}${f.e ? " · " + esc(dtBoerse(f.e)) : ""}</div>
      <div class="c-priceline"><span class="c-price">${money(a.price, cur)}</span>
        <span class="c-chg ${chgCls(a.dayChg)}">${fmtPct(a.dayChg)}</span></div>
      ${cardZone(a, chart)}${mkKarte(f.s, cur)}
      <div class="c-foot"><span title="Gesamteinschätzung"><i class="ampel a-${a.ampel}"></i>${a.trendUp ? "Aufwärtstrend" : "Kein Aufwärtstrend"}</span>
        <span>Timing <b>${a.timing ?? "–"}</b></span><span>Qualität <b>${a.quality ?? "–"}</b></span></div>`;
    card.querySelector(".rm").onclick = () => Favs.remove(f.s);
    card.classList.remove("err");
    card.dataset.t = Date.now();
    bhBald();
    /* Ist der Titel gerade geoeffnet, laeuft sein Kurs oben mit. */
    if (currentItem && currentItem.s === f.s && panel.classList.contains("open") && panel.querySelector(".p-price")) {
      panel.querySelector(".p-price").textContent = money(a.price, cur);
      const c = panel.querySelector(".p-chg"); c.textContent = fmtPct(a.dayChg); c.className = "p-chg " + chgCls(a.dayChg);
    }
    freshText();
    tbBald();
  } catch (e) {
    /* Kurzer Netzausfall: Der letzte Stand bleibt stehen, die Frische-Anzeige altert. */
    if (card.dataset.t) { freshText(); return; }
    card.classList.add("err");
    card.innerHTML = `<button class="rm" title="Entfernen" aria-label="Entfernen">✕</button>
      <div class="c-name">${esc(f.n)}</div><div class="c-sym">${esc(f.s)}</div>
      <div class="c-priceline">Kursdaten gerade nicht erreichbar.</div>
      <button class="retry">Erneut versuchen</button><span class="ampel a-n"></span>`;
    card.querySelector(".rm").onclick = () => Favs.remove(f.s);
    card.querySelector(".retry").onclick = ev => { ev.stopPropagation(); card.classList.remove("err"); card.innerHTML = cardSkeleton(f); Queue.push(() => fillCard(card, f)); };
  } finally { alle.ende(); }
}

/* ---------- Suche: UI ---------- */
const qInput = $("#q"), sugg = $("#sugg");
let activeIdx = -1, currentRows = [], remoteTimer = null, remoteSeq = 0;

qInput.addEventListener("input", () => {
  const q = qInput.value.trim();
  activeIdx = -1;
  clearTimeout(remoteTimer);
  if (q.length < 1) { closeSugg(); return; }
  currentRows = localSearch(q);
  drawSugg(q, currentRows, DB.ready ? null : "lädt");
  const seq = ++remoteSeq;
  remoteTimer = setTimeout(async () => {
    drawSugg(q, currentRows, "lädt");
    try {
      const remote = await remoteSearch(q);
      if (seq !== remoteSeq) return;
      const have = new Set(currentRows.map(r => r.s));
      const extra = remote.filter(r => !have.has(r.s));
      currentRows = currentRows.concat(extra);
      drawSugg(q, currentRows, extra.length ? "ok" : "leer");
    } catch (e) { if (seq === remoteSeq) drawSugg(q, currentRows, "fehler"); }
  }, 480);
});
qInput.addEventListener("keydown", ev => {
  const rows = sugg.querySelectorAll(".sg-row");
  if (ev.key === "Escape") { closeSugg(); qInput.blur(); return; }
  if (!rows.length) return;
  if (ev.key === "ArrowDown") { ev.preventDefault(); activeIdx = Math.min(activeIdx + 1, rows.length - 1); markActive(rows); }
  else if (ev.key === "ArrowUp") { ev.preventDefault(); activeIdx = Math.max(activeIdx - 1, 0); markActive(rows); }
  else if (ev.key === "Enter" && activeIdx >= 0) { ev.preventDefault(); rows[activeIdx].click(); }
});
function markActive(rows) { rows.forEach((r, i) => r.classList.toggle("active", i === activeIdx)); if (rows[activeIdx]) rows[activeIdx].scrollIntoView({ block: "nearest" }); }
document.addEventListener("click", ev => { if (!ev.target.closest(".searchwrap")) closeSugg(); });
function closeSugg() { sugg.classList.remove("open"); sugg.innerHTML = ""; }

function drawSugg(q, rows, remoteState) {
  sugg.innerHTML = "";
  const localRows = rows.filter(r => !r.remote), remoteRows = rows.filter(r => r.remote);
  if (localRows.length) {
    sugg.append(el("div", "sg-head", "Schnellsuche · lokale Datenbank"));
    localRows.forEach(r => sugg.append(suggRow(r)));
  }
  if (remoteRows.length) {
    sugg.append(el("div", "sg-head", "Online-Suche"));
    remoteRows.forEach(r => sugg.append(suggRow(r)));
  }
  if (!rows.length && remoteState !== "lädt")
    sugg.append(el("div", "sg-note", remoteState === "fehler"
      ? "Online-Suche gerade nicht erreichbar – bitte kurz erneut versuchen."
      : `Kein Treffer für „${esc(q)}«. Tipp: Ticker direkt eingeben (z. B. <b>7203.T</b> für Tokio, <b>SAP.DE</b> für Xetra).`));
  if (remoteState === "lädt")
    sugg.append(el("div", "sg-note", `<span class="spin"></span>Online-Suche läuft …`));
  if (remoteState === "fehler" && rows.length)
    sugg.append(el("div", "sg-note", "Online-Ergänzung nicht erreichbar – lokale Treffer werden angezeigt."));
  sugg.classList.add("open");
}
function suggRow(r) {
  const row = el("div", "sg-row");
  row.setAttribute("role", "option");
  const on = Favs.has(r.s);
  row.innerHTML = `<div class="sg-main">
      <div class="sg-name">${esc(r.n)}</div>
      <div class="sg-meta"><span class="sg-sym">${esc(r.s)}</span>
        ${r.etf ? `<span class="tag tag-etf">ETF</span>` : ""}${r.art ? `<span class="tag tag-etf">${esc(r.art)}</span>` : ""}${r.e ? `<span class="tag">${esc(dtBoerse(r.e))}</span>` : ""}${r.c ? `<span class="tag">${esc(dt(r.c))}</span>` : ""}${r.sec && r.sec !== "ETF" ? `<span class="tag">${esc(dt(r.sec))}</span>` : ""}</div></div>
    <button class="sg-add${on ? " on" : ""}" title="${on ? "In Favoriten" : "Zu Favoriten hinzufügen"}" aria-label="Favorit umschalten">${on ? "✓" : "+"}</button>`;
  row.querySelector(".sg-add").addEventListener("click", ev => {
    ev.stopPropagation();
    const btn = ev.currentTarget;
    if (Favs.has(r.s)) { Favs.remove(r.s); btn.classList.remove("on"); btn.textContent = "+"; }
    else { Favs.add(r); btn.classList.add("on"); btn.textContent = "✓"; }
  });
  row.addEventListener("click", () => { closeSugg(); openDetail(r); });
  return row;
}

/* ---------- Detailansicht ---------- */
const ovl = $("#ovl"), panel = $("#panel");
let chartObj = null;
let currentItem = null;
ovl.addEventListener("click", closeDetail);
document.addEventListener("keydown", ev => { if (ev.key === "Escape" && panel.classList.contains("open")) closeDetail(); });
function closeDetail() { if (typeof elReset === "function") elReset(); panel.classList.remove("open"); ovl.classList.remove("open"); setTimeout(() => { panel.style.display = "none"; }, 220); if (chartObj) { chartObj.destroy(); chartObj = null; } }

/* ETF, Fonds, Index, Waehrung, Krypto, Terminkontrakt haben keine Bilanz. */
const istAktie = chart => (chart.meta.instrumentType || "EQUITY") === "EQUITY";

async function openDetail(item) {
  currentItem = item;
  /* Ergebnis des vorigen Titels verwerfen - sonst zeichnete das Overlay
     dessen Wellen in den neuen Chart. */
  if (typeof elReset === "function") elReset();
  panel.style.display = "block";
  requestAnimationFrame(() => { panel.classList.add("open"); ovl.classList.add("open"); });
  panel.innerHTML = `<div class="p-in">
    <div class="p-top"><button class="p-close" aria-label="Schließen">✕</button>
      <div class="p-title"><h2>${esc(item.n)}</h2>
        <div class="p-sub"><span class="sg-sym">${esc(item.s)}</span>${item.e ? `<span class="tag">${esc(dtBoerse(item.e))}</span>` : ""}${item.c ? `<span class="tag">${esc(dt(item.c))}</span>` : ""}</div></div></div>
    <div class="p-lade"></div></div>`;
  panel.querySelector(".p-close").onclick = closeDetail;
  try {
    const cached = analysisCache.get(item.s), st = stand(4);
    zeigeStand(panel.querySelector(".p-lade"), st, "Kurse und Kennzahlen werden geladen");
    let chart, fund, a;
    if (cached && Date.now() - cached.t < 10 * 60 * 1000) ({ chart, fund, a } = cached);
    else {
      chart = await st.folge(loadChart(item.s));
      const bench = await st.folge(loadBenchmark(chart.meta.currency));
      fund = await st.folge(istAktie(chart) ? loadFundamentals(item.s, chart.meta.currency).catch(() => null) : null);
      a = analyse(chart, fund, bench);
      analysisCache.set(item.s, { chart, fund, a, t: Date.now() });
    }
    await fxEnsure(chart.meta.currency);
    if (currentItem !== item) return;            // inzwischen wurde ein anderer Titel geoeffnet
    renderDetail(item, chart, fund, a);
  } catch (e) {
    if (currentItem !== item) return;
    const lade = panel.querySelector(".p-lade"); if (lade) lade.remove();
    panel.querySelector(".p-in").innerHTML += `<div class="notice">Daten für <b>${esc(item.s)}</b> sind gerade nicht erreichbar. Das passiert gelegentlich bei den kostenlosen Datenwegen – bitte in ein paar Sekunden erneut öffnen.</div>`;
  }
}

function renderDetail(item, chart, fund, a) {
  const cur = chart.meta.currency || "";
  const fav = Favs.has(item.s);
  const z = a.zones;
  const zoneHtml = buildZoneBand(a, cur);
  const asof = new Date(chart.t[chart.t.length - 1]).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });

  const compRows = obj => Object.entries(obj).map(([k, v]) => {
    const val = v && typeof v === "object" ? v.v : v;
    return `<div class="cmp"><span>${k}</span><div class="bar"><i style="width:${val ?? 0}%;${val==null?"background:var(--faint)":""}"></i></div><b>${val == null ? "–" : Math.round(val)}</b></div>`;
  }).join("");

  panel.innerHTML = `<div class="p-in">
    <div class="p-top">
      <button class="p-close" aria-label="Schließen">✕</button>
      <div class="p-title"><h2>${esc(item.n)}</h2>
        <div class="p-sub"><span class="sg-sym">${esc(item.s)}</span>
          ${item.e ? `<span class="tag">${esc(dtBoerse(item.e))}</span>` : ""}${item.c ? `<span class="tag">${esc(dt(item.c))}</span>` : ""}
          <span class="tag">${esc(cur || "?")}</span>${istAktie(chart) ? "" : `<span class="tag tag-etf">${esc(RD_ART[chart.meta.instrumentType] || chart.meta.instrumentType)}</span>`}</div></div>
      <button class="p-fav${fav ? " on" : ""}">${fav ? "✓ Favorit" : "+ Favorit"}</button>
    </div>

    <div class="p-priceline">
      <span class="p-price">${money(a.price, cur)}</span>
      <span class="p-chg ${chgCls(a.dayChg)}">${fmtPct(a.dayChg)}</span>
      <span class="p-asof">Stand ${asof}${chart.stand ? `, abgerufen ${new Date(chart.stand).toLocaleString("de-DE", { ...(Date.now() - chart.stand > 72e6 ? { day: "2-digit", month: "2-digit" } : {}), hour: "2-digit", minute: "2-digit" })}` : ""} · i. d. R. 15 Min. verzögert</span>
    </div>
    ${fxBanner(cur)}

    <nav class="p-nav" aria-label="Abschnitte"></nav>

    <div id="mk-box"></div>

    <div class="blk">
      <h3>Kursverlauf</h3>
      <div class="chart-tools">
        <button class="rbtn" data-d="126">6 M</button>
        <button class="rbtn on" data-d="252">1 J</button>
        <button class="rbtn" data-d="504">2 J</button>
        <span class="chart-tools-sep"></span>
        <button class="mbtn on" data-m="candle">Kerzen</button>
        <button class="mbtn" data-m="line">Linie</button>
      </div>
      <div class="chartbox"><canvas id="cv"></canvas></div>
    </div>

    <div class="blk">
      <h3>Einstiegs- &amp; Ausstiegszonen</h3>
      <span class="zb-status ${a.trendUp ? "up" : "wait"}">${a.trendUp
        ? "Aufwärtstrend intakt – Zonen aktiv"
        : "Kein bestätigter Aufwärtstrend – beobachten statt einsteigen"}</span>
      ${zoneHtml}
      <div class="crv">
        <div class="pill">Stop-Idee<b>${money(z.stop, cur)}</b></div>
        <div class="pill">Einstiegszone${infoIcon("einstiegszone")}<b>${moneyNum(z.entryLow, cur, z.entryLow < 10 ? 2 : 1)} – ${money(z.entryHigh, cur, z.entryHigh < 10 ? 2 : 1)}</b></div>
        ${z.t1 != null ? `<div class="pill">Ziel 1 (Widerstand)<b>${money(z.t1, cur)}</b></div>` : `<div class="pill">Ziel 1<b>kein Niveau</b></div>`}
        ${z.t2 != null ? `<div class="pill">Ziel 2<b>${money(z.t2, cur)}</b></div>` : ""}
        <div class="pill">Chance/Risiko<b>${z.crv ? z.crv.toFixed(1).replace(".", ",") + " : 1" : "–"}</b></div>
      </div>
      ${z.t1 != null ? koZeile({ ein: z.entryHigh, stop: z.stop, ziel: z.t1 }).replace("Nach Kosten", `Bei ${koWerte().betrag.toLocaleString("de-DE")} € Einsatz nach Kosten`) : ""}
      ${!a.trendUp ? `<div class="notice">Profis kaufen selten gegen den Trend: Erst wenn der Kurs die 200-Tage-Linie (${money(a.s200, cur)}) nachhaltig zurückerobert, gewinnen Einstiegszonen an Aussagekraft.</div>` : ""}
      ${z.crv != null && z.crv < 2 && a.trendUp ? `<div class="notice">Chance/Risiko liegt unter 2:1 – viele Profis warten in so einem Fall auf einen Rücklauf in die Einstiegszone, statt zum aktuellen Kurs zu kaufen.</div>` : ""}
      ${stilleTageHinweis(chart)}
    </div>

    <div class="blk" id="rd-blk">
      <h3>Rundum-Blick</h3>
      <div id="rd-out"></div>
    </div>

    <div class="blk">
      <h3>Bewertung in zwei Dimensionen</h3>
      <div class="sc-grid">
        <div class="sc-card">
          <div class="sc-head"><h4>Timing / Momentum${infoIcon("timing")}</h4><b>${a.timing ?? "–"}</b></div>
          ${compRows(a.comps)}
        </div>
        <div class="sc-card">
          <div class="sc-head"><h4>Qualität / Bewertung${infoIcon("qualitaet")}</h4><b class="${a.quality == null ? "na" : ""}">${a.quality ?? "n. v."}</b></div>
          ${a.qcomps ? compRows(a.qcomps) : `<p style="font-size:12.5px;color:var(--muted)">${!istAktie(chart) ? "Dieser Wert gilt nur für Unternehmen. Für dieses Instrument zählen Trend und Risiko im Rundum-Blick." : `Fundamentaldaten sind für diesen Titel über die freien Datenwege gerade nicht abrufbar. Der Timing-Score bleibt davon unberührt.`}</p>`}
        </div>
      </div>
    </div>

    ${typeof cpAbschnitt === "function" ? cpAbschnitt() : ""}

    ${typeof elAbschnitt === "function" ? elAbschnitt() : ""}

    <div class="blk">
      <h3>Kennzahlen</h3>
      <div class="kv">
        <div class="k"><span>52-Wochen-Spanne</span><b>${moneyNum(a.lo52, cur, 1)} – ${moneyNum(a.hi52, cur, 1)}</b></div>
        <div class="k"><span>Abstand 52-W-Hoch${infoFuer("Abstand 52-W-Hoch")}</span><b class="${chgCls(a.price / a.hi52 - 1)}">${fmtPct(a.price / a.hi52 - 1)}</b></div>
        <div class="k"><span>RSI (14)${infoFuer("RSI (14)")}</span><b>${a.rsi != null ? Math.round(a.rsi) : "–"}</b></div>
        <div class="k"><span>Rendite 3 Mon.</span><b class="${chgCls(a.r63)}">${fmtPct(a.r63)}</b></div>
        <div class="k"><span>Rendite 6 Mon.</span><b class="${chgCls(a.r126)}">${fmtPct(a.r126)}</b></div>
        <div class="k"><span>Rel. Stärke 3 M vs. Welt${infoFuer("Rel. Stärke 3 M vs. Welt")}</span><b class="${chgCls(a.rel)}">${fmtPct(a.rel)}</b></div>
        ${fund ? `
        <div class="k"><span>Marktkapitalisierung${infoFuer("Marktkapitalisierung")}</span><b>${moneyBig(fund.marketCap, cur)}</b></div>
        <div class="k"><span>KGV (erwartet)${infoFuer("KGV (erwartet)")}</span><b>${fund.forwardPE ? fmtNum(fund.forwardPE, null, 1) : "–"}</b></div>
        <div class="k"><span>Operative Marge${infoFuer("Operative Marge")}</span><b>${fmtPct(fund.opMargin, false)}</b></div>
        <div class="k"><span>Umsatzwachstum${infoFuer("Umsatzwachstum")}</span><b class="${chgCls(fund.revGrowth)}">${fmtPct(fund.revGrowth)}</b></div>
        <div class="k"><span>Eigenkapitalrendite${infoFuer("Eigenkapitalrendite")}</span><b>${fmtPct(fund.roe, false)}</b></div>
        <div class="k"><span>Dividendenrendite${infoFuer("Dividendenrendite")}</span><b>${fmtPct(fund.divYield, false)}</b></div>
        <div class="k"><span>Analysten-Kursziel Ø${infoFuer("Analysten-Kursziel Ø")}</span><b>${fund.targetMean ? money(fund.targetMean, cur) : "–"}</b></div>
        <div class="k"><span>Beta${infoFuer("Beta")}</span><b>${fund.beta ? fmtNum(fund.beta, null, 2) : "–"}</b></div>` : ""}
      </div>
    </div>

    <div class="blk"><h3>Berichte</h3>
    ${istAktie(chart) ? `<button class="p-dossier">Analyse-Dossier erstellen
      <small>16-Phasen-Bericht: Risikometriken, Faktoren, Konsens &amp; Katalysatoren – mit klarer Kennzeichnung, was berechnet, abgerufen und selbst zu beurteilen ist</small>
    </button>

    <button class="p-xlsx">Bewertungsmodell als Tabelle (.xlsx)
      <small>DCF, WACC, Multiplikatoren und Sensitivitätsmatrix mit echten Formeln – Annahmen änderbar, öffnet in Numbers und Excel</small>
    </button>` : ""}
    ${istAktie(chart) ? "" : `<p class="cp-leer">Dossier und Bewertungsmodell gibt es nur für Unternehmen.</p>`}</div>

    <div class="blk">
      <h3>So liest du diese Seite</h3>
      <div class="hintlist">
        <p><b>Qualität</b> beantwortet „Ist das ein gutes Unternehmen zu vernünftigem Preis?" – aus Margen, Wachstum, Verschuldung, Cashflow und Bewertung.</p>
        <p><b>Timing</b> beantwortet „Ist jetzt ein sinnvoller Zeitpunkt?" – aus Trend (gleitende Durchschnitte), Momentum, RSI, relativer Stärke und Volumen.</p>
        <p>Die <b>Einstiegszone</b> liegt zwischen der nächsten Unterstützung bzw. dem gleitenden Durchschnitt und dem aktuellen Kurs; der <b>Stop</b> knapp darunter. Ziel 1 ist der nächste Widerstand. Profis handeln bevorzugt Konstellationen mit Chance/Risiko ab etwa 2:1.</p>
        <p>Automatisch berechnete Zonen sind Orientierung, kein Ersatz für eigenes Urteil – Termine wie Quartalszahlen können jede Zone über Nacht entwerten.</p>
      </div>
    </div>
  </div>`;

  panel.querySelector(".p-close").onclick = closeDetail;
  detailNav();
  mkZeige(item, a, cur);
  const favBtn = panel.querySelector(".p-fav");
  favBtn.onclick = () => {
    if (Favs.has(item.s)) { Favs.remove(item.s); favBtn.classList.remove("on"); favBtn.textContent = "+ Favorit"; }
    else { Favs.add(item); favBtn.classList.add("on"); favBtn.textContent = "✓ Favorit"; }
    mkZeige(item, a, cur);
  };
  const xlsxBtn = panel.querySelector(".p-xlsx");
  if (xlsxBtn) xlsxBtn.onclick = () => vxExport(item, chart, fund, a, xlsxBtn);
  const dossierBtn = panel.querySelector(".p-dossier");
  if(dossierBtn) dossierBtn.onclick = () => openDossier(item);
  /* Das Cockpit rechnet erst, wenn der Abschnitt im Dokument steht, und
     laedt dafuer eine laengere Kursreihe nach. Bewusst ohne await: Das
     Detailfenster soll stehen, bevor die Zusatzdaten da sind. */
  if (typeof cpVerdrahte === "function") cpVerdrahte(item, chart, fund);
  rundumZeige(item);
  let curDays = 252, curMode = "candle";
  const draw = themaMalen = () => drawChart(chart, a, Math.round(curDays * kerzenJahr(chart) / 252), curMode);
  panel.querySelectorAll(".rbtn").forEach(b => b.onclick = () => {
    panel.querySelectorAll(".rbtn").forEach(x => x.classList.remove("on"));
    b.classList.add("on"); curDays = +b.dataset.d; draw();
  });
  panel.querySelectorAll(".mbtn").forEach(b => b.onclick = () => {
    panel.querySelectorAll(".mbtn").forEach(x => x.classList.remove("on"));
    b.classList.add("on"); curMode = b.dataset.m; draw();
  });
  draw();
  /* Elliott-Abschnitt verdrahten. Die Analyse laeuft ausschliesslich auf Klick;
     draw() wird uebergeben, damit das Overlay nach dem Rechnen erscheint. */
  if (typeof elVerdrahte === "function") elVerdrahte(item, chart, draw);
}

/* Sprungleiste. Die Abschnitte liest sie aus den Ueberschriften. */
const NAV_KURZ = { "Einstiegs- & Ausstiegszonen": "Zonen", "Bewertung in zwei Dimensionen": "Scores", "Analyse-Cockpit": "Risiko & Faktoren",
  "Elliott-Wellen bestimmen": "Elliott", "So liest du diese Seite": null };
function detailNav() {
  const nav = panel.querySelector(".p-nav"), ziele = [];
  panel.querySelectorAll(".p-in h3").forEach(h => {
    const t = (h.firstChild && h.firstChild.textContent || "").trim();
    const kurz = t in NAV_KURZ ? NAV_KURZ[t] : t;
    if (!kurz) return;
    const b = el("button", "", esc(kurz));
    b.onclick = () => panel.scrollTo({ top: h.getBoundingClientRect().top - panel.getBoundingClientRect().top + panel.scrollTop - nav.offsetHeight - 14, behavior: "smooth" });
    nav.append(b); ziele.push([h, b]);
  });
  panel.onscroll = () => {
    if (!nav.isConnected) { panel.onscroll = null; return; }
    let da = ziele[0];
    for (const z of ziele) if (z[0].getBoundingClientRect().top < nav.getBoundingClientRect().bottom + 40) da = z;
    for (const z of ziele) z[1].classList.toggle("on", z === da);
  };
  panel.scrollTop = 0; panel.onscroll();
}

/* Zonen-Band (Signaturelement) */
function buildZoneBand(a, cur) {
  const z = a.zones;
  /* Ohne belastbares Ziel fehlt nur der Zielbereich; erfunden wird keiner. */
  const ziel = z.t1 != null;
  const lo = z.stop * 0.985, hi = Math.max(z.t2 ?? z.t1 ?? 0, z.entryHigh, a.price) * 1.015;
  const pos = v => clamp((v - lo) / (hi - lo) * 100, 0, 100);
  const f = v => moneyNum(v, cur, v < 20 ? 2 : v < 200 ? 1 : 0);
  const seg = (x1, x2, color, op) => `<div class="zb-seg" style="left:${pos(x1)}%;width:${pos(x2)-pos(x1)}%;background:${color};opacity:${op}"></div>`;
  return `<div class="zb">
    <div class="zb-track">
      ${seg(lo, z.stop, "var(--down)", .55)}
      ${seg(z.entryLow, z.entryHigh, "var(--accent)", .8)}
      ${ziel ? seg(z.t1, hi, "var(--up)", .45) : ""}
    </div>
    <div class="zb-mark" style="left:${pos(z.stop)}%;background:var(--down)"></div>
    <div class="zb-mark zb-price-mark" style="left:${pos(a.price)}%"></div>
    ${ziel ? `<div class="zb-mark" style="left:${pos(z.t1)}%;background:var(--up)"></div>` : ""}
    <div class="zb-lab top" style="left:${pos(z.stop)}%">Stop<b>${f(z.stop)}</b></div>
    <div class="zb-lab bot" style="left:${pos((z.entryLow+z.entryHigh)/2)}%">Einstiegszone<b>${f(z.entryLow)}–${f(z.entryHigh)}</b></div>
    <div class="zb-lab top" style="left:${pos(a.price)}%">Kurs<b>${f(a.price)}</b></div>
    ${ziel ? `<div class="zb-lab bot" style="left:${pos(z.t1)}%">Ziel 1<b>${f(z.t1)}</b></div>` : ""}
    ${z.t2 != null ? `<div class="zb-lab top" style="left:${pos(z.t2)}%">Ziel 2<b>${f(z.t2)}</b></div>` : ""}
  </div>
  <div class="zb-legend">
    <span><i style="background:var(--down);opacity:.55"></i>unter Stop</span>
    <span><i style="background:var(--accent)"></i>Einstiegszone${infoIcon("einstiegszone")}</span>
    ${ziel ? `<span><i style="background:var(--up);opacity:.45"></i>Zielbereich${infoIcon("ziel")}</span>` : ""}
  </div>${ziel ? "" : `<div class="zb-leer">Über dem Kurs liegt derzeit kein Widerstand, der weiter als
      eine Tagesspanne entfernt ist. Deshalb gibt es hier kein Ziel.</div>`}`;
}

/** Tage ohne Kursaenderung im letzten Jahr: {tage, von, anteil}, null unter 60 Tagen. */
function stilleTage(chart) {
  const c = chart.c.slice(-(kerzenJahr(chart) + 1)), von = c.length - 1;
  if (von < 60) return null;
  let tage = 0;
  for (let i = 1; i <= von; i++) if (c[i] === c[i - 1]) tage++;
  return { tage, von, anteil: tage / von };
}
function stilleTageHinweis(chart) {
  const s = stilleTage(chart);
  if (!s || s.anteil < AK_CONFIG.handel.seltenAb) return "";
  return `<div class="notice"><b>Selten gehandelt.</b> An ${s.tage} der letzten ${s.von} Handelstage hat sich der Kurs nicht bewegt. Der angezeigte Kurs kann deshalb alt sein, und zwischen Kauf- und Verkaufspreis liegt oft ein großer Abstand. Stop und Zonen lassen sich dann womöglich nicht zu diesen Preisen ausführen.${infoIcon("selten")}</div>`;
}

/* Chart */
let themaMalen = null;                   // zeichnet den offenen Kursverlauf neu
function drawChart(chart, a, days, mode = "candle") {
  const n = chart.c.length, from = Math.max(0, n - days);
  const cv = $("#cv");
  if (chartObj) chartObj.destroy();

  const f = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const gd = f("--muted"), grid = f("--surface2"), axis = f("--faint");
  const tooltip = { backgroundColor: f("--surface2"), borderColor: f("--line"), borderWidth: 1,
                    titleColor: f("--ink"), bodyColor: f("--muted") };

  /* Kerzenmodus: echtes OHLC je Handelstag. Financial-Erweiterung + Zeitachse. */
  if (mode === "candle" && chart.o && chart.o.length) {
    const ohlc = [];
    for (let i = from; i < n; i++) {
      ohlc.push({ x: chart.t[i], o: chart.o[i], h: chart.h[i], l: chart.l[i], c: chart.c[i] });
    }
    const smaPoints = w => {
      const pts = [];
      for (let i = from; i < n; i++) {
        pts.push({ x: chart.t[i], y: i + 1 >= w ? sma(chart.c.slice(0, i + 1), w) : null });
      }
      return pts;
    };
    chartObj = new Chart(cv, {
      /* Der Typ MUSS hier stehen, nicht nur am Datensatz. Steht er allein am
         Datensatz, greift die Zerlegung der Financial-Erweiterung nicht: Chart.js
         parst dann nur x und setzt y auf null. Die Y-Skala faellt mangels Werten
         auf 0 bis 1 zurueck, jeder Kurs landet weit ausserhalb - gezeichnet wurde
         auf Position -32768, also unsichtbar. Die Kerzen waren die ganze Zeit da,
         nur nicht im Bild. Zusaetzliche Linien-Datensaetze (GD 50/200) vertragen
         sich damit, sie tragen ihren eigenen Typ. */
      type: "candlestick",
      data: { datasets: [
        { label: "Kurs", data: ohlc,
          color: { up: f("--up"), down: f("--down"), unchanged: gd },
          borderColor: { up: f("--up"), down: f("--down"), unchanged: gd },
          backgroundColors: { up: f("--up"), down: f("--down"), unchanged: gd }, borderColors: { up: f("--up"), down: f("--down"), unchanged: gd } },
        { type: "line", label: "GD 50", data: smaPoints(50), borderColor: f("--warn"),
          borderWidth: 1.2, pointRadius: 0, borderDash: [5, 4], spanGaps: true },
        { type: "line", label: "GD 200", data: smaPoints(200), borderColor: f("--info"),
          borderWidth: 1.2, pointRadius: 0, borderDash: [2, 3], spanGaps: true },
      ]},
      options: {
        responsive: true, maintainAspectRatio: false, animation: false,
        interaction: { mode: "index", intersect: false },
        plugins: { legend: { labels: { color: gd, boxWidth: 18, font: { family: "Archivo, system-ui, sans-serif", size: 11 } } },
          tooltip: { ...tooltip, callbacks: {
            /* Die Erweiterung liefert "O: 215.53 H: ..." im englischen
               Zahlenformat. In einer sonst durchgehend deutschen Oberflaeche
               liest sich das als Tausendertrennung falsch. */
            title: p => p.length
              ? new Date(p[0].parsed.x).toLocaleDateString("de-DE",
                  { day: "2-digit", month: "long", year: "numeric" })
              : "",
            label: p => {
              const d = p.parsed;
              if (d == null || d.o == null) return "";
              const w = (chart.meta && chart.meta.currency) || "";
              const z = v => money(v, w, 2);
              return [`Eröffnung ${z(d.o)}`, `Hoch ${z(d.h)}`,
                      `Tief ${z(d.l)}`, `Schluss ${z(d.c)}`];
            },
          } },
        },
        scales: {
          x: { type: "time", time: { unit: days > 300 ? "month" : "week" },
               ticks: { color: axis, maxTicksLimit: 8, font: { family: "Archivo, system-ui, sans-serif", size: 10 } },
               grid: { display: false } },
          y: { ticks: { color: axis, font: { family: "Archivo, system-ui, sans-serif", size: 10 } },
               grid: { color: grid } },
        },
      },
    });
    return;
  }

  /* Linienmodus (unverändert): Schlusskurs plus gleitende Durchschnitte. */
  const labels = chart.t.slice(from).map(t => new Date(t).toLocaleDateString("de-DE", { month: "short", year: "2-digit" }));
  const smaSeries = w => chart.c.map((_, i) => i + 1 >= w ? sma(chart.c.slice(0, i + 1), w) : null).slice(from);
  chartObj = new Chart(cv, {
    type: "line",
    data: { labels, datasets: [
      { label: "Kurs", data: chart.c.slice(from), borderColor: f("--ink"), borderWidth: 1.7, pointRadius: 0, tension: .15 },
      { label: "GD 50", data: smaSeries(50), borderColor: f("--accent"), borderWidth: 1.2, pointRadius: 0, borderDash: [5, 4] },
      { label: "GD 200", data: smaSeries(200), borderColor: f("--warn"), borderWidth: 1.2, pointRadius: 0, borderDash: [2, 3] },
    ]},
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      interaction: { mode: "index", intersect: false },
      plugins: { legend: { labels: { color: gd, boxWidth: 18, font: { family: "Archivo, system-ui, sans-serif", size: 11 } } },
        tooltip },
      scales: {
        x: { ticks: { color: axis, maxTicksLimit: 8, font: { family: "Archivo, system-ui, sans-serif", size: 10 } }, grid: { display: false } },
        y: { ticks: { color: axis, font: { family: "Archivo, system-ui, sans-serif", size: 10 } }, grid: { color: grid } },
      },
    },
  });
}


/* ===== Analyse-Dossier – Modul ===== */
/* =====================================================================
   ANALYSE-DOSSIER  ·  16-Phasen-Struktur nach institutionellem Vorbild
   Herkunft jeder Sektion transparent gekennzeichnet:
     [GERECHNET]  aus echter Kurs-/Kennzahlenbasis berechnet
     [ABGERUFEN]  live von der Datenquelle geholt
     [EINSCHÄTZUNG] qualitatives Urteil – bewusst nicht automatisch ausgefüllt
   ===================================================================== */

/* ---------- Rechenkerne (referenzgetestet) ---------- */
function dsReturns(c){const r=[];for(let i=1;i<c.length;i++)r.push(c[i]/c[i-1]-1);return r;}
const dsMean=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:0;
const dsStd=a=>{if(a.length<2)return 0;const m=dsMean(a);return Math.sqrt(a.reduce((s,x)=>s+(x-m)**2,0)/(a.length-1));};
function dsEma(arr,n){const k=2/(n+1);let e=arr[0];const out=[e];for(let i=1;i<arr.length;i++){e=arr[i]*k+e*(1-k);out.push(e);}return out;}
function dsMacd(c){if(c.length<35)return null;const e12=dsEma(c,12),e26=dsEma(c,26);const line=c.map((_,i)=>e12[i]-e26[i]);const sig=dsEma(line,9);return{line:line.at(-1),signal:sig.at(-1),hist:line.at(-1)-sig.at(-1)};}
function dsAtr(h,l,c,n=14){if(c.length<n+1)return null;const tr=[];for(let i=1;i<c.length;i++)tr.push(Math.max(h[i]-l[i],Math.abs(h[i]-c[i-1]),Math.abs(l[i]-c[i-1])));return dsMean(tr.slice(-n));}
function dsBoll(c,n=20){if(c.length<n)return null;const s=c.slice(-n);const m=dsMean(s);
  /* Bollinger teilt durch n, nicht durch n - 1: Das Band beschreibt genau diese 20 Tage. */
  const sd=Math.sqrt(dsMean(s.map(x=>(x-m)**2)));return{mid:m,up:m+2*sd,low:m-2*sd,pctB:sd>0?(c.at(-1)-(m-2*sd))/(4*sd):.5};}

/* Risikomasse auf bereinigten Kursen. Beta und Korrelation kommen NICHT von
   hier, sondern aus dem Cockpit (Monatsrenditen, fuenf Jahre, Heimatindex) -
   hier stand ein zweites Beta aus Tagesrenditen, deren Tage nur nach Anzahl und
   nicht nach Datum zusammengelegt waren. */
function dsRisk(chart,rf,capm,korr){
  const kurse=chart.a||chart.c, rets=dsReturns(kurse), A=kerzenJahr(chart);
  if(rets.length<60)return null;
  const mu=dsMean(rets)*A, vol=dsStd(rets)*Math.sqrt(A);
  const sharpe=vol>0?(mu-rf)/vol:null;
  const tgt=rf/A;
  const dsd=Math.sqrt(rets.map(r=>Math.min(0,r-tgt)**2).reduce((a,b)=>a+b,0)/rets.length)*Math.sqrt(A);
  const sortino=dsd>0?(mu-rf)/dsd:null;
  let peak=kurse[0],maxDD=0;for(const p of kurse){if(p>peak)peak=p;const d=p/peak-1;if(d<maxDD)maxDD=d;}
  /* Die schlechtesten fuenf Prozent der Tage: VaR ist der mildeste davon, CVaR
     ihr Mittel. */
  const sorted=[...rets].sort((a,b)=>a-b), k=Math.max(1,Math.ceil(0.05*sorted.length));
  return{annReturn:mu,vol,sharpe,sortino,maxDD,var95:sorted[k-1],cvar95:dsMean(sorted.slice(0,k)),
         beta:capm&&!capm.grund?capm.beta:null,corr:korr??null,rf,jahre:rets.length/A};
}

/* ---------- Faktor-Scores (0..100, relativ) ---------- */
function dsFactors(chart,fund,risk,deep){
  /* Dieselben Fenster wie im Cockpit: ohne den juengsten Monat. */
  const c=chart.a||chart.c, d=kerzenJahr(chart)/12;
  const r126=cpFensterRendite(c,6,1,d), r252=cpFensterRendite(c,12,1,d);
  const f={};
  // Value: je niedriger Bewertung, desto besser
  const valBits=[];
  if(fund){
    if(fund.forwardPE>0)valBits.push(100-lin(fund.forwardPE,9,48));
    if(fund.peg>0)valBits.push(100-lin(fund.peg,0.8,3));
    if(fund.priceToSales>0)valBits.push(100-lin(fund.priceToSales,1,10));
  }
  if(deep){
    const pb=deep.priceToBook, ev=deep.evEbitda, ps=deep.priceToSales;
    if(pb>0)valBits.push(100-lin(pb,1,8));
    if(ev>0)valBits.push(100-lin(ev,6,28));
    if(ps>0&&!(fund&&fund.priceToSales>0))valBits.push(100-lin(ps,1,10));
  }
  f.Value=valBits.length?Math.round(dsMean(valBits)):null;
  // Quality
  const qBits=[];
  if(fund){
    if(fund.roe!=null)qBits.push(lin(fund.roe,0,0.30));
    if(fund.opMargin!=null)qBits.push(lin(fund.opMargin,0,0.30));
    if(fund.debtToEquity!=null&&!fund.finanz)qBits.push(100-lin(fund.debtToEquity,20,250));
  }
  f.Quality=qBits.length?Math.round(dsMean(qBits)):null;
  // Momentum
  const mBits=[];
  if(r126!=null)mBits.push(lin(r126,-0.25,0.35));
  if(r252!=null)mBits.push(lin(r252,-0.35,0.55));
  f.Momentum=mBits.length?Math.round(dsMean(mBits)):null;
  // Growth
  f.Growth=fund&&fund.revGrowth!=null?Math.round(lin(fund.revGrowth,-0.05,0.25)):null;
  // Profitability
  f.Profitabilität=fund&&fund.profitMargin!=null?Math.round(lin(fund.profitMargin,0,0.25)):null;
  // Low Volatility (niedrige Vola = hoher Score)
  f["Low Vola"]=risk&&risk.vol!=null?Math.round(100-lin(risk.vol,0.12,0.55)):null;
  return f;
}

/* ---------- Erweiterte Daten fuers Dossier ----------
   Frueher kamen sie aus Yahoos quoteSummary mit neun Modulen. Der Weg ist seit
   der Crumb-Pflicht tot: Ueber einen CORS-Zwischenweg antwortet er ausnahmslos
   "Invalid Crumb". Er lieferte also nichts, blockierte aber beim Oeffnen eines
   Dossiers zwei Hosts mal fuenf Zwischenwege lang. Die Kennzahlen stehen
   ohnehin in derselben Quelle, aus der auch die Bewertung stammt - von dort
   werden sie jetzt uebernommen. Was es dort nicht gibt (Analystenzahl,
   Empfehlungsverlauf, Insiderkaeufe, Termin der naechsten Zahlen), bleibt leer
   und wird im Dossier als "nicht verfuegbar" gekennzeichnet - so, wie es die
   uebrigen Abschnitte auch handhaben. */
async function dsLoadDeep(symbol){
  const key="deep2."+symbol;
  const cached=Cache.get(key,6*60*60*1000);
  if(cached)return cached==="none"?null:cached;

  let m=null;
  try{
    const e=Fundamentals.get(symbol);
    m=(e&&e.markt)||await loadFundamentals(symbol,(await loadChart(symbol)).meta.currency);
  }catch(err){ m=null; }
  if(!m){ Cache.set(key,"none"); return null; }

  const z=v=>(typeof v==="number"&&isFinite(v))?v:null;
  const out={
    priceToBook:z(m.pbRatio), evEbitda:z(m.evEbitda), evSales:z(m.evSales),
    priceToSales:z(m.psRatio), pegForward:z(m.peg),
    targetLow:null, targetMean:z(m.targetMean), targetHigh:null,
    recKey:m.recommendation?String(m.recommendation).toLowerCase().replace(/\s+/g,"_"):null,
    numAnalysts:null, recTrend:null,
    instHold:z(m.institutionenAnteil)??z(m.instHold),
    insiderHold:z(m.insiderAnteil)??z(m.insiderHold),
    insiderNet:null, epsFwd:null,
    quelle:m.source||m.quelle||"–",
  };
  Cache.set(key,out);
  return out;
}
async function dsLoadNews(symbol){
  const key="news."+symbol;
  const cached=Cache.get(key,60*60*1000);
  if(cached)return cached;
  try{
    const url=`https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(symbol)}&newsCount=6&quotesCount=0&enableFuzzyQuery=false`;
    const data=await fetchJson(url,d=>d&&Array.isArray(d.news),9000);
    const out=data.news.slice(0,6).map(n=>({title:n.title,pub:n.publisher,link:n.link,ts:n.providerPublishTime}));
    Cache.set(key,out);return out;
  }catch(e){return [];}
}

/* ---------- Herkunfts-Badge ---------- */
function dsBadge(kind){
  const map={calc:["GERECHNET","dsb-calc"],fetch:["ABGERUFEN","dsb-fetch"],judge:["DEINE EINSCHÄTZUNG","dsb-judge"],partial:["TEILWEISE · DATEN FEHLEN","dsb-part"]};
  const[t,cls]=map[kind]||map.judge;return `<span class="dsb ${cls}">${t}</span>`;
}
function dsRow(label,val,note){return `<div class="dsr"><span>${label}${infoFuer(label)}</span><b>${val}</b>${note?`<i>${note}</i>`:""}</div>`;}
function dsInterpret(cond,pos,neg,neutral){return cond==null?(neutral||"–"):cond?pos:neg;}

/* ---------- Dossier zusammenbauen ---------- */
function buildDossier(item,chart,fund,a,deep,news,cp,demo,scores){
  const cur=chart.meta.currency||"";
  const risk=dsRisk(chart,cp.rfMittel??cp.rf.wert,cp.capm,cp.korr);
  const fac=dsFactors(chart,fund,risk,deep);
  const price=a.price;
  const fN=(v,d)=>fmtNum(v,null,d);
  const money2=(v,d)=>money(v,cur,d);
  const P=v=>fmtPct(v);
  const Pu=v=>fmtPct(v,false);

  const naFetch=demo?`<p class="dsna">Live-Abruf im Vorschaumodus deaktiviert – in der echten Version erscheinen hier abgerufene Marktdaten.</p>`
                    :`<p class="dsna">Für diesen Titel über die freien Datenwege gerade nicht abrufbar.</p>`;

  /* Konsens-Balken */
  let consensus="";
  if(deep&&deep.recTrend&&(deep.recTrend.buy+deep.recTrend.hold+deep.recTrend.sell)>0){
    const t=deep.recTrend,sum=t.buy+t.hold+t.sell;
    consensus=`<div class="dscons"><div class="dscons-bar">
      <span style="width:${t.buy/sum*100}%;background:var(--up)"></span>
      <span style="width:${t.hold/sum*100}%;background:var(--warn)"></span>
      <span style="width:${t.sell/sum*100}%;background:var(--down)"></span></div>
      <div class="dscons-lab"><span>${t.buy}× Kaufen</span><span>${t.hold}× Halten</span><span>${t.sell}× Verkaufen</span></div></div>`;
  }

  /* Szenario-Anker aus Analystenspanne */
  let scenario=`${naFetch}`;
  if(deep&&deep.targetMean){
    const up=v=>v?P(v/price-1):"–";
    /* Tiefst- und Hoechstziel liefert die heutige Quelle nicht. Leere Zeilen
       anzuzeigen taeuscht eine Spanne vor, die nicht vorliegt - deshalb nur,
       was wirklich da ist. */
    const zeile=(name,v,basis)=>v?`<tr><td>${name}</td><td>${money2(v)}</td>
      <td class="${chgCls(v/price-1)}">${up(v)}</td><td>${basis}</td></tr>`:"";
    scenario=`<table class="dstab"><tr><th>Szenario</th><th>Ankerkurs</th><th>Abstand</th><th>Basis</th></tr>
      ${zeile("Bear",deep.targetLow,"Analysten-Tiefstziel")}
      ${zeile("Base",deep.targetMean,"Analysten-Durchschnittsziel")}
      ${zeile("Bull",deep.targetHigh,"Analysten-Höchstziel")}</table>
      <p class="dshint">${(deep.targetLow||deep.targetHigh)?"":"Nur das Durchschnittsziel liegt vor; Tiefst- und Höchstziel sind derzeit nicht abrufbar. "}Ankerpunkte aus dem Analystenkonsens ersetzen keine eigene Szenariorechnung – Eintrittswahrscheinlichkeiten und Begründungen trägst du selbst ein.</p>`;
  }

  /* Technik */
  const mac=dsMacd(chart.c),at=dsAtr(chart.h,chart.l,chart.c),bo=dsBoll(chart.c);

  const facRow=(k)=>`<div class="dsf"><span>${k}</span><div class="dsf-bar"><i style="width:${fac[k]??0}%;${fac[k]==null?'background:var(--faint)':''}"></i></div><b>${fac[k]??"n. v."}</b></div>`;

  /* Orientierungs-Score aus datengestützten Dimensionen */
  /* Jede Dimension zaehlt einmal. Zuvor standen Qualitaet und Profitabilitaet
     nebeneinander (beide messen Margen) und Momentum neben Timing (das zu 45
     Prozent aus Momentum besteht) - zwei Eigenschaften stellten vier von sieben
     Stimmen. */
  const mitte=(...x)=>{const v=x.filter(z=>z!=null);return v.length?dsMean(v):null;};
  const dims=[
    ["Wachstum",fac.Growth],["Bewertung",fac.Value],
    ["Qualität",mitte(fac.Quality,fac.Profitabilität)],
    ["Trend & Momentum",mitte(fac.Momentum,a.timing)],
    ["Ruhe (invers Vola)",fac["Low Vola"]]
  ].filter(d=>d[1]!=null);
  const orient=dims.length?Math.round(dsMean(dims.map(d=>d[1]))):null;

  return `
  <div class="ds-wrap">
    <div class="ds-head">
      <div>
        <div class="ds-kicker">Analyse-Dossier · 16 Phasen</div>
        <h1>${esc(item.n)}</h1>
        <div class="ds-sub"><span class="sg-sym">${esc(item.s)}</span> · ${esc(cur)} · Stand ${new Date(chart.t.at(-1)).toLocaleDateString("de-DE")}</div>
      </div>
      <div class="ds-actions">
        <button class="ds-print" onclick="window.print()">Drucken / als PDF</button>
        <button class="ds-back">Zurück</button>
      </div>
    </div>

    <div class="ds-legend">
      ${dsBadge("calc")} aus echten Daten berechnet &nbsp;·&nbsp;
      ${dsBadge("fetch")} live abgerufen &nbsp;·&nbsp;
      ${dsBadge("judge")} von dir zu beurteilen
    </div>

    <!-- 1 Executive Summary -->
    <section class="ds-sec"><h2>1 · Executive Summary ${dsBadge("calc")}</h2>
      <div class="ds-cards">
        <div class="ds-c"><span>Kurs</span><b>${money2(price)}</b></div>
        <div class="ds-c"><span>Timing-Score${infoFuer("Timing-Score")}</span><b>${a.timing??"–"}</b></div>
        <div class="ds-c"><span>Qualitäts-Score${infoFuer("Qualitäts-Score")}</span><b>${a.quality??"n. v."}</b></div>
        <div class="ds-c"><span>Sharpe (2 J)${infoFuer("Sharpe (2 J)")}</span><b>${risk&&risk.sharpe!=null?fN(risk.sharpe,2):"–"}</b></div>
        <div class="ds-c"><span>Max. Drawdown${infoFuer("Max. Drawdown")}</span><b class="neg">${risk?P(risk.maxDD):"–"}</b></div>
        <div class="ds-c"><span>Beta${infoFuer("Beta")}</span><b>${risk&&risk.beta!=null?fN(risk.beta,2):(fund&&fund.beta?fN(fund.beta,2):"–")}</b></div>
        <div class="ds-c"><span>Orientierungs-Score</span><b>${orient??"–"}<small>/100</small></b></div>
        <div class="ds-c"><span>Analystenkonsens${infoFuer("Analystenkonsens")}</span><b>${deep&&deep.recKey?esc(deep.recKey):"–"}</b></div>
      </div>
      <p class="dshint">Der Orientierungs-Score mittelt nur die datengestützten Dimensionen. Er ist ein Ausgangspunkt für dein Urteil – keine Kauf- oder Verkaufsempfehlung.</p>
    </section>

    <!-- 2 Investmentthese -->
    <section class="ds-sec"><h2>2 · Investmentthese ${dsBadge("judge")}</h2>
      <div class="ds-fill">
        <p><b>Warum könnte der Markt falsch liegen?</b> ${dsInterpret(fund&&fund.forwardPE!=null, `Aktuelle Bewertung (KGVe ${fund?fN(fund.forwardPE,1):'–'}) und Wachstum (${fund?P(fund.revGrowth):'–'}) als Ausgangspunkt – Bewertungslücke selbst begründen.`,"","Bewertungsdaten fehlen – These qualitativ formulieren.")}</p>
        <p><b>Katalysator?</b> ${Termine.zahlen(item.s)?`Nächste Quartalszahlen am ${Termine.zahlen(item.s)}.`:"Nächsten Auslöser (Zahlen, Produkt, Regulierung) selbst benennen."}</p>
        <p><b>Wann scheitert die These?</b> <span class="dsblank">zu beantworten</span></p>
        <p><b>Entscheidende Annahmen?</b> <span class="dsblank">zu beantworten</span></p>
      </div>
    </section>

    <!-- 3 Makro -->
    <section class="ds-sec"><h2>3 · Makroanalyse ${dsBadge("judge")}</h2>
      <p class="dsna">Makrodaten (Zinsen, Inflation, Zyklus) liegen außerhalb der Kursquelle. Betaewert ${risk&&risk.beta!=null?fN(risk.beta,2):"–"} zeigt die Marktsensitivität: ${dsInterpret(risk&&risk.beta!=null, risk&&risk.beta>1.1?"überdurchschnittlich zyklisch – makroabhängig.":"eher defensiv gegenüber dem Gesamtmarkt.","", "")}</p>
    </section>

    <!-- 4 Branche -->
    <section class="ds-sec"><h2>4 · Branchenanalyse ${dsBadge("partial")}</h2>
      <div class="ds-grid2">${dsRow("Sektor",esc(dt(item.sec||chStamm(item.s).sec)||"–"))}</div>
      <p class="dshint">TAM/SAM/SOM, Porter's Five Forces und Wettbewerbsposition erfordern qualitative Recherche – Sektorzuordnung als Startpunkt.</p>
    </section>

    <!-- 5 Unternehmensqualität -->
    <section class="ds-sec"><h2>5 · Unternehmensqualität ${dsBadge("calc")}</h2>
      <div class="ds-grid2">
        ${dsRow("Operative Marge",fund?Pu(fund.opMargin):"n. v.",dsInterpret(fund&&fund.opMargin!=null,fund&&fund.opMargin>0.15?"solide":"dünn","",""))}
        ${dsRow("Eigenkapitalrendite",fund?Pu(fund.roe):"n. v.",dsInterpret(fund&&fund.roe!=null,fund&&fund.roe>0.15?"stark":"schwach","",""))}
        ${dsRow("Nettomarge",fund?Pu(fund.profitMargin):"n. v.")}
        ${dsRow("Verschuldung (D/E)",fund&&fund.debtToEquity!=null?fN(fund.debtToEquity,0):"n. v.",dsInterpret(fund&&fund.debtToEquity!=null,fund&&fund.debtToEquity<100?"moderat":"hoch","",""))}
      </div>
      <p class="dshint">Managementqualität, Moat-Tiefe und Kapitalallokation ${dsBadge("judge")} – aus Geschäftsbericht und Historie selbst beurteilen.</p>
    </section>

    <!-- 6 Finanzanalyse -->
    <section class="ds-sec"><h2>6 · Finanzanalyse ${dsBadge("calc")}</h2>
      <div class="ds-grid2">
        ${dsRow("Umsatzwachstum",fund?P(fund.revGrowth):"n. v.")}
        ${dsRow("Free Cash Flow",fund?fmtBig(fund.fcf):"n. v.")}
        ${dsRow("FCF-Rendite",fund&&fund.fcf&&fund.marketCap?Pu(fund.fcf/fund.marketCap):"n. v.")}
        ${dsRow("Bruttomarge",fund&&fund.grossMargin!=null?Pu(fund.grossMargin):"n. v.")}
        ${dsRow("Dividendenrendite",fund?Pu(fund.divYield):"n. v.")}
        ${dsRow("Marktkapitalisierung",fund?moneyBig(fund.marketCap,cur):"n. v.")}
      </div>
      <p class="dshint">Mehrjährige Trends zeigen der Rundum-Blick und das Analyse-Cockpit. ROIC und Cash Conversion Cycle rechnet dieses Dossier nicht ${dsBadge("judge")}.</p>
    </section>

    <!-- 7 Bilanzqualität -->
    <section class="ds-sec"><h2>7 · Bilanzqualität ${scores && (scores.piotroski != null || scores.altmanZ != null) ? dsBadge("calc") : dsBadge("partial")}</h2>
      <div class="ds-grid2">
        ${dsRow("Verschuldung (D/E)", fund && fund.debtToEquity != null ? fN(fund.debtToEquity, 0) : "n. v.")}
        ${scores && scores.piotroski != null
          ? dsRow("Piotroski F-Score", scores.piotroski + " / " + scores.piotroskiMax,
                  scores.piotroski >= 7 ? "stark" : scores.piotroski >= 4 ? "solide" : "schwach")
          : ""}
        ${scores && scores.altmanZ != null
          ? dsRow("Altman Z-Score", fN(scores.altmanZ, 2),
                  scores.altmanZone === "sicher" ? "geringe Insolvenzgefahr"
                  : scores.altmanZone === "grau" ? "Graubereich" : "erhöhtes Risiko")
          : ""}
      </div>
      ${scores && scores.piotroskiListe
        ? `<table class="ds-piot">
             <tr><th></th><th>Kriterium</th><th>Vorjahr → aktuell</th><th></th></tr>
             ${scores.piotroskiListe.map(k => `<tr class="${k.erfuellt === null ? "offen" : k.erfuellt ? "ja" : "nein"}">
               <td class="p-nr">${k.nr}</td>
               <td>${esc(k.name)}</td>
               <td class="p-wert">${k.wert ? esc(k.wert) : "–"}</td>
               <td class="p-hak">${k.erfuellt === null ? "?" : k.erfuellt ? "✓" : "✕"}</td>
             </tr>`).join("")}
           </table>` : ""}
      ${scores && (scores.piotroski != null || scores.altmanZ != null)
        ? `<p class="dshint">Berechnet aus Bilanzdaten (${esc(scores.source)}) ${dsBadge("calc")}.
           ${scores.altmanFormel ? "Altman nach " + esc(scores.altmanFormel) + ". " : ""}${scores.altmanKursgetrieben ? "Mehr als die Hälfte des Werts stammt aus dem Börsenwert – der Z-Score misst hier vor allem die hohe Bewertung. " : ""}
           ${scores.piotroskiMax < 9 ? "Piotroski aus " + scores.piotroskiMax + " von 9 Kriterien – die übrigen trägt die Datenlage nicht; sie zählen weder als erfüllt noch als verfehlt. " : ""}
           Die Rendite bezieht sich auf die Bilanzsumme zu Jahresbeginn, die Verschuldung auf die mittlere, wie bei Piotroski (2000).
           Für Banken und Versicherungen ist der F-Score nicht gedacht – ihre Bilanzstruktur macht
           Current Ratio und Kapitalumschlag unvergleichbar.
           Beneish M-Score erfordert weitere Detailposten und bleibt offen ${dsBadge("judge")}.</p>`
        : `<p class="dsna">Piotroski F-Score, Altman Z-Score und Beneish M-Score erfordern Mehrjahres-Bilanzen. Für diesen Titel liegen aktuell keine Bilanzdaten vor – Felder bewusst offen statt mit Schätzwerten gefüllt.</p>`}
    </section>

    <!-- 8 Bewertung -->
    <section class="ds-sec"><h2>8 · Bewertungsanalyse ${dsBadge("calc")} ${dsBadge("fetch")}</h2>
      <div class="ds-grid2">
        ${dsRow("KGV (erwartet)",fund&&fund.forwardPE?fN(fund.forwardPE,1):"n. v.")}
        ${dsRow("KGV (aktuell)",fund&&fund.trailingPE?fN(fund.trailingPE,1):"n. v.")}
        ${dsRow("PEG",fund&&fund.peg?fN(fund.peg,2):(deep&&deep.pegForward?fN(deep.pegForward,2):"n. v."))}
        ${dsRow("EV/EBITDA",deep&&deep.evEbitda?fN(deep.evEbitda,1):"n. v.")}
        ${dsRow("KUV",deep&&deep.priceToSales?fN(deep.priceToSales,1):"n. v.")}
        ${dsRow("KBV",deep&&deep.priceToBook?fN(deep.priceToBook,1):"n. v.")}
        ${dsRow("Analysten-Kursziel Ø",deep&&deep.targetMean?money2(deep.targetMean):"n. v.",deep&&deep.targetMean?P(deep.targetMean/price-1)+" Abstand":"")}
      </div>
      ${scores && scores.dcf && !scores.dcf.grund
        ? `<div class="ds-grid2">
            ${dsRow("DCF-Modellwert", money2(price * (1 + scores.dcf.abstand)), P(scores.dcf.abstand) + " Abstand")}
            ${dsRow("Spanne bei ±1 Punkt WACC", (scores.dcf.tief == null ? "–" : P(scores.dcf.tief)) + " bis " + (scores.dcf.hoch == null ? "–" : P(scores.dcf.hoch)))}
            ${scores.dcf.wenigWachstum == null ? "" : dsRow("Spanne bei ±5 Punkten Wachstum", P(scores.dcf.wenigWachstum) + " bis " + P(scores.dcf.vielWachstum))}
            ${scores.dcf.imKurs == null ? "" : dsRow("Im Kurs enthaltenes Wachstum", Pu(scores.dcf.imKurs) + " pro Jahr", "zehn Jahre lang")}
          </div>
          ${scores.dcf.imKurs == null ? "" : `<p class="dshint">${esc(dcfImKursText(scores.dcf))} Vergleich: Chan, Karceski &amp; Lakonishok (2003), 1951–1998, nur Firmen, die die zehn Jahre überstanden haben.</p>`}
          <p class="dshint">Freier Cashflow (nach Investitionen) aus ${esc(scores.source)}, bewertet zum heutigen Tag; gesamte Schulden abzüglich Barmittel und Wertpapiere abgezogen.
           WACC ${Pu(scores.dcf.wacc)} aus ${Pu(scores.dcf.zins)} Zins und bereinigtem Beta ${fN(scores.dcf.beta, 2)}${scores.dcf.betaBegrenzt ? " (begrenzt)" : ""};
           Wachstum ${Pu(scores.dcf.g1)} in den Jahren 1–5, ${Pu(scores.dcf.g2)} bis Jahr 10, danach ${Pu(scores.dcf.gt)}.
           ${esc(scores.dcf.wachstumQuelle)} ${esc(dcfBasisText(scores.dcf))} Fünf Punkte Wachstum sind kein Extremfall: So weit lag diese Regel früher in der Hälfte der Fälle daneben. Es ist eine Modellrechnung, kein Kursziel.</p>`
        : `<p class="dshint">${scores && scores.dcf ? esc(scores.dcf.grund) : "Ein DCF verlangt mehrjährige Cashflow-Daten – für diesen Titel liegen keine vor."} Multiplikatoren dienen dem Vergleich mit Wettbewerbern und der eigenen Historie.</p>`}
    </section>

    <!-- 9 Quant-Faktoren -->
    <section class="ds-sec"><h2>9 · Quantitative Faktoren ${dsBadge("calc")}</h2>
      <div class="ds-factors">
        ${["Value","Quality","Momentum","Growth","Profitabilität","Low Vola"].map(facRow).join("")}
      </div>
      <p class="dshint">Relative Faktor-Ausprägungen (0–100) aus den verfügbaren Kennzahlen und der Kurshistorie.</p>
    </section>

    <!-- 10 Sentiment -->
    <section class="ds-sec"><h2>10 · Markt- &amp; Sentimentanalyse ${dsBadge("fetch")}</h2>
      ${deep?`${consensus}
        <div class="ds-grid2">
          ${dsRow("Analystenzahl",deep.numAnalysts??"–")}
          ${dsRow("Empfehlung",deep.recKey?esc(deep.recKey):"–")}
          ${dsRow("Institutioneller Besitz",deep.instHold!=null?Pu(deep.instHold):"–")}
          ${dsRow("Insider-Besitz",deep.insiderHold!=null?Pu(deep.insiderHold):"–")}
        </div>`:naFetch}
    </section>

    <!-- 11 Technik -->
    <section class="ds-sec"><h2>11 · Technische Analyse ${dsBadge("calc")}</h2>
      <div class="ds-grid2">
        ${dsRow("Trend",a.trendUp?"Aufwärts (über GD 200)":"Kein Aufwärtstrend")}
        ${dsRow("GD 50 / 200",fN(a.s50,1)+" / "+fN(a.s200,1))}
        ${dsRow("RSI (14)",a.rsi!=null?Math.round(a.rsi):"–",dsInterpret(a.rsi!=null,a.rsi>70?"überkauft":a.rsi<30?"überverkauft":"neutral","",""))}
        ${dsRow("MACD",mac?fN(mac.hist,2):"–",dsInterpret(mac,mac&&mac.hist>0?"bullish":"bearish","",""))}
        ${dsRow("ATR (14)",at?fN(at,2):"–","Schwankungsbreite")}
        ${dsRow("Bollinger %B",bo?fN(bo.pctB,2):"–",dsInterpret(bo,bo&&bo.pctB>1?"über oberem Band":bo&&bo.pctB<0?"unter unterem Band":"im Band","",""))}
        ${dsRow("52-W-Position",P(price/a.hi52-1)+" zum Hoch")}
      </div>
    </section>

    <!-- 12 Risiko -->
    <section class="ds-sec"><h2>12 · Risikoanalyse ${dsBadge("calc")}</h2>
      ${risk?`<div class="ds-grid2">
        ${dsRow("Volatilität (annual.)",Pu(risk.vol))}
        ${dsRow("Beta",risk.beta!=null?fN(risk.beta,2):"–")}
        ${dsRow("Korrelation z. Index",risk.corr!=null?fN(risk.corr,2):"–")}
        ${dsRow("Sharpe Ratio",risk.sharpe!=null?fN(risk.sharpe,2):"–",`bei rf ${Pu(risk.rf)}`)}
        ${dsRow("Sortino Ratio",risk.sortino!=null?fN(risk.sortino,2):"–")}
        ${dsRow("Max. Drawdown",P(risk.maxDD))}
        ${dsRow("Value at Risk 95% (1 T)",P(risk.var95))}
        ${dsRow("CVaR 95% (1 T)",P(risk.cvar95))}
      </div>
      <p class="dshint">Risikomaße aus 2 Jahren Tagesrenditen; Ausschüttungen eingerechnet. Abgezogen wird, was sicheres Geld in dieser Zeit brachte (${Pu(risk.rf)} p. a.). Beta und Korrelation aus Monatsrenditen über fünf Jahre gegen ${esc(cp.name)}.</p>`:`<p class="dsna">Zu wenige Kursdaten für Risikoberechnung.</p>`}
    </section>

    <!-- 13 Szenario -->
    <section class="ds-sec"><h2>13 · Szenarioanalyse ${dsBadge("fetch")} ${dsBadge("judge")}</h2>
      ${scenario}
    </section>

    <!-- 14 Katalysatoren -->
    <section class="ds-sec"><h2>14 · Katalysatoren ${dsBadge("fetch")}</h2>
      <div class="ds-grid2">
        ${dsRow("Nächste Quartalszahlen",Termine.zahlen(item.s)||"–")}
      </div>
      ${news&&news.length?`<div class="ds-news"><div class="ds-news-h">Aktuelle Schlagzeilen</div>
        ${news.map(n=>`<a class="ds-nitem" href="${esc(n.link)}" target="_blank" rel="noopener"><span>${esc(n.title)}</span><i>${esc(n.pub||"")}</i></a>`).join("")}</div>`:
        (demo?`<p class="dsna">Schlagzeilen erscheinen in der Live-Version.</p>`:"")}
      <p class="dshint">Weitere Auslöser (M&amp;A, Rückkäufe, Regulierung) nach Eintrittswahrscheinlichkeit selbst einordnen ${dsBadge("judge")}.</p>
    </section>

    <!-- 15 Devil's Advocate -->
    <section class="ds-sec"><h2>15 · Devil's Advocate ${dsBadge("judge")}</h2>
      <div class="ds-fill">
        <p><b>Warum könnte der Markt recht haben?</b> <span class="dsblank">zu beantworten</span></p>
        <p><b>Was spricht gegen das Investment?</b> ${risk&&risk.maxDD<-0.4?`Historischer Drawdown von ${P(risk.maxDD)} zeigt erhebliches Verlustpotenzial.`:'<span class="dsblank">zu beantworten</span>'}</p>
        <p><b>Fragilste Annahme?</b> <span class="dsblank">zu beantworten</span></p>
      </div>
    </section>

    <!-- 16 Entscheidungsmatrix -->
    <section class="ds-sec"><h2>16 · Entscheidungsmatrix ${dsBadge("calc")}</h2>
      <div class="ds-matrix">
        ${dims.map(d=>`<div class="dsf"><span>${d[0]}</span><div class="dsf-bar"><i style="width:${d[1]}%"></i></div><b>${Math.round(d[1]/10)}<small>/10</small></b></div>`).join("")}
      </div>
      <div class="ds-orient">Orientierungs-Score (Mittel der datengestützten Dimensionen): <b>${orient??"–"}/100</b></div>
      <p class="dshint">Diese Matrix fasst nur messbare Dimensionen zusammen. Die Gewichtung, die qualitativen Phasen (Makro, Branche, Management, These) und die finale Entscheidung liegen bei dir. <b>Dies ist keine Anlageberatung.</b></p>
    </section>

    <div class="ds-foot">Erstellt am ${new Date().toLocaleString("de-DE")} · Datenstand ${new Date(chart.t.at(-1)).toLocaleDateString("de-DE")} · Reines Analysewerkzeug, keine Anlageberatung. Kennzahlen können fehlerhaft oder verzögert sein.</div>
  </div>`;
}


/* Dossier öffnen (nutzt vorhandene Analyse, holt Zusatzdaten) */
async function openDossier(item){
  panel.scrollTop = 0;
  panel.innerHTML = `<div class="p-in"><div class="ds-loading"></div></div>`;
  try{
    const cached = analysisCache.get(item.s);
    let chart, fund, a;
    const da = cached && Date.now() - cached.t < 10 * 60 * 1000, st = stand(da ? 7 : 10);
    zeigeStand(panel.querySelector(".ds-loading"), st, "Dossier wird erstellt");
    if(da){ ({chart,fund,a} = cached); }
    else{
      chart = await st.folge(loadChart(item.s));
      const bench = await st.folge(loadBenchmark(chart.meta.currency));
      fund = await st.folge(loadFundamentals(item.s, chart.meta && chart.meta.currency).catch(()=>null));
      a = analyse(chart, fund, bench);
      analysisCache.set(item.s,{chart,fund,a,t:Date.now()});
    }
    const cp = await cpKurz(item, chart, st);
    const [deep, news] = await Promise.all([
      st.folge(dsLoadDeep(item.s).catch(()=>null)),
      st.folge(dsLoadNews(item.s).catch(()=>[])), Termine.load()
    ]);
    await st.folge(fxEnsure(chart.meta.currency));
    /* Bilanzkennzahlen aus der taeglich erzeugten Datei; Scores daraus rechnen */
    let scores = null;
    try {
      await Fundamentals.load();
      const raw = istAktie(chart) ? await rdBilanzEintrag(item, chart) : null;
      if (raw) scores = computeScores(raw, { rf: await cpRfBilanz(raw) });
    } catch (e) { scores = null; }
    const demo = (typeof IS_PREVIEW !== "undefined") && IS_PREVIEW;
    panel.innerHTML = `<div class="p-in">${buildDossier(item, chart, fund, a, deep, news, cp, demo, scores)}</div>`;
    panel.querySelector(".ds-back").onclick = () => openDetail(item);
  }catch(e){
    panel.innerHTML = `<div class="p-in"><div class="ds-loading">Dossier konnte nicht erstellt werden – Daten für <b>${esc(item.s)}</b> gerade nicht erreichbar.<br><br><button class="ds-back">Zurück</button></div></div>`;
    panel.querySelector(".ds-back").onclick = () => openDetail(item);
  }
}

/* ---------- Start ----------
   Wird erst nach dem Laden aller Skriptdateien ausgeführt, damit auch
   Funktionen aus depot.js sicher zur Verfügung stehen. */
document.addEventListener("DOMContentLoaded", () => {
  Cache.prune();
  initAnsicht();
  initInfo();
  initDB();
  initFx();
  renderFavs();
  initNews();
  initMover();
  initChancen();
  initNischen();
  if (window.akMelden) window.akOeffne = sym => { const f = Favs.list().find(x => x.s === sym); if (f) openDetail(f); };
  initSuche();
  if (typeof initDepot === "function") initDepot();
  initRefresh();
  tbBald();
});
