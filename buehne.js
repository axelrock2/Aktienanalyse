/* Die Buehne ganz oben: alle Favoriten auf einem gemeinsamen Horizont.
   Der Horizont ist der Kurs zu Beginn des Zeitraums. Darueber liegt Gewinn,
   darunter Verlust - wie im Kuenstlichen Horizont eines Cockpits. Gerechnet wird
   nur mit Kursen, die die Karten ohnehin schon geladen haben. */
"use strict";
const BH_ZEIT = { W: [7, "1 W", "seit einer Woche"], M: [30, "1 M", "seit einem Monat"], H: [182, "6 M", "seit sechs Monaten"], J: [365, "1 J", "seit einem Jahr"] };
const BH_MAX = 12;
const BH_ZAHL = ["null", "eins", "zwei", "drei", "vier", "fünf", "sechs", "sieben", "acht", "neun", "zehn", "elf", "zwölf"];
let bhWahl = "M", bhTimer = null, bhMasse = null;
try { const w = localStorage.getItem("ak.buehne"); if (BH_ZEIT[w]) bhWahl = w; } catch (e) {}

const bhKurz = n => { let s = String(n), v; do { v = s; s = s.replace(/[,\s]+(SE|AG|KGaA|Aktiengesellschaft|Inc\.?|Corporation|Corp\.?|Company|Co\.?|N\.V\.|plc|S\.?A\.?|Ltd\.?|Limited|\(publ\))$/i, ""); } while (s !== v); return s; };

/** Je Titel die Rendite seit Beginn des Zeitraums, samt Ausschuettungen.
    Bezug ist der letzte Schlusskurs VOR dem Beginn. */
function bhReihen(titel, tage, jetzt) {
  const ab = jetzt - tage * 864e5, aus = [];
  for (const { s, n, chart } of titel) {
    let i = chart.t.findIndex(t => t >= ab);
    if (i < 0) continue;
    if (i > 0) i--;
    const basis = chart.a[i];
    if (!(basis > 0)) continue;
    const p = []; for (let j = i; j < chart.t.length; j++) p.push([Math.max(chart.t[j], ab), chart.a[j] / basis - 1]);
    if (p.length > 1) aus.push({ s, n: bhKurz(n), p, r: p[p.length - 1][1] });
  }
  return aus;
}

const bhProzent = r => fmtPct(r).replace("-", "−");
/** Die Schlagzeile: erst die Aussage, dahinter leiser die Einzelheiten. */
function bhSatz(reihen, wann) {
  const n = reihen.length, plus = reihen.filter(x => x.r > 0).length, wort = k => BH_ZAHL[k] || String(k), gross = w => w[0].toUpperCase() + w.slice(1);
  if (!n) return ["", ""];
  if (n === 1) return [`${reihen[0].n} ${reihen[0].r > 0 ? "im Plus" : reihen[0].r < 0 ? "im Minus" : "unverändert"}.`, `${bhProzent(reihen[0].r)} ${wann}.`];
  const a = plus === n ? (n === 2 ? "Beide" : `Alle ${wort(n)}`) : plus === 0 ? `Keiner von ${wort(n)}` : `${plus === 1 ? "Einer" : gross(wort(plus))} von ${wort(n)}`;
  const s = [...reihen].sort((x, y) => y.r - x.r);
  return [`${a} im Plus.`, `Im Schnitt ${bhProzent(reihen.reduce((m, x) => m + x.r, 0) / n)} ${wann}. ${s[0].n} vorn, ${s[n - 1].n} hinten.`];
}

/** Beschriftungen am rechten Rand auseinanderschieben, ohne die Reihenfolge zu aendern. */
function bhPlaetze(ys, abstand, hoehe) {
  const o = ys.map((y, i) => [y, i]).sort((a, b) => a[0] - b[0]);
  for (let i = 0; i < o.length; i++) o[i][0] = Math.max(o[i][0], i ? o[i - 1][0] + abstand : abstand / 2);
  for (let i = o.length - 1, max = hoehe - abstand / 2; i >= 0; i--) { o[i][0] = Math.min(o[i][0], max); max = o[i][0] - abstand; }
  const aus = []; for (const [y, i] of o) aus[i] = y;
  return aus;
}

