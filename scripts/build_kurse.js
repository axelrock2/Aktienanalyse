#!/usr/bin/env node
"use strict";
/* =====================================================================
   Eigene Kursversorgung: je Titel eine Datei mit fuenf Jahren Tageskursen.

   Warum: Die Seite holt Kurse im Browser ueber kostenlose Zwischenwege. Die
   bremsen nach wenigen Abrufen. Mit diesen Dateien ist sie sofort da und fragt
   den Live-Kurs danach im Hintergrund an (KursDatei in app.js).

   Die Dateien kommen auf den Zweig "kurse", der bei jedem Lauf durch einen
   einzigen Commit ersetzt wird. Im Hauptzweig wuerde jeder Lauf die Geschichte
   vergroessern und die Seite neu bauen.

   Gelesen wird mit loadChart() der Seite selbst: dieselbe Behandlung von Luecken,
   dieselben Felder. Gerundet wird auf sieben gueltige Stellen.

   Aufruf:  node scripts/build_kurse.js ZIELORDNER
   Liegt im Zielordner ein frueherer Stand, bleiben Titel daraus stehen, die
   diesmal nicht erreichbar sind (hoechstens eine Woche).
   ===================================================================== */
const fs = require("fs"), path = require("path");
const HOECHSTENS_ALT = 7 * 864e5, ZUGLEICH = 3, PAUSE_MS = 150, VERSUCHE = 3;
const warte = ms => new Promise(r => setTimeout(r, ms));

const liesListe = f => fs.readFileSync(path.join(__dirname, f), "utf8").split("\n")
  .map(z => z.trim()).filter(z => z && !z.startsWith("#")).map(z => z.split(/\s+/)[0]);

/** Reihe -> kompakte Datei. Zeiten in Sekunden als Abstand zum Vortag. */
function packe(k, stand) {
  const z = v => Number(v.toPrecision(7)), meta = {};
  for (const [f, v] of Object.entries(k.meta)) if (["string", "number"].includes(typeof v)) meta[f] = v;
  const aus = { stand, meta, t: k.t.map((t, i) => (t - (i ? k.t[i - 1] : 0)) / 1000) };
  for (const f of ["c", "a", "o", "h", "l", "v"]) aus[f] = k[f].map(z);
  return aus;
}
/* "^TNX" und "EUR=X" vertragen sich schlecht mit Adressen. Dieselbe Regel steht in app.js. */
const dateiName = s => s.replace(/[^\w.-]/g, "_") + ".json";

async function lauf(ziel) {
  const S = require("./seite.js").seite(true), B = S.AK_CONFIG.benchmark;
  const titel = [...new Set([...liesListe("chancen_watchlist.txt"), ...liesListe("fundamentals_watchlist.txt"), ...liesListe("kurse_zusatz.txt"),
    ...Object.values(B.nachBoerse), B.standard, B.usa, S.AK_CONFIG.capm.rfSymbol])];
  fs.mkdirSync(ziel, { recursive: true });
  let alt = {};
  try { alt = JSON.parse(fs.readFileSync(path.join(ziel, "index.json"), "utf8")).titel; } catch (e) {}
  const neu = {}, fehler = [], waehrungen = new Set(["EUR"]);

  const hole = async s => {
    for (let v = 1; ; v++) {
      try {
        const k = await S.loadChart(s, "5y"), stand = Date.now();
        fs.writeFileSync(path.join(ziel, dateiName(s)), JSON.stringify(packe(k, stand)));
        neu[s] = stand;
        const w = S.fxBase(k.meta.currency); if (w && w !== "USD") waehrungen.add(w.toUpperCase());
        return;
      } catch (e) { if (v >= VERSUCHE) { fehler.push(`${s}: ${e.message}`); return; } await warte(1500 * v); }
    }
  };
  const alle = async liste => {
    const q = [...liste];
    await Promise.all(Array.from({ length: ZUGLEICH }, async () => { while (q.length) { await hole(q.shift()); await warte(PAUSE_MS); } }));
  };
  await alle(titel);
  const fx = [...waehrungen].map(w => w + "=X");
  await alle(fx);

  const soll = titel.length + fx.length, da = Object.keys(neu).length;
  console.log(`${da} von ${soll} Titeln geholt.`); fehler.forEach(f => console.log("  fehlt  " + f));
  /* Faellt die Quelle aus, bleibt der bisherige Stand unangetastet. */
  if (da < soll * 0.7) { console.error("Zu wenige Titel - nichts veroeffentlicht."); process.exit(1); }

  for (const [s, stand] of Object.entries(alt))
    if (!neu[s] && Date.now() - stand < HOECHSTENS_ALT && fs.existsSync(path.join(ziel, dateiName(s)))) neu[s] = stand;
  const behalten = new Set(Object.keys(neu).map(dateiName));
  for (const f of fs.readdirSync(ziel)) if (f.endsWith(".json") && f !== "index.json" && !behalten.has(f)) fs.unlinkSync(path.join(ziel, f));
  fs.writeFileSync(path.join(ziel, "index.json"), JSON.stringify({ stand: Date.now(), titel: neu }));
}

module.exports = { packe, dateiName };
if (require.main === module) {
  if (!process.argv[2]) { console.error("Aufruf: node scripts/build_kurse.js ZIELORDNER"); process.exit(1); }
  lauf(path.resolve(process.argv[2])).catch(e => { console.error(e); process.exit(1); });
}
