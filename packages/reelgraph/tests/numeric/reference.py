"""Reference values for tests/numeric.test.ts, computed with mpmath at 50 digits.

Run: python3 tests/numeric/reference.py > tests/numeric/reference.json
Inputs are doubles; each output is the double nearest to the exact value.
"""
import json
import mpmath as mp

mp.mp.dps = 50

xs_bessel = [0.001, 0.1, 0.5, 1, 2, 2.4048255576957728, 3.8317059702075123, 5, 7.0155866698156187, 8,
             10, 12, 15, 20, 24.9, 25, 25.1, 30, 50, 100, 300, 1000, 5000, -3.3]
xs_bessel += [i * 0.37 for i in range(1, 200)]
xs_fresnel = [0.0001, 0.01, 0.3, 0.7, 1, 1.4, 1.5, 1.50001, 1.6, 2, 2.5, 3, 4, 5, 7.5, 10, 20, 50, 100, -1.2, -4]
xs_fresnel += [i * 0.05 for i in range(1, 200)]
ms = [0, 1e-12, 1e-6, 0.01, 0.1, 0.25, 0.5, 0.7, 0.9, 0.99, 0.999999, -0.5, -10, -1000]
# pendulum amplitudes 5°…179°: m = sin²(θ0/2), rounded to a double first so the reference is for that exact input
ms += [float(mp.sin(mp.mpf(a) * mp.pi / 360) ** 2) for a in (5, 30, 60, 90, 120, 150, 170, 179)]

# distributions: standard normal and Student's t (cdf and quantiles), for confidence bands
def tcdf(t, nu):
    t = mp.mpf(t); nu = mp.mpf(nu)
    tail = mp.betainc(nu / 2, mp.mpf(1) / 2, 0, nu / (nu + t * t), regularized=True) / 2
    return 1 - tail if t > 0 else tail

def tq(p, nu):
    p = mp.mpf(p)
    if p == mp.mpf(1) / 2:
        return mp.mpf(0)
    if p < mp.mpf(1) / 2:
        return -tq(1 - p, nu)
    hi = mp.mpf(1)
    while tcdf(hi, nu) < p:
        hi *= 2
    lo = mp.mpf(0)
    for _ in range(190):  # bisection: 2^-190 of the bracket, far below 50 digits
        mid = (lo + hi) / 2
        if tcdf(mid, nu) < p:
            lo = mid
        else:
            hi = mid
    return (lo + hi) / 2

zs = [-8, -5, -3, -1.96, -1, -0.3, 0.001, 0.5, 1, 1.644853626951, 2, 3, 4.5, 6]
ps = [0.001, 0.025, 0.05, 0.1, 0.3, 0.6, 0.8, 0.84134474606854293, 0.9, 0.95, 0.975, 0.99, 0.995, 0.9995]
nus = [1, 2, 3, 4.5, 7, 10, 23, 30, 100, 1000]
ts = [-6, -2.5, -0.7, 0.4, 1, 2.0, 3.5, 12]

out = {
    "source": "mpmath %s, mp.dps = 50" % mp.__version__,
    "bessel": [[float(x), float(mp.besselj(0, x)), float(mp.besselj(1, x))] for x in xs_bessel],
    "fresnel": [[float(x), float(mp.fresnelc(x)), float(mp.fresnels(x))] for x in xs_fresnel],
    "ellip": [[float(m), float(mp.ellipk(m)), float(mp.ellipe(m))] for m in ms],
    "normalCdf": [[float(z), float(mp.ncdf(z))] for z in zs],
    "normalQuantile": [[float(p), float(mp.sqrt(2) * mp.erfinv(2 * mp.mpf(p) - 1))] for p in ps],
    "studentCdf": [[float(t), float(nu), float(tcdf(t, nu))] for t in ts for nu in nus],
    "studentQuantile": [[float(p), float(nu), float(tq(p, nu))] for p in ps for nu in nus],
}
print(json.dumps(out, indent=1))
