"""Reference values for tests/geo.test.ts: map projections from PROJ (pyproj) and country areas from
GeographicLib (pyproj.Geod, Karney's algorithm), independent of the TypeScript code.

Run: python3 tests/geo/reference.py > tests/geo/reference.json
Needs: pip install pyproj mpmath (PROJ >= 9; eqc is ellipsoidal from PROJ 9 on).
"""
import json
import math
import os
import sys

import pyproj
from pyproj import Geod

HERE = os.path.dirname(os.path.abspath(__file__))
GEODATA = os.path.join(HERE, '..', '..', 'src', 'core', 'diagram', 'geodata')

# the same definitions as geo.ts makeProjection (spec → PROJ string)
CASES = [
    ({'name': 'equirectangular', 'lon0': 0, 'lat0': 0, 'parallels': [0]}, '+proj=eqc +lat_ts=0 +lat_0=0 +lon_0=0 +ellps=WGS84'),
    ({'name': 'equirectangular', 'lon0': 10, 'lat0': 0, 'parallels': [45]}, '+proj=eqc +lat_ts=45 +lat_0=0 +lon_0=10 +ellps=WGS84'),
    ({'name': 'robinson', 'lon0': 0, 'lat0': 0, 'parallels': []}, '+proj=robin +lon_0=0 +ellps=WGS84'),
    ({'name': 'robinson', 'lon0': 150, 'lat0': 0, 'parallels': []}, '+proj=robin +lon_0=150 +ellps=WGS84'),
    ({'name': 'mollweide', 'lon0': 0, 'lat0': 0, 'parallels': []}, '+proj=moll +lon_0=0 +ellps=WGS84'),
    ({'name': 'mollweide', 'lon0': -90, 'lat0': 0, 'parallels': []}, '+proj=moll +lon_0=-90 +ellps=WGS84'),
    ({'name': 'albers', 'lon0': -96, 'lat0': 23, 'parallels': [29.5, 45.5]}, '+proj=aea +lat_1=29.5 +lat_2=45.5 +lat_0=23 +lon_0=-96 +ellps=WGS84'),
    ({'name': 'albers', 'lon0': -75, 'lat0': -10, 'parallels': [-15, -3]}, '+proj=aea +lat_1=-15 +lat_2=-3 +lat_0=-10 +lon_0=-75 +ellps=WGS84'),
    ({'name': 'albers', 'lon0': 105, 'lat0': 0, 'parallels': [25, 47]}, '+proj=aea +lat_1=25 +lat_2=47 +lat_0=0 +lon_0=105 +ellps=WGS84'),
    ({'name': 'laea', 'lon0': 10, 'lat0': 52, 'parallels': []}, '+proj=laea +lat_0=52 +lon_0=10 +ellps=WGS84'),
    ({'name': 'laea', 'lon0': 38, 'lat0': 0, 'parallels': []}, '+proj=laea +lat_0=0 +lon_0=38 +ellps=WGS84'),
    ({'name': 'laea', 'lon0': 0, 'lat0': 90, 'parallels': []}, '+proj=laea +lat_0=90 +lon_0=0 +ellps=WGS84'),
    ({'name': 'laea', 'lon0': 0, 'lat0': -90, 'parallels': []}, '+proj=laea +lat_0=-90 +lon_0=0 +ellps=WGS84'),
]

LONS = [-180, -179.99, -135, -97.3, -60, -45, -20.5, -0.001, 0, 0.001, 12.34, 45, 60, 89.9, 120, 151.7, 179.99, 180]
LATS = [-90, -89.99, -89.9, -85, -72.5, -60, -45, -37.77, -30, -15, -5, -0.0001, 0, 0.0001, 2.5, 10, 25, 33.3, 45, 52.5, 60, 75, 80, 85, 89.9, 89.99, 90]


def points_for(spec):
    lon0, lat0 = spec['lon0'], spec['lat0']
    out = []
    for lon in LONS:
        for lat in LATS:
            lam = lon  # absolute longitude
            if spec['name'] == 'laea':
                # stay on the near side: within 100° of arc from the centre
                c = math.radians
                cosd = math.sin(c(lat0)) * math.sin(c(lat)) + math.cos(c(lat0)) * math.cos(c(lat)) * math.cos(c(lon - lon0))
                if cosd < math.cos(c(100)):
                    continue
            if spec['name'] == 'albers' and spec['parallels'][0] > 0 and lat == -90:
                continue  # the south pole is an arc for a northern cone: fine, but PROJ errors are noisy there
            out.append((lon, lat))
    return out


