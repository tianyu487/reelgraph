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

out = {
    "source": "mpmath %s, mp.dps = 50" % mp.__version__,
    "bessel": [[float(x), float(mp.besselj(0, x)), float(mp.besselj(1, x))] for x in xs_bessel],
    "fresnel": [[float(x), float(mp.fresnelc(x)), float(mp.fresnels(x))] for x in xs_fresnel],
    "ellip": [[float(m), float(mp.ellipk(m)), float(mp.ellipe(m))] for m in ms],
}
print(json.dumps(out, indent=1))
