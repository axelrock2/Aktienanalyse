#!/usr/bin/env node
"use strict";
/* Laedt lange Tagesreihen fuer scripts/punkte_befund.js in einen Ordner ausserhalb des Projekts.
   Aufruf: node scripts/punkte_kurse.js <ordner> <liste.txt>      Wiederholbar: Vorhandenes bleibt. */
const fs = require("fs"), path = require("path");
const [, , ordner, liste] = process.argv, schlaf = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  fs.mkdirSync(ordner, { recursive: true });
  const L = [...new Set(fs.readFileSync(liste, "utf8").split("\n").map(z => z.trim()).filter(z => z && !z.startsWith("#")).map(z => z.split(/\s+/)[0]))];
  let i = 0, neu = 0, leer = 0; const ende = Date.now() + 100000;
  await Promise.all(Array.from({ length: 5 }, async () => {
    while (i < L.length && Date.now() < ende) {
      const s = L[i++], f = path.join(ordner, s.replace(/[^\w.-]/g, "_") + ".json");
      if (fs.existsSync(f)) continue;
      for (let v = 1; v <= 3; v++) try {
        const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(s)}?period1=1230768000&period2=${Math.floor(Date.now() / 1000)}&interval=1d`, { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(20000) });
        if (r.status === 404) { leer++; break; }
        if (!r.ok) throw new Error("HTTP " + r.status);
        const e = (await r.json()).chart.result[0], q = e.indicators.quote[0], a = e.indicators.adjclose[0].adjclose, k = { t: [], o: [], h: [], l: [], c: [], a: [] };
        (e.timestamp || []).forEach((t, j) => { const c = q.close[j]; if (!(c > 0)) return;
          const o = q.open[j] > 0 ? q.open[j] : c, oben = Math.max(o, c), unten = Math.min(o, c);
          /* Einzelne Fehlkurse: ein Hoch oder Tief weit ausserhalb von Eroeffnung und Schluss */
          k.t.push(Math.floor((t + (e.meta.gmtoffset || 0)) / 86400)); k.o.push(o); k.c.push(c); k.a.push(a[j] || c);
          k.h.push(q.high[j] >= oben && q.high[j] < oben * 1.5 ? q.high[j] : oben); k.l.push(q.low[j] <= unten && q.low[j] > unten / 1.5 ? q.low[j] : unten); });
        fs.writeFileSync(f, JSON.stringify(k)); neu++; break;
      } catch (x) { if (v === 3) { leer++; console.error(s, x.message); } else await schlaf(1500 * v); }
      await schlaf(80);
    }
  }));
  console.log(`${neu} neu, ${leer} ohne Kurse, ${L.length - i} noch offen`);
})();
