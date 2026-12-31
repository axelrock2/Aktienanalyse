#!/usr/bin/env python3
"""Erzeugt data/tickers.json aus der FinanceDatabase.

Enthaelt Aktien (Mega/Large/Mid Cap, dazu kleine Firmen an deutschen,
oesterreichischen, Schweizer und US-Heimatboersen) und ETFs.
Laeuft woechentlich (.github/workflows/tickers.yml), aber auch lokal:
    python3 scripts/build_tickers.py

Jedes Kuerzel wird an der Kursquelle nachgeschlagen: Die FinanceDatabase fuehrt
viele, die es nicht mehr gibt, und einige unter fremdem Namen (Rheinmetall und
rund 370 andere hiessen dort eine Zeit lang "RH").

Zeilenformat: [symbol, name, country, exchange, sector_oder_kategorie, klasse]
ETFs stehen nach Handelsumsatz geordnet, der gebraeuchlichste zuerst.
Klassen: XL/L/M/S fuer Aktien nach Marktkapitalisierung, ETF fuer Fonds.
"""
import bz2
import csv
import io
import json
import math
import os
import re
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

EQUITIES = "https://raw.githubusercontent.com/JerBouma/FinanceDatabase/main/compression/equities.bz2"
ETFS = "https://raw.githubusercontent.com/JerBouma/FinanceDatabase/main/compression/etfs.bz2"
TARGET = os.path.join(os.path.dirname(__file__), "..", "data", "tickers.json")
CAPS = {"Mega Cap": "XL", "Large Cap": "L", "Mid Cap": "M"}
ORDER = {"XL": 0, "L": 1, "M": 2, "S": 3, "ETF": 4}

# ETFs sind an vielen Regionalboersen mehrfach gelistet (Berlin, Muenchen,
# Duesseldorf ... fuehren oft denselben Fonds). Wir behalten je Fonds (ISIN)
# nur EINE Notierung und bevorzugen dabei eine Hauptboerse.
ETF_PREFER = ["GER", "XETRA", "LSE", "AMS", "PAR", "MIL", "EBS", "SWX",
              "NMS", "NGM", "NYQ", "PCX", "ASE", "FRA", "STU", "TOR", "HKG"]
ETF_PRIO = {code: i for i, code in enumerate(ETF_PREFER)}


# Heimatboersen je Land (auch fuer build_suchindex.py).
HEIMAT = {"United States": ("NMS", "NYQ", "NGM", "NCM", "ASE"), "Germany": ("GER",), "France": ("PAR",),
          "United Kingdom": ("LSE",), "Netherlands": ("AMS",), "Switzerland": ("EBS",), "Italy": ("MIL",),
          "Spain": ("MCE",), "Sweden": ("STO",), "Denmark": ("CPH",), "Finland": ("HEL",), "Norway": ("OSL",),
          "Belgium": ("BRU",), "Austria": ("VIE",), "Canada": ("TOR",), "Japan": ("JPX",), "Hong Kong": ("HKG",),
          "China": ("HKG", "NYQ", "NMS"), "Australia": ("ASX",), "South Korea": ("KSC",), "Taiwan": ("TAI",),
          "India": ("NSI",), "Brazil": ("SAO",), "Singapore": ("SES",)}
# Kleine Firmen nur an der Heimatboerse, sonst waechst die Datei auf das Doppelte.
KLEIN = {("Germany", "GER"), ("Austria", "VIE"), ("Austria", "GER"), ("Switzerland", "EBS"),
         ("United States", "NMS"), ("United States", "NYQ"), ("United States", "NGM"),
         ("United States", "NCM"), ("United States", "ASE")}
KLEIN_KLASSEN = {"Small Cap"}
KLEIN_DEUTSCH = {"Small Cap", "Micro Cap"}
# Regionalboersen: ueberfluessig, wenn dasselbe Papier in Xetra, Frankfurt oder Stuttgart steht.
REGIONAL = (".BE", ".DU", ".MU", ".HM", ".HA")
KURSE = "https://query1.finance.yahoo.com/v7/finance/spark?range=5d&interval=1d&symbols="
STILL = 60 * 86400        # so lange ohne Kurs: nicht mehr gehandelt
FUELL = set("""ag se inc corp corporation co company plc ltd limited sa nv n v s a spa the group holding holdings
aktiengesellschaft ucits etf usd eur of and kgaa de class ab asa oyj sab cv bhd berhad tbk pt public shares
international""".split())