/** Solange noch kein Bild steht: Die Horizontlinie fuellt sich mit dem Fortschritt. */
function bhLaden(s) {
  if (bhMasse) return;
  const box = $("#buehne"), feld = $("#bh-feld");
  box.hidden = false;
  if (!feld.querySelector(".bh-lade")) feld.innerHTML = `<div class="bh-lade" role="progressbar" aria-label="Kurse werden geladen" aria-valuemin="0" aria-valuemax="100"><i></i></div>`;
  const b = feld.firstElementChild; b.setAttribute("aria-valuenow", s.prozent); b.firstElementChild.style.width = s.prozent + "%";
  bhText([standZahl(s), "Die Kurse deiner Favoriten werden geladen."]);
}

function bhZeichne(neu) {
  const box = $("#buehne"), alle = Favs.list().slice(0, BH_MAX);
  const titel = alle.map(f => ({ ...f, chart: (analysisCache.get(f.s) || {}).chart })).filter(f => f.chart);
  box.hidden = !alle.length;
  if (alle.length && !titel.length && favStand && favStand.aus) { $("#bh-feld").innerHTML = ""; bhMasse = null; bhText(["Gerade keine Kurse.", "Die freien Datenwege antworten nicht. Versuche es in ein paar Minuten noch einmal."]); }
  if (!alle.length || !titel.length) return;
  const [tage, , wann] = BH_ZEIT[bhWahl], jetzt = Date.now(), reihen = bhReihen(titel, tage, jetzt);
  if (!reihen.length) return;
  const feld = $("#bh-feld"), B = feld.clientWidth, H = feld.clientHeight;
  if (!B) return;                                        // Bereich gerade verborgen
  const schmal = B < 620, rand = schmal ? 126 : 212, breit = B - rand;
  const alleR = reihen.flatMap(x => x.p.map(p => p[1])), hoch = Math.max(0.01, ...alleR), tief = Math.min(-0.01, ...alleR);
  const luft = (hoch - tief) * 0.08, y = r => 6 + (hoch + luft - r) / (hoch - tief + 2 * luft) * (H - 12);
  const t0 = jetzt - tage * 864e5, t1 = Math.max(...reihen.map(x => x.p[x.p.length - 1][0])), x = t => (t - t0) / (t1 - t0) * breit;
  const rang = [...reihen].sort((a, b) => b.r - a.r), art = r => reihen.length < 2 ? (r.r >= 0 ? "vorn" : "hinten") : r === rang[0] ? "vorn" : r === rang[rang.length - 1] ? "hinten" : "";
  const h0 = y(0), boden = []; for (let k = 1; h0 + 5 * k ** 1.7 < H; k++) boden.push(`<path d="M0 ${(h0 + 5 * k ** 1.7).toFixed(1)}H${breit}"/>`);
  const ys = bhPlaetze(reihen.map(r => y(r.r)), schmal ? 20 : 22, H);
  feld.innerHTML = `<svg width="${B}" height="${H}" aria-hidden="true"><defs><linearGradient id="bh-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--ink)" stop-opacity="0"/><stop offset="1" stop-color="var(--ink)" stop-opacity=".07"/></linearGradient></defs>
    <rect width="${breit}" height="${h0.toFixed(1)}" fill="url(#bh-g)"/><g class="bh-boden">${boden.join("")}</g>
    <path class="bh-null" d="M0 ${h0.toFixed(1)}H${breit}"/>
    ${reihen.map((r, i) => `<path class="bh-linie ${art(r)}${neu ? " neu" : ""}" data-i="${i}" pathLength="1" d="M${r.p.map(p => x(p[0]).toFixed(1) + " " + y(p[1]).toFixed(1)).join("L")}"/>`).join("")}
    <path class="bh-zeiger" d="M0 0V${H}"/></svg>
    ${reihen.map((r, i) => `<button class="bh-name ${art(r)}" data-i="${i}" style="left:${breit + 12}px;top:${ys[i].toFixed(1)}px"><span>${esc(schmal ? r.s.split(".")[0] : r.n)}</span><b>${bhProzent(r.r)}</b></button>`).join("")}
    <output class="bh-datum"></output>`;
  bhMasse = { reihen, breit, t0, t1, wann };
  bhText(bhSatz(reihen, wann));
  $("#bh-fuss").textContent = `Die waagerechte Linie ist der Kurs zu Beginn. Rendite samt Ausschüttungen, in der Währung der Börse.${Favs.list().length > BH_MAX ? ` Gezeigt werden die ersten ${BH_MAX} Favoriten.` : ""}`;
}
function bhText([laut, leise]) { $("#bh-laut").textContent = laut; $("#bh-leise").textContent = leise; }

