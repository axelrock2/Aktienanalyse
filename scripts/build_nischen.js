#!/usr/bin/env node
/* Rechnet den Rundum-Blick fuer alle Titel aus data/nischen.json vor und schreibt
   data/nischen_markt.json. Benutzt denselben Programmtext wie die Seite, damit
   Tabelle und Detailansicht nie verschieden rechnen.
   Aufruf:  node scripts/build_nischen.js */
"use strict";
const fs = require("fs"), path = require("path"), { seite } = require("./seite.js");
const WURZEL = path.join(__dirname, ".."), ZIEL = path.join(WURZEL, "data", "nischen_markt.json");
const schlaf = ms => new Promise(r => setTimeout(r, ms));
const lies = f => JSON.parse(fs.readFileSync(path.join(WURZEL, "data", f), "utf8"));

(async () => {
  const S = seite(true);
  const syms = [...new Set(lies("nischen.json").nischen.flatMap(n => n.titelliste.map(t => t.s)))];
  const branche = new Map(lies("tickers.json").map(r => [r[0], r[4]]));
  let alt = {}; try { alt = lies("nischen_markt.json").titel; } catch (e) {}
  const titel = {}; let fehler = 0, i = 0;
  const arbeite = async () => {
    while (i < syms.length) {
      const s = syms[i++];
      for (let v = 1; ; v++) {
        try {
          const item = { s, sec: branche.get(s) || "" }, e = await S.rdLade(item), c = await S.loadChart(s, "5y");
          titel[s] = { n: c.meta.longName || c.meta.shortName || s, sec: item.sec, typ: e.typ, stand: e.stand, gruppen: e.gruppen, kurz: e.kurz };
          break;
        } catch (err) {
          if (v < 3) { await schlaf(1500 * v); continue; }
          console.error(`  ${s}: ${err.message}`); fehler++;
          if (alt[s]) titel[s] = alt[s];
          break;
        }
      }
      await schlaf(150);
    }
  };
  await Promise.all([arbeite(), arbeite(), arbeite()]);
  if (fehler > syms.length / 3) { console.error(`${fehler} von ${syms.length} Titeln fehlen - alte Datei bleibt stehen.`); process.exit(1); }
  fs.writeFileSync(ZIEL, JSON.stringify({ stand: new Date().toISOString().slice(0, 10), titel }, (k, v) => typeof v === "number" ? Math.round(v * 1e4) / 1e4 : v));
  console.log(`${Object.keys(titel).length} von ${syms.length} Titeln, ${fehler} Fehler`);
})();