def projections():
    cases = []
    for spec, proj in CASES:
        p = pyproj.Proj(proj)
        pts = []
        for lon, lat in points_for(spec):
            x, y = p(lon, lat, errcheck=True)
            lo, la = p(x, y, inverse=True)
            # PROJ's inverse can fail on the edge (a pole of robin): kept as null
            inv = [lo, la] if math.isfinite(lo) and math.isfinite(la) else [None, None]
            pts.append([lon, lat, x, y] + inv)
        cases.append({'spec': spec, 'proj': proj, 'points': pts})
    return cases


def exact():
    """Points where PROJ itself is off by more than rounding (its Mollweide iteration stops at 1e-7 and snaps
    to the pole after 30 steps; its polar Lambert subtracts two nearly equal q values): 40-digit mpmath values
    from the defining formulas."""
    import mpmath as mp
    mp.mp.dps = 40
    a = mp.mpf(6378137)
    f = 1 / mp.mpf('298.257223563')
    e2 = f * (2 - f)
    e = mp.sqrt(e2)
    q = lambda s: (1 - e2) * (s / (1 - e2 * s * s) + mp.atanh(e * s) / e)
    rad = lambda d: mp.mpf(d) * mp.pi / 180
    out = []
    for lon, lat in ((-180, 90), (-180, 89.999), (30, 89.99), (-120, -89.9), (179.99, 89.5), (45, 60), (12.34, -0.0001)):
        k = mp.pi * mp.sin(rad(abs(lat)))
        lo, hi = mp.mpf(0), mp.pi  # 2θ + sin 2θ = π sin|φ| by bisection (monotonic), 200 halvings
        for _ in range(200):
            mid = (lo + hi) / 2
            if mid + mp.sin(mid) < k:
                lo = mid
            else:
                hi = mid
        th = (lo + hi) / 4 * (1 if lat >= 0 else -1)
        if abs(lat) == 90:
            th = mp.pi / 2 * (1 if lat > 0 else -1)  # the pole itself, exactly (bisection is cube-root conditioned there)
        out.append({'spec': {'name': 'mollweide', 'lon0': 0, 'lat0': 0, 'parallels': []}, 'lon': lon, 'lat': lat,
                    'x': float(a * 2 * mp.sqrt(2) / mp.pi * rad(lon) * mp.cos(th)), 'y': float(a * mp.sqrt(2) * mp.sin(th))})
    for lon, lat in ((-97.3, 89.99), (10, 89.9999), (150, 85), (-45, 60)):
        rho = a * mp.sqrt(q(1) - q(mp.sin(rad(lat))))
        out.append({'spec': {'name': 'laea', 'lon0': 0, 'lat0': 90, 'parallels': []}, 'lon': lon, 'lat': lat,
                    'x': float(rho * mp.sin(rad(lon))), 'y': float(-rho * mp.cos(rad(lon)))})
    # oblique and equatorial Lambert (Snyder 1987, eqs. 3-11, 3-12, 24-2…24-8), near the pole and elsewhere
    for lon0, lat0, lon, lat in ((10, 52, 89.9, 89.99), (10, 52, 45, 89.999), (10, 52, -20.5, 37.77), (38, 0, -45, -89.99), (38, 0, 60, 10)):
        b1 = mp.asin(q(mp.sin(rad(lat0))) / q(1))
        b = mp.asin(q(mp.sin(rad(lat))) / q(1))
        rq = a * mp.sqrt(q(1) / 2)
        m1 = mp.cos(rad(lat0)) / mp.sqrt(1 - e2 * mp.sin(rad(lat0)) ** 2)
        D = a * m1 / (rq * mp.cos(b1))
        dl = rad(lon - lon0)
        B = rq * mp.sqrt(2 / (1 + mp.sin(b1) * mp.sin(b) + mp.cos(b1) * mp.cos(b) * mp.cos(dl)))
        out.append({'spec': {'name': 'laea', 'lon0': lon0, 'lat0': lat0, 'parallels': []}, 'lon': lon, 'lat': lat,
                    'x': float(B * D * mp.cos(b) * mp.sin(dl)), 'y': float(B / D * (mp.cos(b1) * mp.sin(b) - mp.sin(b1) * mp.cos(b) * mp.cos(dl)))})
    for lat in (0.5, 33.3, 52.5, 89.9, 90, -71.2):
        m = a * (1 - e2) * mp.quad(lambda t: (1 - e2 * mp.sin(t) ** 2) ** mp.mpf(-1.5), [0, rad(lat)])
        out.append({'spec': {'name': 'equirectangular', 'lon0': 0, 'lat0': 0, 'parallels': [0]}, 'lon': 100, 'lat': lat,
                    'x': float(a * rad(100)), 'y': float(m)})
    return out


