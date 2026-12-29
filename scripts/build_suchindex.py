#!/usr/bin/env python3
"""Erzeugt data/suchindex.json: was Unternehmen, ETFs und Fonds TUN.

data/tickers.json kennt nur Namen und Branchen. Wer "Firmen, die Kuehlung fuer
Rechenzentren bauen" sucht, findet damit nichts. Hier steht je Titel ein Auszug
der Geschaeftsbeschreibung aus der FinanceDatabase, verdichtet auf die Woerter,
die ihn von anderen unterscheiden (tf-idf).

Zeile: [symbol, name, land, branche, klasse, begriffe]
Klassen: XL/L/M/S Aktien, ETF, FONDS. Laeuft monatlich.
"""
import collections
import json
import math
import os
import re
import unicodedata

from build_tickers import EQUITIES, ETFS, ETF_PRIO, fix_text, load

FONDS = EQUITIES.replace("equities.bz2", "funds.bz2")
ZIEL = os.path.join(os.path.dirname(__file__), "..", "data", "suchindex.json")
KLASSEN = {"Mega Cap": "XL", "Large Cap": "L", "Mid Cap": "M", "Small Cap": "S"}
BEGRIFFE = {"XL": 40, "L": 40, "M": 32, "S": 24, "ETF": 14, "FONDS": 9}
# Heimatboersen zuerst: Rheinmetall soll als RHM.DE erscheinen, nicht als
# Zweitnotierung in Mexiko.
BOERSEN = ["NMS", "NYQ", "NGM", "NCM", "ASE", "GER", "LSE", "PAR", "AMS", "EBS", "MIL", "MCE",
           "STO", "CPH", "HEL", "OSL", "BRU", "VIE", "LIS", "TOR", "JPX", "HKG", "ASX", "KSC", "TAI",
           "NSI", "SAO", "SES", "FRA", "STU"]
RANG = {b: i for i, b in enumerate(BOERSEN)}
HEIMAT = {"United States": ("NMS", "NYQ", "NGM", "NCM", "ASE"), "Germany": ("GER",), "France": ("PAR",),
          "United Kingdom": ("LSE",), "Netherlands": ("AMS",), "Switzerland": ("EBS",), "Italy": ("MIL",),
          "Spain": ("MCE",), "Sweden": ("STO",), "Denmark": ("CPH",), "Finland": ("HEL",), "Norway": ("OSL",),
          "Belgium": ("BRU",), "Austria": ("VIE",), "Canada": ("TOR",), "Japan": ("JPX",), "Hong Kong": ("HKG",),
          "China": ("HKG", "NYQ", "NMS"), "Australia": ("ASX",), "South Korea": ("KSC",), "Taiwan": ("TAI",),
          "India": ("NSI",), "Brazil": ("SAO",), "Singapore": ("SES",)}
STOPP = set("""the and for with its that this from are was were has have had which their other also into over
under through between such as well various including include includes company companies corporation inc ltd limited
plc group holdings holding together subsidiaries subsidiary operates operating engages engaged provides provide
provided offers offer offering formerly known founded incorporated headquartered based name changed was serves
primarily related products product services service solutions segment segments business businesses customers
worldwide internationally international addition used use uses using well more than etf fund funds seeks aims
invests investing investment investments exposure track tracks index performance managed designed investors
focused focuses provide portfolio offering across their fonds is an in of to by on it at or be a""".split())


def ohne_akzente(text):
    """Duesseldorf statt der Bruchstuecke 'd' und 'sseldorf'."""
    return unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()


def woerter(text):
    return [w for w in re.findall(r"[a-z][a-z0-9\-]{2,}", ohne_akzente(text).lower()) if w not in STOPP]


def sauber(s):
    return fix_text((s or "").strip())


def kern(name):
    return re.sub(r"[^a-z0-9]", "", ohne_akzente(name).lower())


def aktien():
    zeilen, _ = load(EQUITIES)
    best = {}
    for r in zeilen:
        klasse = KLASSEN.get(r.get("market_cap", ""))
        if not klasse or r.get("delisted", "").strip().lower() == "true" or not r.get("summary"):
            continue
        name, land, boerse = sauber(r["name"]), r.get("country", "").strip(), r.get("exchange", "")
        if boerse not in RANG:
            continue
        rang = (0 if boerse in HEIMAT.get(land, ()) else 1, RANG[boerse], len(r["symbol"]))
        k = (re.sub(r"[^a-z0-9]", "", name.lower()), land)
        if k not in best or rang < best[k][0]:
            best[k] = (rang, [r["symbol"].strip(), name, land, r.get("industry", "").strip() or r.get("sector", ""),
                              klasse, r["summary"]])
    return [z for _, z in best.values()]


def fonds(url, klasse, boersen):
    zeilen, _ = load(url)
    best = {}
    for r in zeilen:
        boerse = r.get("exchange", "")
        name = sauber(r.get("name"))
        if boerse not in boersen or len(name) < 6 or " " not in name or not r.get("symbol") or r.get("delisted", "").lower() == "true":
            continue
        k = r.get("isin") or re.sub(r"[^a-z0-9]", "", name.lower())
        if k not in best or boersen[boerse] < best[k][0]:
            best[k] = (boersen[boerse], [r["symbol"].strip(), name, "", r.get("category") or r.get("category_group") or "",
                                         klasse, r.get("summary") or ""])
    return [z for _, z in best.values()]


def main():
    etfs = fonds(ETFS, "ETF", ETF_PRIO)
    # Die Fondsliste fuehrt viele ETFs ein zweites Mal.
    bekannt = {kern(z[1]) for z in etfs}
    offen = [z for z in fonds(FONDS, "FONDS", {"FRA": 0, "GER": 0, "STU": 1, "LSE": 2})
             if kern(z[1]) not in bekannt and not re.search(r"\bETFs?\b|\bETC\b", z[1])
             and (z[3] or woerter(z[5]))]
    alle = aktien() + etfs + offen
    print(collections.Counter(z[4] for z in alle))
    texte = [woerter(z[5]) for z in alle]
    df = collections.Counter(w for t in texte for w in set(t))
    n = len(alle)
    aus = []
    for z, t in zip(alle, texte):
        im_namen = set(woerter(z[1]))
        tf = collections.Counter(w for w in t if w not in im_namen and df[w] > 1)
        wert = {w: (1 + math.log(c)) * math.log(n / df[w]) for w, c in tf.items()}
        # Eigennamen kommen in kaum einem anderen Text vor und verdraengen sonst
        # die Fachwoerter: Begriffe unter fuenf Vorkommen zaehlen nur halb.
        top = sorted(wert, key=lambda w: -wert[w] * (0.5 if df[w] < 5 else 1))[:BEGRIFFE[z[4]]]
        behalten = set(top)
        folge = list(dict.fromkeys(w for w in t if w in behalten))     # Lesereihenfolge
        aus.append(z[:5] + [" ".join(folge)])
    ordnung = {k: i for i, k in enumerate(BEGRIFFE)}
    aus.sort(key=lambda z: (ordnung[z[4]], z[1].lower()))
    if len(aus) < 10000:
        raise SystemExit(f"Nur {len(aus)} Zeilen - alte Datei bleibt stehen.")
    with open(ZIEL, "w", encoding="utf-8") as fh:
        json.dump({"felder": ["symbol", "name", "land", "branche", "klasse", "begriffe"], "zeilen": aus},
                  fh, ensure_ascii=False, separators=(",", ":"))
    print(len(aus), "Titel,", round(os.path.getsize(ZIEL) / 1e6, 1), "MB")


if __name__ == "__main__":
    main()
