"use strict";
/* Kursmarken: "Melde dich, wenn der Kurs X erreicht." Geprueft wird bei jedem
   Abruf der Favoriten; die Mac-App zeigt zusaetzlich eine Mitteilung. Jede Marke
   meldet einmal und bleibt dann als erreicht stehen, bis man sie entfernt.
   { art: "kurs", p, auf } oder { art: "zone" }; am = Zeitpunkt des Erreichens. */
const Marken = {
  alle() { try { return JSON.parse(localStorage.getItem("ak.marken")) || {}; } catch (e) { return {}; } },
  von(sym) { return this.alle()[sym] || []; },
  schreibe(sym, liste) {
    const m = this.alle();
    if (liste.length) m[sym] = liste; else delete m[sym];
    try { localStorage.setItem("ak.marken", JSON.stringify(m)); siBald(); } catch (e) {}
  },
  setze(sym, neu) {
    this.schreibe(sym, [...this.von(sym).filter(m => !(m.art === neu.art && m.p === neu.p)), neu]);
  },
  einlesen(d) {
    for (const [sym, liste] of Object.entries(d && typeof d === "object" ? d : {})) {
      if (!Array.isArray(liste)) continue;
      for (const m of liste) {
        if (!m || !(m.art === "zone" || (m.art === "kurs" && m.p > 0 && isFinite(m.p)))) continue;
        const neu = m.art === "zone" ? { art: "zone" } : { art: "kurs", p: Number(m.p), auf: !!m.auf };
        if (isFinite(m.am) && m.am > 0) neu.am = Number(m.am);
        this.setze(sym, neu);
      }
    }
  },
};

/* "1.234,50", "12.5" und "200". Bei "1.234" ist beides denkbar - dann gilt,
   was naeher am aktuellen Kurs liegt. */
function mkZahl(t, nahe) {
  t = String(t).trim().replace(/\s/g, "");
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) {
    const gross = Number(t.replace(/\./g, "")), klein = Number(t);
    return !(nahe > 0) || !(klein > 0) || Math.abs(Math.log(gross / nahe)) <= Math.abs(Math.log(klein / nahe)) ? gross : klein;
  }
  const n = /^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
  return n > 0 ? n : null;
}

const mkKurs = (p, cur) => p.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: p < 10 ? 4 : 2 }) + " " + (cur || "");
const mkText = (m, cur) => m.art === "zone" ? "Einstiegszone" : (m.auf ? "über " : "unter ") + mkKurs(m.p, cur);

function mkPruefe(item, a, cur) {
  const liste = Marken.von(item.s), neu = [];
  for (const m of liste) {
    if (m.am) continue;
    if (m.art === "zone" ? a.zones && a.price <= a.zones.entryHigh : m.auf ? a.price >= m.p : a.price <= m.p) { m.am = Date.now(); neu.push(m); }
  }
  if (!neu.length) return neu;
  Marken.schreibe(item.s, liste);
  if (window.akMelden) for (const m of neu) {
    window.akMelden({ sym: item.s, titel: item.n || item.s,
      text: (m.art === "zone" ? "Kurs hat die berechnete Einstiegszone erreicht: " : `Marke ${mkText(m, cur)} erreicht: `) + mkKurs(a.price, cur) }).catch(() => {});
  }
  return neu;
}

function mkKarte(sym, cur) {
  const l = Marken.von(sym);
  if (!l.length) return "";
  const da = l.filter(m => m.am), rest = l.filter(m => !m.am);
  return (da.length ? `<div class="c-marke da">Erreicht: ${da.map(m => esc(mkText(m, cur))).join(", ")}</div>` : "")
    + (rest.length ? `<div class="c-marke">Marke: ${rest.map(m => esc(mkText(m, cur))).join(", ")}</div>` : "");
}

function mkZeige(item, a, cur) {
  const box = $("#mk-box");
  if (!box) return;
  const liste = Marken.von(item.s), inZone = a.zones && a.price <= a.zones.entryHigh;
  const zoneAktiv = liste.some(m => m.art === "zone");
  box.innerHTML = `<form class="mk">
    <label for="mk-p">Melden bei Kurs</label>
    <input id="mk-p" inputmode="decimal" autocomplete="off" placeholder="${esc(cur)}">
    <button class="mk-btn" type="submit">Setzen</button>
    ${zoneAktiv ? "" : `<button class="mk-btn" type="button" data-zone ${inZone ? "disabled" : ""}>${inZone ? "Kurs ist in der Einstiegszone" : "Bei Einstiegszone"}</button>`}
    ${liste.map((m, i) => `<span class="mk-chip${m.am ? " da" : ""}">${esc(mkText(m, cur))}${m.am ? " · erreicht am " + new Date(m.am).toLocaleDateString("de-DE") : ""}<button type="button" data-weg="${i}" aria-label="Marke entfernen">✕</button></span>`).join("")}
    <span class="mk-info" role="status"></span></form>`;
  const info = t => { $("#mk-box .mk-info").textContent = t; };
  const setze = async m => {
    Marken.setze(item.s, m);
    const neuFav = !Favs.has(item.s);
    if (neuFav) {
      Favs.add(item);                              // geprueft werden die Favoriten
      const b = panel.querySelector(".p-fav"); if (b) { b.classList.add("on"); b.textContent = "✓ Favorit"; }
    } else renderFavs(true);
    mkZeige(item, a, cur);
    const zusatz = neuFav ? " Der Titel ist jetzt Favorit." : "";
    if (!window.akMelden) return info("Die Marke erscheint auf der Favoritenkarte. Mitteilungen gibt es nur in der Mac-App." + zusatz);
    info("Falls macOS nachfragt: Mitteilungen für Aktien-Cockpit erlauben." + zusatz);
    const ja = await window.akMelden({}).catch(() => false);
    if (currentItem === item) info((ja ? "Dein Mac meldet sich, solange die App läuft." : "Mitteilungen sind gesperrt. Erlaube sie in den Systemeinstellungen unter „Mitteilungen“.") + zusatz);
  };
  box.querySelector("form").onsubmit = ev => {
    ev.preventDefault();
    const p = mkZahl($("#mk-p").value, a.price);
    if (p == null) return info("Bitte einen Kurs eingeben, zum Beispiel 200 oder 187,50.");
    if (p === a.price) return info("Das ist der aktuelle Kurs.");
    setze({ art: "kurs", p, auf: p > a.price });
  };
  const z = box.querySelector("[data-zone]"); if (z) z.onclick = () => setze({ art: "zone" });
  box.querySelectorAll("[data-weg]").forEach(b => b.onclick = () => {
    Marken.schreibe(item.s, Marken.von(item.s).filter((m, i) => i !== +b.dataset.weg));
    renderFavs(true); mkZeige(item, a, cur);
  });
}
