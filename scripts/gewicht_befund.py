#!/usr/bin/env python3
"""Prueft die Gewichte des Gesamt-Scores an US-Daten seit 1972.

Je Baustein steht eine Studienreihe: Rendite des guten minus des schlechten
Fuenftels, nach Marktwert gewichtet. Andere Gewichte werden nur aus den Jahren
VOR einem Trennjahr bestimmt und danach geprueft. Die Regel stand vor dem Lauf
fest: Geaendert wird nur, was die heutigen Gewichte gesichert schlaegt. Weil
mehrere Varianten antreten, gilt zusaetzlich das strengere Band ("streng").

Grenzen: Die Mischung der Reihen naehert den Score nur an. Die Reihe zur
Bilanzqualitaet umfasst nur guenstig bewertete Aktien. Kosten fehlen, nur USA.

Braucht numpy und Netz, dauert wenige Sekunden:  python3 scripts/gewicht_befund.py
"""
import os, re
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from studien_daten import hol, osap, tab

np.seterr(all="ignore")          # Fehlalarme der Matrixrechnung auf dem Mac; geprueft wird unten
D=dict(mom="10_Portfolios_Prior_12_2_CSV.zip",var="Portfolios_Formed_on_VAR_CSV.zip",bm="Portfolios_Formed_on_BE-ME_CSV.zip",ff="F-F_Research_Data_Factors_CSV.zip")
with ThreadPoolExecutor(4) as p: R=dict(zip(D,p.map(lambda n:tab(hol(n)),D.values())))
O={str(r["date"])[:7].replace("-",""):r for r in osap()}
def spanne(k,gut,schlecht):
    h,t=R[k]; return {m:np.mean([v[h.index(x)] for x in gut])-np.mean([v[h.index(x)] for x in schlecht]) for m,v in t.items()}
h=R["mom"][0]
S=dict(momentum=spanne("mom",h[-2:],h[:2]), ruhe=spanne("var",["Lo 20"],["Hi 20"]),
       qualitaet={m:r["PS"] for m,r in O.items() if r["PS"] is not None}, bewertung=spanne("bm",["Hi 20"],["Lo 20"]),
       profitabilitaet={m:r["GP"] for m,r in O.items() if r["GP"] is not None})
K=list(S); markt={m:v[0] for m,v in R["ff"][1].items()}
M=np.array([m for m in sorted(markt) if all(m in s and s[m]>-99 for s in S.values())])
X=np.array([[S[k][m] for k in K] for m in M]); mk=np.array([markt[m] for m in M]); assert np.isfinite(X).all()
cfg=open(os.path.join(os.path.dirname(os.path.abspath(__file__)),"..","config.js"),encoding="utf-8").read()
cfg=cfg[cfg.index("    gewichte: {"):]; HEUTE=np.array([float(re.search(k+r": ([0-9.]+)",cfg)[1]) for k in K]); HEUTE/=HEUTE.sum()

def zeile(name,y,x):
    A=np.c_[np.ones(len(x)),x]; b=np.linalg.lstsq(A,y,rcond=None)[0]; e=y-A@b
    t=b[0]/(np.linalg.inv(A.T@A)[0,0]*(e@e)/(len(y)-2))**.5
    print(f"  {name:16s} {y.mean():+.2f} % pro Monat (t {y.mean()/y.std(ddof=1)*len(y)**.5:+.1f})   um das Marktrisiko bereinigt {b[0]:+.2f} (t {t:+.1f})")
for ab in ("197201","200001","201001"):
    w=M>=ab; print(f"\n== {ab[:4]} bis {M[-1][:4]}, {w.sum()} Monate")
    for i,k in enumerate(K): zeile(k,X[w,i],mk[w])
    zeile("heutige Mischung",X[w]@HEUTE,mk[w])

rng=np.random.default_rng(4711); er=lambda y:y.mean(-1)/y.std(-1)*12**.5
nor=lambda g:np.maximum(g,0)/np.maximum(g,0).sum()
print("\n== Ertrag je Risiko: heutige Gewichte -> Variante, bestimmt vor dem Trennjahr")
for j in range(1985,2016,5):
    v,w=M<f"{j}01",M>=f"{j}01"; m,s,c=X[v].mean(0),X[v].std(0),np.cov(X[v].T); n=w.sum()
    i=((rng.integers(0,n,(8000,-(-n//12)))[:,:,None]+np.arange(12))%n).reshape(8000,-1)[:,:n]; alt=X[w]@HEUTE
    for name,g in (("gleich viel",np.ones(5)/5),("nach Ertrag",nor(m/s)),("gleiches Risiko",nor(1/s)),("optimal",nor(np.linalg.solve(c,m)))):
        neu=X[w]@g; d=er(neu[i])-er(alt[i]); a,b,x=np.quantile(d,(.025,.975,.05/12))
        print(f"  ab {j}  {name:16s}{str(np.round(g*100).astype(int)):18s} {er(alt):+.2f} -> {er(neu):+.2f}  Unterschied [{a:+.2f}; {b:+.2f}]  streng ab {x:+.2f}{'  GESICHERT' if x>0 else ''}")
