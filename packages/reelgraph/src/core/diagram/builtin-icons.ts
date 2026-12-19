/**
 * Built-in line icons for method figures (data, models, people, media, tools), drawn for ReelGraph
 * (licence 'own': no credit line). 24 × 24 units, strokes 1.8 wide with round ends, in one colour that
 * the icon object chooses (`stroke`, default a dark gray), with its closed shapes filled when it gives a `fill`. Used by name in an `icon` object when the
 * diagram's `icons` has no icon of that name.
 */

const C = 'CURRENT';
const F = 'FILLING';
const line = (body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><g fill="${F}" stroke="${C}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${body}</g></svg>`;
const solid = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><g fill="${C}" stroke="none">${body}</g></svg>`;

export const BUILTIN_ICONS: Record<string, string> = {
  database: line('<ellipse cx="12" cy="5.5" rx="7.5" ry="2.8"/><path d="M4.5 5.5v13c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8v-13"/><path d="M4.5 12c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8"/>'),
  document: line('<path d="M6 2.5h8l4.5 4.5v14.5h-12.5z"/><path d="M14 2.5v4.5h4.5"/><path d="M9 12h6.5M9 15.5h6.5M9 19h4"/>'),
  image: line('<rect x="3" y="4" width="18" height="16" rx="1.5"/><circle cx="8.5" cy="9" r="1.8"/><path d="M3.5 18l5.5-5.5 4 4 3-3 4.5 4.5"/>'),
  text: line('<path d="M4 6h16M4 10h16M4 14h16M4 18h10"/>'),
  chat: line('<path d="M4 5h16v11h-9l-4.5 3.5v-3.5h-2.5z"/><path d="M8 9.5h8M8 12.5h5"/>'),
  user: line('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/>'),
  users: line('<circle cx="9" cy="8.5" r="3.5"/><path d="M2.5 20.5c0-3.8 2.9-6 6.5-6s6.5 2.2 6.5 6"/><path d="M15.5 5.2a3.5 3.5 0 0 1 0 6.6M17.5 14.8c2.4.6 4 2.6 4 5.7"/>'),
  robot: line('<rect x="4.5" y="8" width="15" height="11" rx="2"/><path d="M12 8V4.5"/><circle cx="12" cy="3.5" r="1"/><circle cx="9" cy="13" r="1.2"/><circle cx="15" cy="13" r="1.2"/><path d="M9.5 16.5h5M2.5 12v4M21.5 12v4"/>'),
  model: line('<path d="M12 2.5l8.5 4.8v9.4L12 21.5l-8.5-4.8V7.3z"/><path d="M3.5 7.3L12 12l8.5-4.7M12 12v9.5"/>'),
  layers: line('<path d="M12 3l9 4.5-9 4.5-9-4.5z"/><path d="M3 12l9 4.5 9-4.5"/><path d="M3 16.5l9 4.5 9-4.5"/>'),
  network: line('<circle cx="5" cy="6" r="2"/><circle cx="5" cy="18" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="6" r="2"/><circle cx="19" cy="18" r="2"/><path d="M6.7 7l3.6 3.9M6.7 17l3.6-3.9M13.7 10.9L17.3 7M13.7 13.1l3.6 3.9"/>'),
  brain: line('<path d="M12 4.5c-1-1.5-4-1.6-5 .5-2.2.2-3.3 2.5-2.4 4.3-1.7 1.2-1.6 3.9.2 4.9-.6 2.4 1.3 4.6 3.7 4.2.8 1.6 2.6 2.2 3.5 1.1z"/><path d="M12 4.5c1-1.5 4-1.6 5 .5 2.2.2 3.3 2.5 2.4 4.3 1.7 1.2 1.6 3.9-.2 4.9.6 2.4-1.3 4.6-3.7 4.2-.8 1.6-2.6 2.2-3.5 1.1z"/><path d="M12 4.5v15"/>'),
  gear: line('<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/><circle cx="12" cy="12" r="6.5"/>'),
  search: line('<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5l5.5 5.5"/>'),
  lightbulb: line('<path d="M9 17.5h6M10 21h4"/><path d="M8.5 14.5C6.8 13.3 5.5 11.4 5.5 9.2a6.5 6.5 0 0 1 13 0c0 2.2-1.3 4.1-3 5.3v3h-7z"/>'),
  globe: line('<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><ellipse cx="12" cy="12" rx="4" ry="9"/>'),
  cloud: line('<path d="M7 18.5h10.5a4 4 0 0 0 .4-8 6 6 0 0 0-11.5-1.3A4.7 4.7 0 0 0 7 18.5z"/>'),
  server: line('<rect x="3.5" y="3.5" width="17" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="17" height="7" rx="1.5"/><path d="M7 7h.01M7 17h.01M11 7h6M11 17h6"/>'),
  chart: line('<path d="M3.5 3.5v17h17"/><path d="M8 16.5v-5M12.5 16.5v-9M17 16.5v-6"/>'),
  code: line('<path d="M8.5 7L3.5 12l5 5M15.5 7l5 5-5 5M13.5 4.5l-3 15"/>'),
  camera: line('<path d="M3 8h4l2-2.5h6L17 8h4v11.5H3z"/><circle cx="12" cy="13.5" r="3.5"/>'),
  video: line('<rect x="3" y="4.5" width="18" height="15" rx="1.5"/><path d="M10 9v6l5-3z"/>'),
  audio: line('<path d="M3 12h1.5M6.5 8v8M10 4.5v15M13.5 9v6M17 6.5v11M20.5 12H21"/>'),
  microphone: line('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M9 21h6"/>'),
  table: line('<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M3 9h18M3 14.5h18M9.5 4v16M15 4v16"/>'),
  folder: line('<path d="M3 6.5V19h18V8.5h-9l-2-2.5H3z"/>'),
  check: line('<circle cx="12" cy="12" r="9"/><path d="M7.5 12.5l3 3 6-6.5"/>'),
  cross: line('<circle cx="12" cy="12" r="9"/><path d="M8.5 8.5l7 7M15.5 8.5l-7 7"/>'),
  warning: line('<path d="M12 3.5L21.5 20h-19z"/><path d="M12 10v4.5M12 17.3h.01"/>'),
  star: line('<path d="M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z"/>'),
  snowflake: line('<path d="M12 2.5v19M3.8 7.2l16.4 9.6M3.8 16.8l16.4-9.6"/><path d="M9.5 4L12 6l2.5-2M9.5 20l2.5-2 2.5 2M4.2 10.4l3-.9-.8-3M19.8 13.6l-3 .9.8 3M4.2 13.6l3 .9-.8 3M19.8 10.4l-3-.9.8-3"/>'),
  fire: solid('<path d="M12 22c-4 0-7-2.8-7-6.6 0-3.2 2-5.2 3.6-7 1-1.1 1.9-2.5 2-4.9 2.6 1.6 4 4.1 3.8 6.6.7-.4 1.4-1.2 1.6-2.3 1.6 1.5 3 3.9 3 6.9C19 18.9 16 22 12 22zm0-2.3c1.8 0 3-1.2 3-2.8 0-1.5-.9-2.6-1.8-3.6-.3 1-.9 1.5-1.6 1.8.2-1.4-.3-2.6-1.3-3.5-.1 1.3-.6 2.1-1.2 2.8-.7.8-1.1 1.6-1.1 2.6 0 1.5 1.3 2.7 4 2.7z" fill-rule="evenodd"/>'),
  lock: line('<rect x="5" y="10.5" width="14" height="10.5" rx="1.5"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3M12 14.5v3"/>'),
  filter: line('<path d="M3.5 4.5h17l-6.5 8v6.5l-4 2V12.5z"/>'),
  clock: line('<circle cx="12" cy="12" r="9"/><path d="M12 7v5.5l3.5 2"/>'),
  tag: line('<path d="M3.5 3.5h8l9 9-8 8-9-9z"/><circle cx="8" cy="8" r="1.5"/>'),
  link: line('<path d="M10 14a4 4 0 0 0 5.7 0l3.6-3.6a4 4 0 0 0-5.7-5.7L12 6.3"/><path d="M14 10a4 4 0 0 0-5.7 0l-3.6 3.6a4 4 0 0 0 5.7 5.7l1.6-1.6"/>'),
  eye: line('<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  play: line('<circle cx="12" cy="12" r="9"/><path d="M10 8.5v7l5.5-3.5z"/>'),
  target: line('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>'),
  tool: line('<path d="M14.5 6.5a4 4 0 0 0 5 5L12 19a2.1 2.1 0 0 1-3-3l7.5-7.5a4 4 0 0 0-2-2z"/><path d="M14.5 6.5l3-3a4 4 0 0 1 2.5 5"/>'),
  web: line('<rect x="3" y="4" width="18" height="16" rx="1.5"/><path d="M3 8.5h18M6 6.3h.01M8.5 6.3h.01"/>'),
  phone: line('<rect x="6.5" y="2.5" width="11" height="19" rx="2"/><path d="M11 18.5h2"/>'),
  car: line('<path d="M3.5 16.5v-4l2-5h13l2 5v4z"/><circle cx="7.5" cy="17" r="1.8"/><circle cx="16.5" cy="17" r="1.8"/><path d="M3.5 12.5h17"/>'),
  arm: line('<path d="M4 21h9M8.5 21v-2.5L6.5 11l8-4"/><circle cx="6.5" cy="11" r="1.6"/><circle cx="14.5" cy="7" r="1.6"/><path d="M16 6l3-1.5M16 8l3 1.5M19 4.5l1.5 1.5M19 9.5l1.5-1.5"/>'),
  molecule: line('<circle cx="6" cy="7" r="2.3"/><circle cx="17.5" cy="6" r="2.3"/><circle cx="12" cy="17.5" r="2.3"/><path d="M8.2 7.8l7-1.3M7.3 9l3.6 6.5M16.5 8.1l-3.5 7.3"/>'),
  dna: line('<path d="M7 2.5c0 5 10 5 10 10s-10 5-10 10M17 2.5c0 5-10 5-10 10s10 5 10 10"/><path d="M8.5 5.5h7M8.5 19.5h7M9 9.5h6M9 15.5h6"/>'),
};

/** The licence of every built-in icon: drawn for ReelGraph, nothing to credit. */
export const BUILTIN_LICENSE = 'own';

/** A built-in icon's SVG in a colour. */
/** The icon's SVG in `color`; `fill` paints its closed shapes (a solid, clip-art look), default none. */
export function builtinIcon(name: string, color: string, fill = 'none'): string | undefined {
  const svg = BUILTIN_ICONS[name];
  return svg && svg.split(C).join(color).split(F).join(fill);
}