/** Mit dem Finger oder der Maus in die Vergangenheit: Werte und Schlagzeile folgen. */
function bhZeige(ev) {
  const m = bhMasse; if (!m) return;
  const feld = $("#bh-feld"), px = ev.clientX - feld.getBoundingClientRect().left;
  if (px < 0 || px > m.breit) return bhRuhe();
  const t = m.t0 + px / m.breit * (m.t1 - m.t0);
  const damals = m.reihen.map(r => { let w = r.p[0]; for (const p of r.p) { if (p[0] > t) break; w = p; } return { ...r, r: w[1], t: w[0] }; });
  if (!feld.classList.contains("zeigt")) { const h = $("#buehne h1"); h.style.minHeight = h.offsetHeight + "px"; feld.classList.add("zeigt"); }
  feld.querySelector(".bh-zeiger").setAttribute("transform", `translate(${px.toFixed(1)} 0)`);
  const d = feld.querySelector(".bh-datum");
  d.textContent = new Date(t).toLocaleDateString("de-DE", { day: "numeric", month: "long", year: "numeric" });
  d.style.left = clamp(px, 62, Math.max(62, m.breit - 62)) + "px";
  feld.querySelectorAll(".bh-name b").forEach((b, i) => { b.textContent = bhProzent(damals[i].r); });
  bhText(bhSatz(damals, "bis zum " + new Date(t).toLocaleDateString("de-DE", { day: "numeric", month: "long" })));
}
function bhRuhe() {
  const m = bhMasse, feld = $("#bh-feld"); if (!m || !feld.classList.contains("zeigt")) return;
  feld.classList.remove("zeigt");
  feld.querySelectorAll(".bh-name b").forEach((b, i) => { b.textContent = bhProzent(m.reihen[i].r); });
  bhText(bhSatz(m.reihen, m.wann)); $("#buehne h1").style.minHeight = "";
}
/** Die Karten werden nacheinander fertig. Beim ersten Mal warten, bis alle da sind,
    sonst zaehlte die Schlagzeile hoch - aber hoechstens 15 Sekunden je Durchgang. */
function bhBald() {
  clearTimeout(bhTimer);
  const da = Favs.list().slice(0, BH_MAX).every(f => analysisCache.has(f.s)) || (favStand && favStand.aus);
  bhTimer = setTimeout(() => bhZeichne(!bhMasse), bhMasse || da ? 120 : Math.max(120, ((favStand && favStand.seit) || 0) + 15000 - Date.now()));
}

function initBuehne() {
  const feld = $("#bh-feld"), wahl = $("#bh-wahl"); if (!feld) return;
  wahl.innerHTML = Object.entries(BH_ZEIT).map(([k, z]) => `<button data-z="${k}" aria-pressed="${k === bhWahl}" aria-label="${z[2]}">${z[1]}</button>`).join("");
  wahl.onclick = ev => { const k = ev.target.dataset.z; if (!k) return;
    bhWahl = k; try { localStorage.setItem("ak.buehne", k); } catch (e) {}
    wahl.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", b.dataset.z === k)); bhZeichne(true); };
  feld.addEventListener("pointermove", bhZeige); feld.addEventListener("pointerdown", bhZeige);
  feld.addEventListener("pointerleave", bhRuhe); feld.addEventListener("pointercancel", bhRuhe);
  const hebe = (ev, an) => { const n = ev.target.closest && ev.target.closest(".bh-name"); if (!n) return;
    feld.classList.toggle("hebt", an); feld.querySelectorAll(`[data-i="${n.dataset.i}"]`).forEach(k => k.classList.toggle("an", an)); };
  for (const [e, an] of [["pointerover", true], ["pointerout", false], ["focusin", true], ["focusout", false]]) feld.addEventListener(e, ev => hebe(ev, an));
  feld.addEventListener("click", ev => { const n = ev.target.closest(".bh-name"); if (n) openDetail(Favs.list().find(f => f.s === bhMasse.reihen[n.dataset.i].s)); });
  let b = 0; window.addEventListener("resize", () => { if (feld.clientWidth && feld.clientWidth !== b) { b = feld.clientWidth; bhZeichne(); } });
  bhZeichne(true);
}
initBuehne();
