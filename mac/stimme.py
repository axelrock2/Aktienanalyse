"""Eigene Stimmen fuer den Depot-Vortrag, laeuft als Helfer der Mac-App ohne Netz.

Eine Zeile JSON hinein, eine heraus:
  {"id": 1, "text": "...", "stimme": "robin", "tempo": 1}  ->  {"id": 1, "wav": "<base64>"}

Gesprochen wird mit Piper (neuronales Netz, Grundstimme "Thorsten", CC0). Jede Stimme ist
daraus geformt: `groesse` verschiebt Tonhoehe und Klang des Kehlraums zusammen, wie bei
einem groesseren oder kleineren Menschen; die Dauer gleicht das Netz selbst aus, deshalb
entstehen keine Streckgeraeusche. Danach Klang und Lautheit wie in einer Aufnahme.
"""
import base64, io, json, re, sys, wave
import numpy as np

STIMMEN = {
    #          groesse, Tempo, Ausdruck, Rhythmus, [(Hz, dB, Breite in Oktaven)]
    "konrad": (0.93, 1.03, 0.62, 0.85, [(150, 1.5, 1.0), (3200, -2.5, 0.8), (7500, 2.5, 1.0)]),
    "jonas":  (1.00, 1.00, 0.70, 0.90, [(190, 2.0, 1.0), (3000, -2.5, 0.8), (8000, 2.0, 1.0)]),
    "robin":  (1.17, 1.03, 0.66, 0.85, [(260, 2.0, 1.0), (3600, -3.5, 0.9), (9000, 1.5, 1.0)]),
}
# So gesprochen, wie man es im Deutschen sagt. Die Grundstimme liest sonst jeden Namen deutsch.
SPRICH = {
    "NVIDIA": "Enwidia", "Apple": "Äppel", "Microsoft": "Maikrosoft", "Alphabet": "Alfabet", "Google": "Guhgel", "iShares": "Ei-Schärs",
    "Core": "Kohr", "World": "Wörld", "Bitcoin": "Bittkeun", "Ethereum": "Ethereum", "Coca-Cola": "Koka-Kola", "McDonald's": "Mäckdonalds",
    "Amazon": "Ämäsonn", "Meta Platforms": "Meta", "Johnson": "Dschonnsen", "Mastercard": "Masterkahrd", "JPMorgan": "Dschäi-Pi-Morgen",
    "Trade": "Träid", "Emerging Markets": "Emördsching Markets", "High": "Hai", "Health": "Hells", "Energy": "Ennerdschi", "Palantir": "Pällantier",
    "Netflix": "Nettflicks", "Oracle": "Orräkel", "QUALCOMM": "Kwollkomm", "Broadcom": "Brohdkomm", "Intel": "Intel", "Vanguard": "Wängard",
}
MUSTER = re.compile(r"(?<![\w-])(" + "|".join(re.escape(k) for k in sorted(SPRICH, key=len, reverse=True)) + r")(?![\w-])", re.I)
KLEIN = {k.lower(): v for k, v in SPRICH.items()}


def aussprache(text):
    text = MUSTER.sub(lambda m: KLEIN[m.group(1).lower()], text)
    # Kuerzel aus Grossbuchstaben buchstabieren, ausser sie werden als Wort gesprochen.
    return re.sub(r"\b(ETF|USA|US|SAP|BMW|AT|KGV|EU|MSCI|S P)\b", lambda m: " ".join(m.group(1)), text)


def groesse(x, r):
    """Mit Faktor r abspielen: Spektrum beschneiden oder auffuellen, ohne Spiegelfrequenzen."""
    n = len(x)
    m = max(2, int(round(n / r)))
    s, aus = np.fft.rfft(x), np.zeros(m // 2 + 1, complex)
    k = min(len(s), len(aus))
    aus[:k] = s[:k]
    return np.fft.irfft(aus, m) * m / n


def klang(x, rate, baender):
    n = len(x)
    f = np.maximum(np.fft.rfftfreq(n, 1 / rate), 1.0)
    db = sum(g * np.exp(-0.5 * (np.log2(f / hz) / b) ** 2) for hz, g, b in baender)
    hoch = 1 / np.sqrt(1 + (65 / f) ** 6)                     # Rumpeln weg
    return np.fft.irfft(np.fft.rfft(x) * 10 ** (db / 20) * hoch, n)


def lautheit(x, rate):
    """Sanft verdichten, auf gleiche Lautheit bringen, Spitzen weich begrenzen."""
    b = max(1, int(rate * 0.03))
    h = np.sqrt(np.convolve(x * x, np.ones(b) / b, "same") + 1e-9)
    x = x * np.where(h > 0.12, (h / 0.12) ** -0.3, 1.0)
    laut = np.sqrt(np.mean(x[h > 0.02] ** 2)) if np.any(h > 0.02) else 1.0
    x = x * min(4.0, 0.13 / max(laut, 1e-4))
    x = np.where(np.abs(x) > 0.7, np.sign(x) * (0.7 + 0.25 * np.tanh((np.abs(x) - 0.7) / 0.25)), x)
    r = min(len(x) // 2, int(rate * 0.006))
    if r:
        x[:r] *= np.linspace(0, 1, r)
        x[-r:] *= np.linspace(1, 0, r)
    return x


def sprich(netz, text, stimme="jonas", tempo=1.0):
    from piper import SynthesisConfig
    r, lang, ausdruck, rhythmus, baender = STIMMEN.get(stimme, STIMMEN["jonas"])
    tempo = min(2.0, max(0.5, float(tempo)))
    k = SynthesisConfig(length_scale=lang * r / tempo, noise_scale=ausdruck, noise_w_scale=rhythmus)
    rate, teile = 22050, []
    for c in netz.synthesize(aussprache(text), syn_config=k):
        rate = c.sample_rate
        teile += [np.asarray(c.audio_float_array, float).ravel(), np.zeros(int(rate * 0.18))]
    if not teile:
        return b"", rate
    x = lautheit(klang(groesse(np.concatenate(teile[:-1]), r), rate, baender), rate)
    return (np.clip(x, -1, 1) * 32767).astype("<i2").tobytes(), rate


def wav(pcm, rate):
    b = io.BytesIO()
    with wave.open(b, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate); w.writeframes(pcm)
    return b.getvalue()


def main(modell):
    from piper import PiperVoice
    netz = PiperVoice.load(modell)
    sprich(netz, "Bereit.")                                      # erster Lauf ist langsam
    aus = lambda d: (sys.stdout.write(json.dumps(d) + "\n"), sys.stdout.flush())
    aus({"bereit": True})
    for zeile in sys.stdin:
        nr = None
        try:
            d = json.loads(zeile); nr = d.get("id")
            aus({"id": nr, "wav": base64.b64encode(wav(*sprich(netz, str(d["text"])[:1200], d.get("stimme"), d.get("tempo", 1)))).decode()})
        except Exception as e:                                   # ein kaputter Satz beendet den Helfer nicht
            aus({"id": nr, "fehler": type(e).__name__})


if __name__ == "__main__":
    main(sys.argv[1])