def decode(topo):
    """TopoJSON arcs, delta-decoded and transformed (independent of topojson-client)."""
    sx, sy = topo['transform']['scale']
    tx, ty = topo['transform']['translate']
    arcs = []
    for arc in topo['arcs']:
        x = y = 0
        pts = []
        for dx, dy in arc:
            x += dx
            y += dy
            pts.append((x * sx + tx, y * sy + ty))
        arcs.append(pts)

    def arc(i):
        return arcs[i] if i >= 0 else arcs[~i][::-1]

    def ring(idx):
        pts = []
        for k, i in enumerate(idx):
            a = arc(i)
            pts.extend(a if k == 0 else a[1:])
        return pts

    return ring


def country_polygons(topo, iso_n3):
    ring = decode(topo)
    for g in topo['objects']['countries']['geometries']:
        if g.get('id') == iso_n3:
            if g['type'] == 'Polygon':
                return [[ring(r) for r in g['arcs']]]
            return [[ring(r) for r in p] for p in g['arcs']]
    raise KeyError(iso_n3)


def densify(r, step=0.001):
    """Each edge (straight in lon/lat, the short way round in longitude) split into ceil(span / step) equal
    parts; closing repeat dropped. Longitudes stay continuous (may pass ±180), as Geod expects nothing else."""
    if r[0] == r[-1]:
        r = r[:-1]
    out = []
    n = len(r)
    x = r[0][0]
    for i in range(n):
        (x0, y0), (x1, y1) = r[i], r[(i + 1) % n]
        dx = (x1 - x0 + 180) % 360 - 180
        k = max(1, math.ceil(max(abs(dx), abs(y1 - y0)) / step))
        for j in range(k):
            out.append((x + dx * j / k, y0 + (y1 - y0) * j / k))
        x += dx
    return out


def area(geod, polys):
    total = 0.0
    whole = 4 * math.pi * geod.a ** 2 if geod.f == 0 else 510065621724088.5  # WGS84 total area (GeographicLib)
    for p in polys:
        s = 0.0
        for i, r in enumerate(p):
            d = densify(r)  # 0.001°: geodesic vs straight lon/lat edges then differ by < 1e-8 of the area
            a, _ = geod.polygon_area_perimeter([q[0] for q in d], [q[1] for q in d])
            a = abs(a)
            a = min(a, whole - a)  # a ring round a pole: its polar cap (the smaller side)
            s += a if i == 0 else -a
        # Antarctica at 1:50m is an annulus: exterior ring at -89.999 deg, the coast as its hole (caps: |small - big|)
        total += abs(s)
    return total


def areas():
    out = []
    wgs = Geod(ellps='WGS84')
    sphere = Geod(a=6378137.0, f=0.0)  # the sphere of eqc/robin/moll in PROJ with +ellps=WGS84
    for scale in ('110m', '50m'):
        with open(os.path.join(GEODATA, f'countries-{scale}.json')) as fh:
            topo = json.load(fh)
        for name, n3 in (('Peru', '604'), ('Kenya', '404'), ('Antarctica', '010'), ('Fiji', '242'), ('Russia', '643')):
            polys = country_polygons(topo, n3)
            out.append({'scale': scale, 'name': name, 'iso_n3': n3, 'ellipsoid': area(wgs, polys), 'sphere': area(sphere, polys)})
    return out


def geodesic():
    """Points on the WGS84 geodesic New York → Tokyo (pyproj Geod.npts, GeographicLib)."""
    g = Geod(ellps='WGS84')
    return {'from': [-74.006, 40.7128], 'to': [139.6917, 35.6895], 'points': g.npts(-74.006, 40.7128, 139.6917, 35.6895, 19)}


json.dump({'geodesic': geodesic(), 'pyproj': pyproj.__version__, 'proj': pyproj.proj_version_str, 'projections': projections(), 'exact': exact(), 'areas': areas()}, sys.stdout, indent=None)
sys.stdout.write('\n')