def fix_text(s: str) -> str:
    """Repariert doppelt kodierte Sonderzeichen (z. B. 'Mo√´t' -> 'Moët')."""
    if not any(ord(ch) > 127 for ch in s):
        return s
    try:
        fixed = s.encode("mac_roman").decode("utf-8")
        if fixed and "\ufffd" not in fixed:
            return fixed
    except (UnicodeEncodeError, UnicodeDecodeError):
        pass
    return s


def load(url: str):
    with urllib.request.urlopen(url, timeout=120) as resp:
        raw = resp.read()
    text = bz2.decompress(raw).decode("utf-8", errors="replace")
    return list(csv.DictReader(io.StringIO(text))), len(raw)


def kurse(symbole):
    """{symbol: (name, zeit, art, umsatz)} fuer alles, was die Kursquelle kennt; dazu die Zahl ungeklaerter Kuerzel."""
    pakete = [symbole[i:i + 20] for i in range(0, len(symbole), 20)]

    def hole(paket):
        url = KURSE + urllib.parse.quote(",".join(paket), safe=",")
        for versuch in range(4):
            try:
                anfrage = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
                with urllib.request.urlopen(anfrage, timeout=20) as r:
                    treffer = json.load(r)["spark"]["result"] or []
                aus = {}
                for t in treffer:
                    m = ((t.get("response") or [{}])[0] or {}).get("meta")
                    if m:
                        aus[t["symbol"]] = (m.get("longName") or m.get("shortName") or "",
                                            m.get("regularMarketTime") or 0, m.get("instrumentType") or "",
                                            (m.get("regularMarketVolume") or 0) * (m.get("regularMarketPrice") or 0))
                return aus, 0
            except urllib.error.HTTPError as e:
                if e.code == 404:               # keines der Kuerzel bekannt
                    return {}, 0
            except (OSError, ValueError, KeyError, TypeError):
                pass
            time.sleep(2 * (versuch + 1))
        return {}, len(paket)

    alle, offen = {}, 0
    with ThreadPoolExecutor(6) as pool:
        for aus, fehl in pool.map(hole, pakete):
            alle.update(aus)
            offen += fehl
    return alle, offen


ERTRAG = re.compile(r"\b(acc|accu\w*|dist|distr\w*|1c|1d)\b", re.I)


def namensworte(s: str):
    s = unicodedata.normalize("NFD", s.replace("ß", "ss").replace("ø", "o").replace("Ø", "O").replace("æ", "ae"))
    return [w for w in re.split(r"[^a-z0-9]+", s.encode("ascii", "ignore").decode().lower()) if w and w not in FUELL]


def fremder_name(unser: str, boerse: str) -> bool:
    """Meinen beide Namen offenbar verschiedene Firmen? Im Zweifel nein."""
    a, b = namensworte(unser), namensworte(boerse)
    if not a or not b or set(a) & set(b):
        return False
    if "".join(a)[:4] == "".join(b)[:4] or any(len(x) > 3 and len(y) > 3 and x[:4] == y[:4] for x in a for y in b):
        return False
    return "".join(x[0] for x in a) not in b and "".join(x[0] for x in b) not in a


