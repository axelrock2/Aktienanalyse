#!/usr/bin/env python3
"""Rechnet die Kernergebnisse der Studien nach, auf die sich das Cockpit beruft:
im Zeitraum der Studie und danach. Daten: Kenneth French, Robert Shiller,
Open Source Asset Pricing (Chen & Zimmermann 2022, CC BY 4.0).
Braucht numpy und Netz, dauert wenige Sekunden:  python3 scripts/studien_befund.py
Die Ergebnisse stehen im README und in den Erklaerungen in cockpit.js."""
import io, zipfile, urllib.request, csv, re
import numpy as np
from concurrent.futures import ThreadPoolExecutor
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
N=dict(drei="F-F_Research_Data_Factors_CSV.zip",fuenf="F-F_Research_Data_5_Factors_2x3_CSV.zip",mom="F-F_Momentum_Factor_CSV.zip",
 dez="10_Portfolios_Prior_12_2_CSV.zip",lt="F-F_LT_Reversal_Factor_CSV.zip",st="F-F_ST_Reversal_Factor_CSV.zip",beta="Portfolios_Formed_on_BETA_CSV.zip",ind="49_Industry_Portfolios_CSV.zip",
 mom_eu="Europe_Mom_Factor_CSV.zip",f_eu="Europe_5_Factors_CSV.zip")
with ThreadPoolExecutor(4) as p: D=dict(zip(N,p.map(hol,N.values())))
def reihe(k,sp,von,bis,nr=0):
    kopf,t=tab(D[k],nr); i=kopf.index(sp) if isinstance(sp,str) else sp
    v=np.array([t[m][i] for m in sorted(t) if von<=m<=bis]); return v[(v>-99)&~np.isnan(v)]
def z(name,v,soll=""):
    print(f"{name:58s} {v.mean():6.2f} %/M  t={v.mean()/v.std(ddof=1)*len(v)**.5:5.2f}  n={len(v):4d}  {soll}")
E="202612"                       # Stand der Messung; fuer neue Laeufe hochsetzen
print("== Fama/French 1993, 7/1963-12/1991 (Tabelle 2)")
for s,x in (("Mkt-RF",.43),("SMB",.27),("HML",.40)): z(s,reihe("drei",s,"196307","199112"),f"Studie {x}")
print("== Carhart 1997, 7/1963-12/1993 (Tabelle II)")
for k,s,x in (("drei","Mkt-RF",.44),("drei","SMB",.29),("drei","HML",.46),("mom","Mom",.82)): z(s,reihe(k,s,"196307","199312"),f"Studie {x}")
print("== Fama/French 2015, 7/1963-12/2013 (Tabelle 4)")
for s,x in (("Mkt-RF",.50),("SMB",.29),("HML",.37),("RMW",.25),("CMA",.33)): z(s,reihe("fuenf",s,"196307","201312"),f"Studie {x}")
print("== Jegadeesh/Titman 1993, 1965-1989, Dezile gleich gewichtet, 12-1")
def wl(von,bis,nr): return reihe("dez",9,von,bis,nr)-reihe("dez",0,von,bis,nr)
z("Gewinner - Verlierer (gleichgewichtet)",wl("196501","198912",1),"Studie rund 1")
z("Gewinner - Verlierer (marktgewichtet)",wl("196501","198912",0))
print("== Nach der Veroeffentlichung")
for n,k,s,ab in (("SMB nach 1993","drei","SMB","199401"),("HML nach 1993","drei","HML","199401"),("Mom nach 1993","mom","Mom","199401"),
  ("RMW nach 2015","fuenf","RMW","201601"),("CMA nach 2015","fuenf","CMA","201601"),("HML 2007-2020","drei","HML","200701"),("SMB ab 2000","drei","SMB","200001"),
  ("Mom ab 2010","mom","Mom","201001"),("Europa Momentum ab 1994","mom_eu","WML","199401"),("Europa HML ab 1994","f_eu","HML","199401"),("Europa RMW ab 1994","f_eu","RMW","199401"),("Europa CMA ab 1994","f_eu","CMA","199401"),("Europa SMB ab 1994","f_eu","SMB","199401")):
    z(n,reihe(k,s,ab,"202012" if "2020" in n else E))
