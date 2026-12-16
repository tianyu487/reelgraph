"""Writes survival.json: reference values for src/core/numeric/survival.ts.

gamma: mpmath's regularized upper incomplete gamma Q(a, x). km: scipy.stats.ecdf(CensoredData).sf (the
Kaplan-Meier estimate). lr2: scipy.stats.logrank of two groups (chi2 = z^2). lr3: the k-sample log-rank
statistic of three groups written out here with numpy (scipy has no k-sample version), P from
scipy.stats.chi2.sf. Synthetic data, seed 20261216. Run: python3 tests/numeric/survival.py
"""
import json, numpy as np, mpmath
from scipy import stats
rng=np.random.default_rng(20261216)
out={'gamma':[], 'km':[], 'lr2':[], 'lr3':None}
for a,x in [(0.5,0.1),(0.5,3.84),(1,2.5),(1.5,0.3),(1.5,12),(2,7.81/2),(5,1),(5,20),(12.5,30),(0.5,40)]:
  out['gamma'].append([a,x,float(mpmath.gammainc(a,x,mpmath.inf,regularized=True))])
def data(n, scale, cens):
  t=np.round(rng.exponential(scale,n),1)+0.1
  c=np.round(rng.uniform(0,cens,n),1)+0.1
  time=np.minimum(t,c); ev=(t<=c).astype(int)
  return time.tolist(), ev.tolist()
for _ in range(3):
  ta,ea=data(25,10,25); tb,eb=data(30,6,25)
  A=stats.CensoredData(uncensored=[t for t,e in zip(ta,ea) if e],right=[t for t,e in zip(ta,ea) if not e])
  B=stats.CensoredData(uncensored=[t for t,e in zip(tb,eb) if e],right=[t for t,e in zip(tb,eb) if not e])
  r=stats.logrank(A,B)
  out['lr2'].append({'a':[ta,ea],'b':[tb,eb],'chi2':float(r.statistic**2),'p':float(r.pvalue)})
  res=stats.ecdf(A).sf
  out['km'].append({'t':ta,'e':ea,'q':res.quantiles.tolist(),'s':res.probabilities.tolist()})
g=[data(20,8,20),data(22,5,20),data(18,12,20)]
times=sorted(set(t for (T,E) in g for t,e in zip(T,E) if e))
m=2; OE=np.zeros(m); V=np.zeros((m,m))
for t in times:
  n=np.array([sum(1 for x in T if x>=t) for T,E in g],float)
  d=np.array([sum(1 for x,e in zip(T,E) if x==t and e) for T,E in g],float)
  N=n.sum(); D=d.sum()
  OE+= (d-D*n/N)[:m]
  if N>1:
    for i in range(m):
      for j in range(m):
        V[i,j]+= D*(N-D)/(N*N*(N-1))*n[i]*((N if i==j else 0)-n[j])
chi=float(OE@np.linalg.solve(V,OE))
out['lr3']={'groups':[[T,E] for T,E in g],'chi2':chi,'p':float(stats.chi2.sf(chi,2))}
json.dump(out,open('tests/numeric/survival.json','w'))
