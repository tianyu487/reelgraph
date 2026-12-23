/**
 * Static figures on the server: every diagram of a project drawn at its time,
 * as SVG with text as outlines (self-contained) and as SVG with text kept as
 * text plus the @font-face rules for the fonts it uses (for the PDF, where
 * Chrome embeds them). Loaded with Vite's ssrLoadModule by scripts/figure.mjs.
 */
import { resolveDoc, type Patch } from '../core/patch';
import type { VideoProject } from '../core/types';
import { buildFigure, buildScene, compileDiagram, markFaceSourcesSet, prepareDiagram, sceneToSvg, setFaceSources, type Scene, checkName } from '../core/diagram';
import { nodeFaceSources } from '../core/diagram/fonts-node';
import { faceOf, familyOf, type FaceSource } from '../core/diagram/text';
import { checkPreset, PRESETS } from '../core/diagram/presets';
import { run as runScan, scanRange } from '../core/diagram/scan';
import type { DiagramAsset } from '../core/diagram/types';
import { staticSubset } from './static-font';
import { fromSI, fromSIDelta } from '../core/expr';
import { siText } from '../core/expr/format';
import { colourAudit, layoutNotes, offPage, iconAudit, imageAudit, seriesRelations, markersOf, styleNotes } from '../core/diagram/audit';

/** Object id → type, for the colour audit. */
export const kindsOf = (asset: DiagramAsset) => Object.fromEntries(Object.entries(asset.objects ?? {}).map(([k, o]) => [k, (o as { type: string }).type]));

let ready = false;
const faces = () => nodeFaceSources(import.meta.url);

export interface Figure {
  id: string;
  label?: string;
  width: number;
  height: number;
  /** Text as outlines: looks the same everywhere, no fonts needed. */
  svgOutline: string;
  /** Text kept as text, with @font-face rules (base64) for the fonts it uses. */
  svgText: string;
  /** Errors that stop the export. */
  errors: string[];
  /** Colour screens (contrast, grayscale, red–green): suggestions, not failures. */
  suggestions: string[];
  /** Checks and preset rules that failed. */
  warnings: string[];
  checks: Scene['checks'];
}

/** The family name a static subset is installed under: one per bundled family and weight. */
const staticName = (family: string, weight: number, italic = false) => `ReelGraph ${family.includes('Mono') ? 'Mono' : family.includes('Serif') ? 'Serif' : family.includes('Carlito') ? 'Carlito' : family.includes('Source Sans') ? 'SourceSans' : 'Sans'} ${weight}${italic ? ' Italic' : ''}`;

/**
 * @font-face rules for the text of a scene: for every font file and weight used,
 * a static TrueType subset of exactly the characters needed (see static-font.ts).
 */
async function fontFaceRules(scene: Scene): Promise<string> {
  const used = new Map<string, Set<string>>(); // "family|weight" → characters
  for (const i of scene.items) {
    if (!i.text || i.aux) continue;
    const key = `${i.text.family}|${i.text.weight}|${i.text.italic ? 'i' : ''}`;
    const set = used.get(key) ?? new Set<string>();
    for (const ch of i.text.content) if (!/\s/.test(ch)) set.add(ch);
    used.set(key, set);
  }
  const fontkit = (await import('fontkit')) as { create(data: Uint8Array): unknown };
  const rules: string[] = [];
  for (const [key, chars] of used) {
    const [family, w, it] = key.split('|');
    const weight = Number(w);
    const italic = it === 'i';
    // every character from the file it was shaped with (Latin from Arimo, Chinese from Noto Sans SC)
    const byFace = new Map<FaceSource, string[]>();
    for (const ch of chars) {
      const face = faceOf(familyOf(family), ch.codePointAt(0)!, italic, weight);
      if (face) byFace.set(face, [...(byFace.get(face) ?? []), ch]);
    }
    for (const [source, mine] of byFace) {
      const raw = await source.load();
      const font = fontkit.create(raw instanceof Uint8Array ? raw : new Uint8Array(raw));
      // a static subset of a variable file; a file of one weight (Carlito) goes in whole, as it is: fontkit's
      // subsets of its composite glyphs are refused by Chrome (or fail), and the file is small (~30 kB)
      const whole = source.weight !== undefined;
      const data = whole ? (raw instanceof Uint8Array ? raw : new Uint8Array(raw)) : staticSubset(font as Parameters<typeof staticSubset>[0], weight, mine, staticName(family, weight, italic));
      const format = whole ? 'woff2' : 'truetype';
      const range = mine.map((ch) => `U+${ch.codePointAt(0)!.toString(16)}`).join(',');
      // declared italic, so the renderer uses this face as is (no slanting a face it takes for upright)
      rules.push(`@font-face{font-family:'${staticName(family, weight, italic)}';${italic ? 'font-style:italic;' : ''}src:url(data:font/${format === 'woff2' ? 'woff2' : 'ttf'};base64,${Buffer.from(data).toString('base64')}) format('${format}');unicode-range:${range};}`);
    }
  }
  return rules.length ? `  <style>${rules.join('')}</style>` : '';
}

