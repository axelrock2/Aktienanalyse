#!/usr/bin/env python3
"""Misst, wie gut die Wachstumsregel des DCF die Zukunft trifft.

Regel (wachstum_ableiten in dcf_core.py): Umsatzwachstum der letzten drei
Jahre, mindestens 0, hoechstens 15 Prozent. Verglichen wird mit dem Wachstum
der FOLGENDEN fuenf Jahre, dazu einige naheliegende Alternativen.

Ergebnis im Dezember 2026: Keine Alternative ist verlaesslich besser, aber die
Regel liegt in der Haelfte der Faelle gut fuenf Punkte daneben. Daher bleibt sie
stehen, und die Seite zeigt eine Spanne von +-5 Punkten.

Grenzen: nur Firmen der heutigen Watchlist, also Ueberlebende und Gewinner; das
tatsaechliche Wachstum sieht dadurch zu gut aus. Die Jahre ueberlappen sich.

Aufruf (Dateien der SEC, beim ersten Mal etwa eine Minute):
    python3 scripts/wachstum_befund.py [Ordner fuer die Dateien]
"""
import random
import statistics as st

import basis_befund as BB
import build_fundamentals as B
import dcf_core


def rate(r, von, bis):
    return ((r[bis] / r[von]) ** (1 / (bis - von)) - 1) * 100 if von in r and bis in r else None


def regel(g):
    return dcf_core.wachstum_ableiten(g / 100)[0]


def faelle():
    titel, cik = BB.watchlist()
    aus = []
    for t, x in BB.dateien(titel, cik):
        w = B.haupt_waehrung(x) or "USD"
        r = {int(j): v for j, v in B.series_vals(x, B.TAGS["revenue"], w, 30).items() if v > 0}
        for j in r:
            drei, ist = rate(r, j - 3, j), rate(r, j, j + 5)
            if drei is None or ist is None:
                continue
            eins, fuenf = rate(r, j - 1, j), rate(r, j - 5, j)
            aus.append((t, ist, {
                "Regel (3 Jahre)": regel(drei),
                "letztes Jahr": regel(drei if eins is None else eins),
                "5 Jahre": regel(drei if fuenf is None else fuenf),
                "halb zur Mitte (5 %)": regel(drei) / 2 + 2.5,
            }))
    return aus


def spanne(F, name):
    """Unterschied zur Regel; gezogen werden ganze Firmen, nicht Jahre."""
    je = {}
    for t, ist, v in F:
        je.setdefault(t, []).append(abs(ist - v[name]) - abs(ist - v["Regel (3 Jahre)"]))
    zufall, firmen = random.Random(1), sorted(je)
    d = sorted(st.mean(x for t in zufall.choices(firmen, k=len(firmen)) for x in je[t]) for _ in range(2000))
    return f"{st.mean(d):+.2f} (95 %: {d[50]:+.2f} bis {d[1949]:+.2f})"


if __name__ == "__main__":
    F = faelle()
    print(f"{len(F)} Faelle, {len({f[0] for f in F})} Firmen")
    for name in F[0][2]:
        fehler = [abs(ist - v[name]) for _, ist, v in F]
        print(f"  {name:22s} mittlerer Fehler {st.mean(fehler):.2f} Punkte, Median {st.median(fehler):.2f}, gegen die Regel {spanne(F, name)}")
