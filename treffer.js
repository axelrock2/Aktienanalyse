"use strict";
/* Trefferchance: In wie vielen von 100 aehnlichen Faellen kam Ziel 1 vor dem Stop?

   Haengt nur davon ab, wie weit Ziel und Stop vom Einstieg entfernt sind, gemessen in
   Tagesspannen (ATR), bei hoechstens 60 Sitzungen. Gelernt an 2011-2018, bestaetigt an
   2019-2026 und an Firmen ausserhalb der Liste: scripts/punkte_befund.js.
   Laeuft im Browser und in Node. */
const TREFFER = {
  /* 1, ln Ziel, ln Stop, ln² Ziel, ln Ziel · ln Stop, ln² Stop */
  b: [-0.0982, -0.1328, 0.6064, -0.519, 0.0822, 0.1588],
  /* Darin lagen 98 % der Faelle. Weiter draussen gilt der Rand. */
  ziel: [1.51, 10.02], stop: [1.61, 4.24],
};
function trefferMerkmale(ziel, stop) {
  const rand = (x, [u, o]) => Math.log(Math.min(o, Math.max(u, x))), z = rand(ziel, TREFFER.ziel), s = rand(stop, TREFFER.stop);
  return [1, z, s, z * z, z * s, s * s];
}
/** Plan: Einstieg, Stop und Ziel als Kurse, dazu die Tagesspanne. Ergebnis 0 bis 1 oder null. */
function trefferChance({ ein, stop, ziel, atr }) {
  if (!(atr > 0) || !(ziel > ein) || !(ein > stop)) return null;
  return 1 / (1 + Math.exp(-trefferMerkmale((ziel - ein) / atr, (ein - stop) / atr).reduce((s, x, i) => s + x * TREFFER.b[i], 0)));
}
if (typeof module !== "undefined") module.exports = { TREFFER, trefferMerkmale, trefferChance };