def main() -> None:
    print("Lade Listen ...")
    equities, _ = load(EQUITIES)
    etfs, _ = load(ETFS)

    aktien = []                                 # [zeile, isin]
    for row in equities:
        gross, land, exch = row.get("market_cap", ""), row.get("country", "").strip(), row.get("exchange", "").strip()
        cap = CAPS.get(gross)
        if not cap and (land, exch) in KLEIN and gross in (KLEIN_KLASSEN if land == "United States" else KLEIN_DEUTSCH):
            cap = "S"
        sym, name = row.get("symbol", "").strip(), fix_text(row.get("name", "").strip())
        if not cap or not sym or not name or row.get("delisted", "").strip().lower() == "true":
            continue
        aktien.append([[sym, name, land, exch, row.get("sector", "").strip(), cap], row.get("isin", "").strip().upper()])

    # Je ISIN alle Notierungen sammeln; gewaehlt wird erst, wenn feststeht, welche es noch gibt.
    fonds = {}
    for row in etfs:
        sym, name = row.get("symbol", "").strip(), fix_text(row.get("name", "").strip())
        isin, exch = row.get("isin", "").strip().upper(), row.get("exchange", "").strip()
        if not sym or not name or not isin or exch not in ETF_PRIO:
            continue
        kat = (row.get("category") or row.get("category_group") or "").strip()
        fonds.setdefault(isin, []).append([sym, name, (row.get("family") or "").strip(), exch, kat or "ETF", "ETF"])

    try:
        with open(TARGET, encoding="utf-8") as fh:
            bisher = json.load(fh)
    except (OSError, ValueError):
        bisher = []

    symbole = sorted({z[0] for z, _ in aktien} | {z[0] for z in bisher} | {z[0] for l in fonds.values() for z in l})
    print(f"  {len(aktien)} Aktien, {len(fonds)} ETFs; pruefe {len(symbole)} Kuerzel ...")
    da, offen = kurse(symbole)
    # Eine gestoerte Kursquelle darf die Liste nicht leerraeumen.
    if offen > len(symbole) * 0.01 or len(da) < len(symbole) * 0.6:
        raise SystemExit(f"Nur {len(da)} von {len(symbole)} bestaetigt, {offen} ungeklaert - alte Datei bleibt stehen.")
    grenze = time.time() - STILL
    lebt = {s for s, (_, zeit, art, _) in da.items() if zeit > grenze and art != "INDEX"}

    rows, umbenannt = [], 0
    haupt = {isin for z, isin in aktien if isin and z[0] in lebt and z[0].endswith((".DE", ".F", ".SG"))}
    for z, isin in aktien:
        if z[0] in lebt and not (isin in haupt and z[0].endswith(REGIONAL)):
            rows.append(z)
    n_equ = len(rows)
    # Dasselbe Papier heisst je Boerse anders ("Mastercard Incorporated" in London, "... Class A"
    # in New York). Ueberall der Name der Heimatboerse, sonst zaehlt es als zwei Firmen.
    isin_von = {z[0]: isin for z, isin in aktien if isin}
    heimat = {isin_von[z[0]]: z[1] for z in rows if z[0] in isin_von and z[3] in HEIMAT.get(z[2], ())}
    for z in rows:
        z[1] = heimat.get(isin_von.get(z[0]), z[1])
    for liste in fonds.values():
        gut = [z for z in liste if z[0] in lebt]
        if gut:                                 # beste Boerse, dort die juengste Notierung
            rows.append(min(gut, key=lambda z: (ETF_PRIO[z[3]], -(da[z[0]][1] // 86400), len(z[0]), z[0])))
    n_etf = len(rows) - n_equ
    for z in rows:
        # Thesaurierend oder ausschuettend sind zwei Papiere. Fehlt das bei uns, sagt es die Kursquelle.
        if fremder_name(z[1], da[z[0]][0]) or (z[5] == "ETF" and not ERTRAG.search(z[1]) and ERTRAG.search(da[z[0]][0])):
            z[1] = fix_text(da[z[0]][0].strip())
            umbenannt += 1
    # Wer aus seiner Groessenklasse schrumpft, soll nicht aus der Suche fallen: Was schon
    # in der Liste stand und noch gehandelt wird, bleibt, wenn die Firma sonst fehlte.
    namen = {n.lower() for z in rows for n in (z[1], da[z[0]][0])}
    vorhanden = {z[0] for z in rows}
    treu = [z for z in bisher if z[0] in lebt and z[0] not in vorhanden and not z[0].endswith(REGIONAL)
            and z[1].lower() not in namen and da[z[0]][0].lower() not in namen and not fremder_name(z[1], da[z[0]][0])]
    rows += treu
    print(f"  {len(treu)} Titel aus der bisherigen Liste behalten")
    rows = list({z[0]: z for z in reversed(rows)}.values())
    # ETFs nach Umsatz, grob in Zehnerpotenzen: Bei gleichnamigen steht der gebraeuchliche vorn,
    # ohne dass sich die Datei jede Woche umsortiert. Suche und Einlesen verlassen sich darauf.
    rows.sort(key=lambda x: (ORDER.get(x[5], 9), -int(math.log10(da[x[0]][3] + 1)) if x[5] == "ETF" else 0,
                             x[1].lower(), x[0]))
    print(f"  {len(symbole) - len(lebt)} Kuerzel ohne aktuellen Kurs entfernt, {umbenannt} Namen berichtigt")

    target = os.path.abspath(TARGET)
    with open(target, "w", encoding="utf-8") as fh:
        json.dump(rows, fh, ensure_ascii=False, separators=(",", ":"))
    print(f"Fertig: {len(rows)} Eintraege ({n_equ} Aktien + {n_etf} ETFs), {os.path.getsize(target) / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
