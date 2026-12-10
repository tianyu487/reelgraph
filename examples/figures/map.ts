import { csv, diagram, frame, geo, graticule, label, mapScale, points } from 'reelgraph/diagram';

// capitals (WGS84, degrees; rounded to 0.01°)
const citiesCsv = `name,lon,lat
Lisbon,-9.14,38.72
Madrid,-3.70,40.42
Paris,2.35,48.86
Berlin,13.40,52.52
Rome,12.50,41.90
Warsaw,21.01,52.23
Stockholm,18.07,59.33`;

/**
 * A map of Europe in an equal-area conic projection (Albers, standard parallels 43°N and 62°N), with Natural
 * Earth outlines (public domain), a graticule named at the box's edges, a scale bar true along its parallel,
 * and a caption that writes the projection from the frame itself ({eu:projection}).
 */
export const europe = diagram({
  label: '欧洲地图（等积圆锥投影）',
  size: { width: 120, height: 88, unit: 'mm' },
  style: { textSize: 6 },
  alt: '欧洲地图，Albers 等积圆锥投影，标出七个首都，带经纬网标注和 500 km 比例尺。',
  data: { cities: csv(citiesCsv, { columns: { name: 'text', lon: 'deg', lat: 'deg' }, source: '各国首都坐标（WGS84）' }) },
  frames: {
    eu: frame({ box: [24, 3, 72], projection: { name: 'albers', parallels: [43, 62] }, lon: [-12, 32], lat: [35, 66] }),
  },
  objects: {
    countries: geo({ frame: 'eu', source: 'natural-earth:countries:50m', fill: '#E4E4E4', stroke: '#9A9A9A', width: 0.3 }),
    grid: graticule({ frame: 'eu', step: 10, labels: true, stroke: '#C8C8C8', width: 0.25 }),
    capitals: points({ frame: 'eu', data: 'cities', x: 'lon', y: 'lat', size: 3, fill: '#0072B2' }),
    bar: mapScale({ frame: 'eu', at: ['-9 deg', '44.5 deg'], length: '500 km' }),
    caption: label({
      at: ['6 mm', '78 mm'],
      text: '{eu:projection}.',
      size: 5,
      anchor: 'start',
    }),
    credit: label({ at: ['6 mm', '83 mm'], text: 'Scale bar true at 44.5°N along the parallel. Outlines: Natural Earth 1:50m (public domain).', size: 5, anchor: 'start' }),
  },
});