z("Mom schlechtester Monat",reihe("mom","Mom","192701",E)); print("   min",reihe("mom","Mom","192701",E).min())
print("== Umkehr"); z("Kurzfristig (1 Monat) 1965-1989",reihe("st",0,"196501","198912")); z("Kurzfristig ab 1994",reihe("st",0,"199401",E))
z("Langfristig 1931-1982 (De Bondt/Thaler)",reihe("lt",0,"193101","198212")); z("Langfristig ab 1994",reihe("lt",0,"199401",E))
print("== CAPM/Beta-Portfolios"); kopf,t=tab(D["beta"],0); print(kopf)
rf={m:v[3] for m,v in tab(D["drei"])[1].items()}; mk={m:v[0] for m,v in tab(D["drei"])[1].items()}
M=[m for m in sorted(t) if m in rf]; R=np.array([t[m] for m in M]); X=np.array([mk[m] for m in M]); F=np.array([rf[m] for m in M])
for i in range(len(kopf)-10,len(kopf)):
    y=R[:,i]-F; b=np.polyfit(X,y,1); print(f"  {kopf[i]:8s} Beta {b[0]:.2f}  Ueberrendite {y.mean()*12:5.1f} % p.a.  CAPM {b[0]*X.mean()*12:5.1f}")
print("== Blume: Beta 5 J -> naechste 5 J, 49 Branchen")
_,t=tab(D["ind"],0); M=[m for m in sorted(t) if m in rf and m>="196307"]; R=np.array([t[m] for m in M]); R[R<-99]=np.nan; X=np.array([mk[m] for m in M]); F=np.array([rf[m] for m in M])
A=[];B=[]
def be(a,b,j):
    y=R[a:b,j]-F[a:b]; return None if np.isnan(y).any() else np.polyfit(X[a:b],y,1)[0]
for s in range(0,len(M)-119,60):
    for j in range(49):
        p,q=be(s,s+60,j),be(s+60,s+120,j)
        if p is not None and q is not None: A.append(p);B.append(q)
b=np.polyfit(A,B,1); print(f"  beta2 = {b[1]:.2f} + {b[0]:.2f} beta1, n={len(A)}"); A,B=np.array(A),np.array(B)
print("  mittlerer Fehler roh %.3f, nach Blume %.3f"%(abs(A-B).mean(),abs(.67*A+.33-B).mean()))

print("== CAPE am US-Markt seit 1881 (Campbell/Shiller), reale Rendite danach")
d=list(csv.DictReader(io.StringIO(urllib.request.urlopen(urllib.request.Request("https://raw.githubusercontent.com/datasets/s-and-p-500/main/data/data.csv",headers={"User-Agent":"Aktien-Cockpit"}),timeout=30).read().decode())))
P,Dv,K=(np.array([float(x[s] or 0) for x in d]) for s in ("Real Price","Real Dividend","PE10"))
T=np.ones(len(P))
for i in range(1,len(P)): T[i]=T[i-1]*(P[i]+Dv[i]/12)/P[i-1] if P[i]>0 and P[i-1]>0 else np.nan
for h in (12,120):
    a=np.array([(np.log(K[i]),(T[i+h]/T[i])**(12/h)-1) for i in range(len(P)-h) if K[i]>0 and P[i+h]>0]); r=np.corrcoef(a.T)[0,1]
    print(f"  naechste {h:3d} Monate: r={r:.2f}  erklaert {r*r*100:.0f} %  n={len(a)}")

print("== Nachgebaute Studien an allen US-Aktien, samt verschwundener (Open Source Asset Pricing)")
import json,time
def seite(o):
    u="https://datasets-server.huggingface.co/rows?dataset=OpenSourceAP%2FCrossSection&config=long_short_returns&split=train&length=100&offset="+str(o)
    for v in range(4):
        try: return json.load(urllib.request.urlopen(urllib.request.Request(u,headers={"User-Agent":"Aktien-Cockpit"}),timeout=40))
        except OSError:
            if v==3: raise
            time.sleep(2*(v+1))
e=seite(0); z=e["rows"]
for o in range(100,e["num_rows_total"],100): z+=seite(o)["rows"]
# Kuerzel: Zeitraum der Studie, Jahr der Veroeffentlichung
for k,n,a,b,v in (("Mom12m","Jegadeesh & Titman",1964,1989,1993),("PS","Piotroski",1976,1996,2000),("High52","George & Hwang",1963,2001,2004),
                  ("MaxRet","Bali, Cakici & Whitelaw",1962,2005,2011),("ReturnSkew","Bali, Engle & Murray (Schiefe)",1963,2012,2015)):
    for x,y in ((a,b),(v+1,2099),(2010,2099)):
        w=np.array([r["row"][k] for r in z if r["row"][k] is not None and x<=int(str(r["row"]["date"])[:4])<=y])
        print(f"  {n:32s} ab {x}: {w.mean():+.2f} % pro Monat  t={w.mean()/w.std(ddof=1)*len(w)**.5:+.1f}  n={len(w)}")
