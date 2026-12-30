#!/usr/bin/env python3
"""Misst, welcher Ausgangs-Cashflow den DCF am besten traegt.

Frage: Trifft das letzte Geschaeftsjahr oder ein Schnitt mehrerer Jahre die
freie Cashflow-Marge der FOLGENDEN drei Jahre besser? Danach richtet sich
basis_cashflow() in dcf_core.py; hier wird genau diese Funktion geprueft.

Fehler = |ln(Basis / Schnitt der drei Folgejahre)|; 0,25 heisst rund 25 Prozent
daneben. Gezaehlt sind Jahre, in denen das Modell ueberhaupt rechnet.

Grenzen: nur Firmen der heutigen Watchlist. Verschwundene fehlen, die Erholung
nach schwachen Jahren sieht dadurch zu gut aus.

Aufruf (laedt rund 70 Dateien der SEC, etwa eine Minute):
    python3 scripts/basis_befund.py [Ordner fuer die Dateien]
"""
import json
import math
import os
import random
import statistics as st
import sys
import tempfile
import time

import build_fundamentals as B
import dcf_core

ORDNER = sys.argv[1] if len(sys.argv) > 1 else os.path.join(tempfile.gettempdir(), "basis_befund")
DATEN = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data")


def fakten(titel, cik):
    pfad = os.path.join(ORDNER, titel + ".json")
    if os.path.exists(pfad):
        with open(pfad, encoding="utf-8") as fh:
            return json.load(fh)
    x = B.http_json(B.FACTS.format(cik=cik))
    time.sleep(0.15)
    if x:
        with open(pfad, "w", encoding="utf-8") as fh:
            json.dump(x, fh)
    return x


def watchlist():
    with open(os.path.join(DATEN, "fundamentals.json"), encoding="utf-8") as fh:
        d = json.load(fh)
    with open(os.path.join(DATEN, "cik_map.json"), encoding="utf-8") as fh:
        return d.get("tickers") or d.get("titel") or d.get("data"), json.load(fh)


def dateien(titel, cik):
    """(Titel, SEC-Datei) aller Firmen, fuer die ein DCF in Frage kommt."""
    os.makedirs(ORDNER, exist_ok=True)
    for t, e in titel.items():
        if t in cik and e.get("sec") and not dcf_core.dcf_ungeeignet(e["sec"].get("sic"))[0]:
            x = fakten(t, cik[t])
            if x:
                yield t, x


def faelle():
    aus = []
    for t, x in dateien(*watchlist()):
        w = B.haupt_waehrung(x) or "USD"
        c, k, r, v = (B.series_vals(x, B.TAGS[n], w, 30) for n in ("cashFlowOps", "capex", "revenue", "verguetung"))
        marge = {int(j): (c[j] - abs(k[j]) - abs(v[j])) / r[j] for j in c if j in k and j in v and r.get(j, 0) > 0}
        for j in marge:
            if not all(j + i in marge for i in range(-4, 4)):
                continue
            ziel = st.mean(marge[j + i] for i in (1, 2, 3))
            if ziel <= 0.005 or marge[j] <= 0.005:
                continue
            bis = lambda reihe: {a: b for a, b in reihe.items() if int(a) <= j}
            regel, n = dcf_core.basis_cashflow(bis(c), bis(k), r, v)
            aus.append((t, j, ziel, {"letztes Jahr": marge[j],
                                     "Schnitt 3 Jahre": st.mean(marge[j - i] for i in range(3)),
                                     "Schnitt 5 Jahre": st.mean(marge[j - i] for i in range(5)),
                                     "Regel": regel / r[str(j)]}, n))
    return aus


def fehler(f, name):
    return abs(math.log(max(f[3][name], 0.005) / f[2]))


def zeige(kopf, F):
    print(f"\n{kopf}: {len(F)} Faelle, {len({f[0] for f in F})} Firmen")
    for name in F[0][3]:
        print(f"  {name:16s} mittlerer Fehler {st.mean(fehler(f, name) for f in F):.3f}")


def spanne(F, name):
    """Unterschied zum letzten Jahr; gezogen werden ganze Firmen, nicht Jahre."""
    je = {}
    for f in F:
        je.setdefault(f[0], []).append(fehler(f, name) - fehler(f, "letztes Jahr"))
    zufall, firmen, d = random.Random(1), sorted(je), []
    for _ in range(2000):
        z = [x for t in zufall.choices(firmen, k=len(firmen)) for x in je[t]]
        d.append(st.mean(z))
    d.sort()
    return f"{st.mean(d):+.3f} (95 %: {d[50]:+.3f} bis {d[1949]:+.3f})"


if __name__ == "__main__":
    F = faelle()
    zeige("Alle Jahre", F)
    zeige("Letztes Jahr schwach (Regel greift)", [f for f in F if f[4] > 1])
    zeige("Letztes Jahr stark (ueber 1,2 x Schnitt)", [f for f in F if f[3]["letztes Jahr"] > 1.2 * f[3]["Schnitt 3 Jahre"]])
    print("\nUnterschied im Fehler gegen das letzte Jahr, negativ ist besser")
    for name in ("Schnitt 3 Jahre", "Schnitt 5 Jahre", "Regel"):
        print(f"  {name:16s} alle {spanne(F, name)}, ab 2018 {spanne([f for f in F if f[1] >= 2018], name)}")
