/* Misst, wie weit man der Angabe "Alpha ist von null zu unterscheiden" trauen darf.

   1. Wie oft meldet die Formel ein Alpha, wo keines ist? Dafuer wird das Alpha
      jeder Aktie kuenstlich auf null gesetzt und die echte Schwankung in Bloecken
      neu gezogen (so bleiben unruhige Phasen beisammen).
   2. Haelt ein gesichertes Alpha in den naechsten fuenf Jahren?

   Grenze: nur Firmen der heutigen Watchlist. Verlierer fehlen, die Alphas "danach"
   sind dadurch zu hoch; aussagekraeftig ist nur der Vergleich zwischen den Gruppen.

   Aufruf (laedt rund 70 Monatsreihen von Yahoo, unter einer Minute):
     node scripts/alpha_befund.js [Ordner fuer die Kursdateien] */
const fs = require("fs"), path = require("path"), os = require("os");
const ORDNER = process.argv[2] || path.join(os.tmpdir(), "alpha_befund");
const lies = p => JSON.parse(fs.readFileSync(path.join(__dirname, "..", p), "utf8"));
const FENSTER = 60, ZIEHUNGEN = 150, BLOCK = 6;
const MODELLE = { "Index allein": ["MktRF"], "Carhart": ["MktRF", "SMB", "HML", "Mom"] };

let saat = 1;
const zufall = () => (saat = (saat * 16807) % 2147483647) / 2147483647;
const mittel = a => a.reduce((s, x) => s + x, 0) / a.length;
const median = a => [...a].sort((x, y) => x - y)[a.length >> 1];
const pz = x => ((x >= 0 ? "+" : "") + (x * 100).toFixed(1) + " %").padStart(8);

function inverse(A) {
  const k = A.length, M = A.map((z, i) => [...z, ...z.map((_, j) => +(i === j))]);
  for (let s = 0; s < k; s++) {
    let p = s; for (let z = s + 1; z < k; z++) if (Math.abs(M[z][s]) > Math.abs(M[p][s])) p = z;
    [M[s], M[p]] = [M[p], M[s]];
    const d = M[s][s]; for (let j = 0; j < 2 * k; j++) M[s][j] /= d;
    for (let z = 0; z < k; z++) if (z !== s) { const f = M[z][s]; for (let j = 0; j < 2 * k; j++) M[z][j] -= f * M[s][j]; }
  }
  return M.map(z => z.slice(k));
}

/* Drei Standardfehler fuer das Alpha: einfach; HC3 (ungleiche Schwankung);
   Newey & West 1987 mit vier Monaten (dazu zusammenhaengende Fehler). */
function alphaTest(y, X) {
  const n = y.length, k = X[0].length;
  const A = X[0].map((_, a) => X[0].map((_, b) => X.reduce((s, z) => s + z[a] * z[b], 0))), I = inverse(A);
  const xy = X[0].map((_, a) => X.reduce((s, z, i) => s + z[a] * y[i], 0));
  const b = I.map(z => z.reduce((s, v, j) => s + v * xy[j], 0));
  const e = y.map((v, i) => v - X[i].reduce((s, x, j) => s + x * b[j], 0));
  const g = X.map(z => I[0].reduce((s, v, j) => s + v * z[j], 0));               // Gewicht jedes Monats im Alpha
  const hebel = X.map(z => z.reduce((s, za, a) => s + za * I[a].reduce((q, v, j) => q + v * z[j], 0), 0));
  const einfach = Math.sqrt(e.reduce((s, v) => s + v * v, 0) / (n - k) * I[0][0]);
  const hc3 = Math.sqrt(e.reduce((s, v, i) => s + (g[i] * v / (1 - hebel[i])) ** 2, 0));
  const w = e.map((v, i) => g[i] * v);
  let nw = w.reduce((s, v) => s + v * v, 0);
  for (let l = 1; l <= 4; l++) for (let i = l; i < n; i++) nw += 2 * (1 - l / 5) * w[i] * w[i - l];
  return { b, e, alpha: b[0] * 12, se: einfach * 12, t: b[0] / einfach, tHc3: b[0] / hc3, tNw: b[0] / Math.sqrt(Math.max(1e-18, nw * n / (n - k))) };
}