export async function renderFigures(options: {
  project: VideoProject;
  patch?: Patch;
  ids?: string[];
  at?: number;
}): Promise<Figure[]> {
  if (!ready) {
    setFaceSources(faces());
    markFaceSourcesSet();
    ready = true;
  }
  const { doc } = resolveDoc(options.project.doc, options.patch ?? {});
  const diagrams = Object.entries(doc.assets).filter(([, a]) => a.type === 'diagram') as [string, DiagramAsset][];
  const wanted = options.ids?.length ? options.ids : diagrams.map(([id]) => id);
  const out: Figure[] = [];
  for (const id of wanted) {
    const asset = diagrams.find(([k]) => k === id)?.[1];
    if (!asset) {
      out.push({ id, width: 0, height: 0, svgOutline: '', svgText: '', suggestions: [], errors: [`没有名为 ${id} 的图示（有：${diagrams.map(([k]) => k).join('、') || '无'}）`], warnings: [], checks: [] });
      continue;
    }
    const compiled = compileDiagram(asset);
    const errors = [...compiled.errors];
    let scene: Scene | null = null;
    if (!errors.length) {
      await prepareDiagram(compiled);
      // the layout is settled by drawing; what does not fit is found there
      if (compiled.errors.length) errors.push(...compiled.errors);
      else {
        scene = options.at === undefined ? buildFigure(compiled) : buildScene(compiled, options.at);
        errors.push(...scene.errors);
      }
    }
    const warnings: string[] = [];
    if (scene) {
      for (const c of scene.checks) if (!c.ok) warnings.push(`检查未通过（${checkName(c.index)}）：${c.message}`);
      // the figure must be right for every allowed parameter value, not only the current ones
      const t = options.at ?? asset.at ?? 0;
      const range = runScan(scanRange(compiled, { times: [t] }));
      for (const p of range.unbounded) warnings.push(`参数 ${p} 出现在检查里，但没有取值范围（min–max），无法检查整个范围`);
      for (const f of range.failures) {
        if (!scene.checks.find((c) => c.index === f.check.index)?.ok) continue; // already reported above
        warnings.push(`取值范围内检查未通过（${checkName(f.check.index)}）：${f.where} 时，${f.check.message}`);
      }
      if (asset.preset) {
        if (!PRESETS[asset.preset]) errors.push(`没有名为 ${asset.preset} 的期刊预设`);
        // PDF keeps text as text; the SVG and PNG are outlines. Check what the PDF will be.
        else warnings.push(...checkPreset(asset.preset, scene, 'font'));
      }
    }
    // icons: the credit the licence asks for (a suggestion: it may well be in the legend), share-alike (a warning)
    const iconNotes = scene && compiled.icons?.length ? iconAudit(compiled.icons, (scene.texts ?? []).map((t) => t.content).join('\n')) : [];
    warnings.push(...iconNotes.filter((x) => x.includes('相同方式共享')));
    const meta = { title: asset.label ?? id, desc: asset.alt };
    out.push({
      id,
      label: asset.label,
      width: asset.size.width,
      height: asset.size.height,
      svgOutline: scene ? sceneToSvg(scene, { ...meta, text: 'outline' }) : '',
      svgText: scene ? sceneToSvg(scene, { ...meta, text: 'font', head: await fontFaceRules(scene), fontName: staticName }) : '',
      errors,
      warnings,
      suggestions: scene ? [...(compiled.notes ?? []), ...(compiled.layout?.notes ?? []), ...offPage(scene), ...layoutNotes(scene, compiled.asset), ...styleNotes(scene, compiled.asset), ...imageAudit(scene), ...colourAudit(scene, kindsOf(compiled.asset), seriesRelations(compiled.asset), markersOf(compiled.asset)), ...iconNotes.filter((x) => !x.includes('相同方式共享'))] : [],
      checks: scene?.checks ?? [],
    });
  }
  return out;
}

/**
 * The values of a diagram's quantities at one time, for programs outside ReelGraph (a Manim scene
 * that must show the same numbers): parameters (with manual edits from canvas.json), derived
 * quantities, ODE states and events, fitted parameters. Each in SI and in the unit it is shown in.
 */
export async function diagramValues(options: { project: VideoProject; patch?: Patch; id: string; at?: number }) {
  if (!ready) {
    setFaceSources(faces());
    markFaceSourcesSet();
    ready = true;
  }
  const { doc } = resolveDoc(options.project.doc, options.patch ?? {});
  const asset = doc.assets[options.id];
  if (!asset || asset.type !== 'diagram') {
    const ids = Object.entries(doc.assets).filter(([, a]) => a.type === 'diagram').map(([k]) => k);
    throw new Error(`没有名为 ${options.id} 的图示（有：${ids.join('、') || '无'}）`);
  }
  const c = compileDiagram(asset as DiagramAsset);
  if (c.errors.length) throw new Error(c.errors.join('\n'));
  const t = options.at ?? (asset as DiagramAsset).at ?? 0;
  const values = c.model.evaluate(t);
  const quantities: Record<string, { kind: string; si: number; value: number; unit: string; uncertainty?: number; label?: string }> = {};
  for (const q of c.model.quantities.values()) {
    const si = values[q.name];
    if (typeof si !== 'number') continue;
    // the unit the number is in: the declared one, else the SI unit of its dimension ('' only for pure numbers)
    const unit = q.show.text || siText(q.dims);
    // a fitted parameter's standard uncertainty, in the same unit
    let unc: number | undefined;
    try {
      const u = q.kind === 'fit' ? c.model.uncertainty(q.name, values) : undefined;
      if (u !== undefined && Number.isFinite(u)) unc = Number(fromSIDelta(u, q.show).toPrecision(15));
    } catch {
      unc = undefined;
    }
    quantities[q.name] = { kind: q.kind, si, value: Number(fromSI(si, q.show).toPrecision(15)), unit, ...(unc !== undefined ? { uncertainty: unc } : {}), ...(q.label ? { label: q.label } : {}) };
  }
  return { diagram: options.id, t, quantities };
}
