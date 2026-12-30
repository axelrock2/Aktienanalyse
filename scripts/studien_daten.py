"""Liest die Reihen, mit denen studien_befund.py und gewicht_befund.py rechnen."""
import csv, io, json, re, time, urllib.request, zipfile
import numpy as np
FF="https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/ftp/"
def hol(n):
    r=urllib.request.Request(FF+n,headers={"User-Agent":"Aktien-Cockpit"})
    z=zipfile.ZipFile(io.BytesIO(urllib.request.urlopen(r,timeout=50).read())); return z.read(z.namelist()[0]).decode("latin1")
def tab(txt,nr=0):
    """nr-te Monatstabelle: Spalten, {JJJJMM: Werte}"""
    out=[];kopf=None;akt=None
    for z in csv.reader(io.StringIO(txt)):
        if z and re.fullmatch(r"\s*\d{6}\s*",z[0]):
            if akt is None: akt={}; out.append((kopf,akt))
            akt[z[0].strip()]=[float(x) if x.strip() else np.nan for x in z[1:]]
        else:
            akt=None
            if len(z)>1: kopf=[x.strip() for x in z[1:]]
    return out[nr]
def osap():
    """Monatsrenditen der nachgebauten Studien (Open Source Asset Pricing, Chen & Zimmermann 2022, CC BY 4.0)."""
    u="https://datasets-server.huggingface.co/rows?dataset=OpenSourceAP%2FCrossSection&config=long_short_returns&split=train&length=100&offset="
    def seite(o):
        for v in range(4):
            try: return json.load(urllib.request.urlopen(urllib.request.Request(u+str(o),headers={"User-Agent":"Aktien-Cockpit"}),timeout=40))
            except OSError:
                if v==3: raise
                time.sleep(2*(v+1))
    e=seite(0); z=e["rows"]
    for o in range(100,e["num_rows_total"],100): z+=seite(o)["rows"]
    return [x["row"] for x in z]