async function kurse(s) {
  const p = path.join(ORDNER, s + ".json");
  if (!fs.existsSync(p)) {
    const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${s}?interval=1mo&period1=0&period2=${Math.floor(Date.now() / 1000)}&events=div%2Csplit`, { headers: { "User-Agent": "Mozilla/5.0" } });
    if (!r.ok) return null;
    fs.writeFileSync(p, await r.text());
  }
  const r = JSON.parse(fs.readFileSync(p, "utf8")).chart.result[0], a = r.indicators.adjclose[0].adjclose, m = new Map();
  r.timestamp.forEach((t, i) => { if (a[i]) m.set(new Date((t + 43200) * 1000).toISOString().slice(0, 7).replace("-", ""), a[i]); });
  return m;
}

(async () => {
  fs.mkdirSync(ORDNER, { recursive: true });
  const U = lies("data/faktoren.json").regionen.US, roh = lies("data/fundamentals.json");
  const titel = Object.keys(roh.tickers || roh.titel || roh.data).filter(s => /^[A-Z]+$/.test(s));
  const reihen = {}, schlange = [...titel];
  await Promise.all([1, 2, 3].map(async () => {
    while (schlange.length) {
      const s = schlange.shift(), m = await kurse(s).catch(() => null); if (!m) continue;
      reihen[s] = U.monate.map((x, i) => i && m.get(x) && m.get(U.monate[i - 1]) ? m.get(x) / m.get(U.monate[i - 1]) - 1 - U.rf[i] : null);
    }
  }));
  for (const [name, spalten] of Object.entries(MODELLE)) {
    const X = U.werte.map(z => [1, ...spalten.map(s => z[U.spalten.indexOf(s)])]);
    const treffer = { t: 0, tHc3: 0, tNw: 0, drei: 0 }; let zahl = 0;
    const paare = [];
    for (const [s, r] of Object.entries(reihen)) {
      const ab = r.lastIndexOf(null) + 1, y = r.slice(ab), x = X.slice(ab), N = y.length;
      if (N >= 180) {
        const g = alphaTest(y, x), ohne = x.map((z, i) => y[i] - g.b[0]);
        for (let d = 0; d < ZIEHUNGEN; d++) {
          const I = []; while (I.length < FENSTER) { const a = Math.floor(zufall() * N); let j = 0; do I.push((a + j++) % N); while (I.length < FENSTER && zufall() > 1 / BLOCK); }
          const q = alphaTest(I.map(i => ohne[i]), I.map(i => x[i]));
          zahl++; for (const f of ["t", "tHc3", "tNw"]) if (Math.abs(q[f]) > 2) treffer[f]++;
          if (Math.abs(q.t) > 3) treffer.drei++;
        }
      }
      for (let a = 0; a + 2 * FENSTER <= N; a += 12) {
        const f = v => alphaTest(y.slice(v, v + FENSTER), x.slice(v, v + FENSTER));
        paare.push({ s, vor: f(a), nach: f(a + FENSTER) });
      }
    }
    const anteil = v => (100 * v / zahl).toFixed(1) + " %";
    console.log(`\n${name}\n  Wahres Alpha null, ${zahl} Ziehungen. Trotzdem |t| > 2: einfach ${anteil(treffer.t)}, HC3 ${anteil(treffer.tHc3)}, Newey-West ${anteil(treffer.tNw)} (Soll 5 %); |t| > 3 einfach ${anteil(treffer.drei)}`);
    console.log(`  Typischer Standardfehler: ${(100 * median(paare.map(p => p.vor.se))).toFixed(1)} Punkte pro Jahr`);
    for (const [k, von, bis] of [["t unter 0", -99, 0], ["0 bis 1", 0, 1], ["1 bis 2", 1, 2], ["2 bis 3", 2, 3], ["ueber 3", 3, 99]]) {
      const G = paare.filter(p => p.vor.t >= von && p.vor.t < bis); if (!G.length) continue;
      console.log(`  ${k.padEnd(10)} ${String(G.length).padStart(3)} Faelle, ${String(new Set(G.map(p => p.s)).size).padStart(2)} Firmen: Alpha ${pz(mittel(G.map(p => p.vor.alpha)))}, fuenf Jahre danach ${pz(mittel(G.map(p => p.nach.alpha)))} (Median ${pz(median(G.map(p => p.nach.alpha)))}), wieder t > 2: ${(100 * G.filter(p => p.nach.t > 2).length / G.length).toFixed(0)} %`);
    }
  }
})();
