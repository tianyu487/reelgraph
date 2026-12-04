/**
 * Baking: writing manual canvas edits into the source of project/video.tsx.
 *
 * The source is ordinary TypeScript, so this does not try to understand all of
 * it. It finds the `defineVideo({...})` call and walks down from there through
 * object literals and the helper calls (`scene(...)`, `layer(...)`, ...). Where
 * that leads to the value a change is about, the value is rewritten in place,
 * which keeps the rest of the file exactly as written. Where it does not (a
 * shared constant, a computed key, a spread), the enclosing element is written
 * out again from its final value, reusing the original text of every part that
 * did not change. Where even that is impossible, the change is left alone and
 * stays in canvas.json.
 *
 * This module only produces new source text. The caller evaluates it and takes
 * `diff(new code, intended video)` as the new canvas.json, so a wrong rewrite
 * can never change the video: at worst a change is not baked.
 */
import ts from 'typescript';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const getIn = (obj, path) => path.reduce((cur, key) => (isObj(cur) ? cur[key] : undefined), obj);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ------------------------------------------------------------------ printing values as code

const IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const printKey = (key) => (IDENT.test(key) || /^(0|[1-9]\d*)$/.test(key) ? key : printString(key));
const printString = (s) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n').replace(/\r/g, '\\r')}'`;

/** Lays out `{ a, b }` or `[a, b]` on one line when it fits, otherwise one entry per line. */
function wrap(open, close, parts, indent) {
  if (parts.length === 0) return open + close;
  const inline = `${open}${open === '{' ? ' ' : ''}${parts.join(', ')}${open === '{' ? ' ' : ''}${close}`;
  if (inline.length + indent.length <= 100 && !inline.includes('\n')) return inline;
  const inner = indent + '  ';
  return `${open}\n${parts.map((p) => inner + p).join(',\n')},\n${indent}${close}`;
}

/** A plain value as source code. `indent` is the indentation of the line the value starts on. */
export function printValue(value, indent = '') {
  if (typeof value === 'string') return printString(value);
  if (value === null || typeof value !== 'object') return String(value);
  const inner = indent + '  ';
  if (Array.isArray(value)) return wrap('[', ']', value.map((v) => printValue(v, inner)), indent);
  return wrap('{', '}', Object.entries(value).map(([k, v]) => `${printKey(k)}: ${printValue(v, inner)}`), indent);
}

// ------------------------------------------------------------------ finding values in the source

const BLOCKED = Symbol('blocked');

/**
 * Where each helper keeps a field of the element it builds:
 * `{ arg }` = that argument is the value, `{ arg, key }` = a property of that
 * argument, `{ arg, flat }` = the field's own properties live directly in that argument.
 */
const HELPERS = {
  text: (key) => (key === 'text' ? { arg: 0 } : { arg: 1, key }),
  image: (key) => (key === 'src' ? { arg: 0 } : { arg: 1, key }),
  video: (key) => (key === 'src' ? { arg: 0 } : { arg: 1, key }),
  audio: (key) => (key === 'src' ? { arg: 0 } : { arg: 1, key }),
  component: (key) => (key === 'component' ? { arg: 0 } : key === 'props' ? { arg: 1 } : { arg: 2, key }),
  captions: (key) => (key === 'cues' ? BLOCKED : { arg: 1, key }), // lines are given as a list or as file text
  scene: (key) => ({ arg: 0, key }),
  layer: (key) => (key === 'asset' ? { arg: 0 } : { arg: 1, key }),
  audioLayer: (key) =>
    key === 'asset' ? { arg: 0 } : key === 'start' || key === 'duration' ? { arg: 1, key } : key === 'media' ? { arg: 1, flat: true } : BLOCKED,
  track: (key) => (key === 'asset' ? { arg: 0 } : key === 'media' ? { arg: 1, flat: true } : { arg: 1, key }),
};

function unwrap(node) {
  while (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isNonNullExpression(node) ||
    (ts.isSatisfiesExpression && ts.isSatisfiesExpression(node))
  ) {
    node = node.expression;
  }
  return node;
}

/** The name of a property as a string, or null when it is only known at run time. */
function nameOf(prop) {
  if (ts.isSpreadAssignment(prop) || !prop.name) return null;
  const n = prop.name;
  if (ts.isIdentifier(n) || ts.isStringLiteral(n)) return n.text;
  if (ts.isNumericLiteral(n)) return String(Number(n.text));
  if (ts.isComputedPropertyName(n)) {
    const e = unwrap(n.expression);
    if (ts.isStringLiteral(e)) return e.text;
    if (ts.isNumericLiteral(e)) return String(Number(e.text));
  }
  return null;
}

const blocked = (reason) => ({ blocked: reason });

/**
 * Follows a document path down the syntax tree. Result is one of
 *   { node, prop? }      the expression that holds the value (prop: the property it sits in)
 *   { shorthand: prop }  the value is a `{ name }` shorthand, i.e. a variable shared with other code
 *   { missing: { object, key } }  the object is there, the key is not
 *   { blocked: reason }  cannot be followed
 */
function descend(node, path, prop) {
  node = unwrap(node);
  if (path.length === 0) return { node, prop };
  const [key, ...rest] = path;

  if (ts.isObjectLiteralExpression(node)) {
    let uncertain = false;
    for (const p of node.properties) {
      const name = nameOf(p);
      if (name === null) uncertain = true;
      if (name !== key) continue;
      if (ts.isShorthandPropertyAssignment(p)) {
        return rest.length === 0 ? { shorthand: p } : blocked(`「${key}」是一个共用的变量`);
      }
      if (!ts.isPropertyAssignment(p)) return blocked(`「${key}」不是普通的属性`);
      return descend(p.initializer, rest, p);
    }
    if (uncertain) return blocked('这里有展开语法或运行时才确定的键');
    return rest.length === 0 ? { missing: { object: node, key } } : blocked(`源码里没有写「${key}」`);
  }

  if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && HELPERS[node.expression.text]) {
    const helper = node.expression.text;
    const where = HELPERS[helper](key);
    if (where === BLOCKED) return blocked(`${helper}() 的「${key}」不是逐项写在源码里的`);
    const arg = node.arguments[where.arg];
    if (!arg) return blocked(`${helper}() 没有写第 ${where.arg + 1} 个参数`);
    if (where.key !== undefined) return descend(arg, [where.key, ...rest]);
    if (where.flat) return rest.length === 0 ? blocked(`${helper}() 的「${key}」是摊开写的`) : descend(arg, rest);
    return descend(arg, rest);
  }

  return blocked(`这里不是直接写出的值：${node.getText().slice(0, 40)}`);
}

// ------------------------------------------------------------------ the bake

/** The element a change belongs to: an asset, a layer, a scene or a track. Null for top-level settings. */
function elementOf(path) {
  if (path[0] === 'scenes' && path[2] === 'layers' && path.length >= 4) return path.slice(0, 4);
  if ((path[0] === 'assets' || path[0] === 'scenes' || path[0] === 'tracks') && path.length >= 2) return path.slice(0, 2);
  return null;
}

/**
 * @param {object} input
 * @param {string} input.source   Text of project/video.tsx.
 * @param {object} input.base     The document that source defines now.
 * @param {object} input.final    The document the video should be (code + canvas edits).
 * @param {{path: string[], value: unknown}[]} input.changes  What differs, one entry per field (see listChanges).
 * @returns {{ source: string, baked: string[][], kept: { path: string[], reason: string }[] }}
 */
export function bakeSource({ source, base, final, changes }) {
  const sf = ts.createSourceFile('video.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let root = null;
  const visit = (node) => {
    if (!root && ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'defineVideo') {
      const arg = node.arguments[0] && unwrap(node.arguments[0]);
      if (arg && ts.isObjectLiteralExpression(arg)) root = arg;
    }
    if (!root) ts.forEachChild(node, visit);
  };
  visit(sf);
  if (!root) {
    return { source, baked: [], kept: changes.map((c) => ({ path: c.path, reason: '没有找到 defineVideo({ ... }) 调用' })) };
  }

  const text = (node) => source.slice(node.getStart(sf), node.getEnd());
  const lineIndent = (pos) => /^[ \t]*/.exec(source.slice(source.lastIndexOf('\n', pos - 1) + 1))[0];
  const find = (path) => descend(root, path);

  const used = new Set(); // helpers the new code calls, to complete the import
  const edits = []; // { start, end, text }
  const inserts = new Map(); // object literal -> [{ key, code }]
  const containers = new Map(); // objects that have to be created to hold new elements
  const baked = [];
  const kept = [];

  // ---- writing elements out again, keeping the original text of what did not change

  /** Source for the value at `path`: the original text when it is unchanged and can be found, else `otherwise()`. */
  const reuse = (path, otherwise) => {
    const value = getIn(final, path);
    if (getIn(base, path) !== undefined && same(value, getIn(base, path))) {
      const at = find(path);
      if (at.node) return text(at.node);
      if (at.shorthand) return at.shorthand.name.text;
    }
    return otherwise(value);
  };
  const plain = (path, indent) => reuse(path, (v) => printValue(v, indent));
  const fields = (path, keys, indent) =>
    keys.filter((k) => getIn(final, [...path, k]) !== undefined).map((k) => `${printKey(k)}: ${plain([...path, k], indent + '  ')}`);
  const options = (parts, indent) => wrap('{', '}', parts, indent);
  const call = (name, args) => {
    used.add(name);
    return `${name}(${args.filter((a) => a !== null).join(', ')})`;
  };
  const extra = (path, indent) => {
    const label = fields(path, ['label'], indent);
    return label.length ? options(label, indent) : null;
  };

  const assetCode = (path, indent) =>
    reuse(path, (asset) => {
      if (asset.type === 'text') return call('text', [plain([...path, 'text'], indent), extra(path, indent)]);
      if (asset.type === 'component') {
        const more = extra(path, indent);
        const props = plain([...path, 'props'], indent);
        return call('component', [plain([...path, 'component'], indent), more || props !== '{}' ? props : null, more]);
      }
      if (asset.type === 'captions') {
        const lines = Object.entries(asset.cues)
          .map(([key, cue]) => ({ start: Number(key) / 1000, end: cue.end, text: cue.text }))
          .sort((a, b) => a.start - b.start);
        const inner = indent + '  ';
        const list = lines.length ? `[\n${lines.map((l) => `${inner}  ${printValue(l)},\n`).join('')}${inner}]` : '[]';
        const more = extra(path, inner);
        used.add('captions');
        return more ? `captions(\n${inner}${list},\n${inner}${more},\n${indent})` : `captions(${list.replace(/\n  /g, '\n')})`;
      }
      return call(asset.type, [plain([...path, 'src'], indent), extra(path, indent)]); // image, video, audio
    });

  const BOX_KEYS = ['x', 'y', 'w', 'h'];
  const LAYER_KEYS = ['rotation', 'opacity', 'scale', 'z', 'style', 'media', 'start', 'duration', 'enter', 'exit', 'animFrames', 'keyframes'];
  const layerCode = (path, indent) =>
    reuse(path, (layer) => {
      // The box reads best on one line, as people write it.
      const box = fields(path, BOX_KEYS, indent).join(', ');
      const other = Object.keys(layer).filter((k) => k !== 'asset' && !BOX_KEYS.includes(k) && !LAYER_KEYS.includes(k));
      const parts = [...(box ? [box] : []), ...fields(path, LAYER_KEYS, indent), ...fields(path, other, indent)];
      return call('layer', [plain([...path, 'asset'], indent), options(parts, indent)]);
    });

  const sceneCode = (path, indent) =>
    reuse(path, (scene) => {
      const inner = indent + '  ';
      const parts = fields(path, ['label', 'duration', 'background', 'transition'], indent);
      const layers = Object.keys(scene.layers ?? {}).map((id) => `${printKey(id)}: ${layerCode([...path, 'layers', id], inner + '  ')}`);
      parts.push(`layers: ${layers.length ? `{\n${layers.map((l) => `${inner}  ${l},\n`).join('')}${inner}}` : '{}'}`);
      used.add('scene');
      return `scene({\n${parts.map((p) => `${inner}${p},\n`).join('')}${indent}})`;
    });

  const trackCode = (path, indent) =>
    reuse(path, (track) => {
      const parts = fields(path, ['start', 'duration', 'x', 'y', 'w', 'h', 'style'], indent);
      for (const key of Object.keys(track.media ?? {})) parts.push(`${printKey(key)}: ${plain([...path, 'media', key], indent + '  ')}`);
      return call('track', [plain([...path, 'asset'], indent), parts.length ? options(parts, indent) : null]);
    });

  const elementCode = (path, indent) =>
    path[0] === 'assets' ? assetCode(path, indent) : path[0] === 'tracks' ? trackCode(path, indent) : path.length === 4 ? layerCode(path, indent) : sceneCode(path, indent);

  // ---- single edits

  const replaceAt = (at, code) => {
    if (at.node) edits.push({ start: at.node.getStart(sf), end: at.node.getEnd(), text: code });
    else edits.push({ start: at.shorthand.getStart(sf), end: at.shorthand.getEnd(), text: `${at.shorthand.name.text}: ${code}` });
  };

  const removeProp = (prop) => {
    const all = prop.parent.properties;
    const i = all.indexOf(prop);
    let end = prop.getEnd();
    const after = /^\s*,/.exec(source.slice(end));
    if (after) end += after[0].length;
    // The last property of `{ a, b }` takes the comma before it with it.
    const start = !after && i > 0 ? all[i - 1].getEnd() : prop.getFullStart();
    edits.push({ start, end, text: '' });
  };

  const addProp = (object, key, code) => {
    if (!inserts.has(object)) inserts.set(object, []);
    inserts.get(object).push({ key, code });
  };

  /** Indentation that a new property of this object literal should get. */
  const propIndent = (object) => {
    const last = object.properties[object.properties.length - 1];
    return last ? lineIndent(last.getStart(sf)) : lineIndent(object.getStart(sf)) + '  ';
  };

  /** Try to write one field. Returns null on success, or the reason it could not be done. */
  const writeLeaf = (change, sink) => {
    const at = find(change.path);
    if (at.blocked) return at.blocked;
    if (change.value === null) {
      const prop = at.shorthand ?? at.prop;
      if (!prop || !ts.isObjectLiteralExpression(prop.parent)) return at.missing ? null : '这个值不是对象里的一个属性，不能单独删除';
      sink.push(() => removeProp(prop));
      return null;
    }
    if (at.missing) {
      const indent = propIndent(at.missing.object);
      sink.push(() => addProp(at.missing.object, at.missing.key, printValue(change.value, indent)));
      return null;
    }
    const indent = lineIndent((at.node ?? at.shorthand).getStart(sf));
    sink.push(() => replaceAt(at, printValue(change.value, indent)));
    return null;
  };

  // ---- go through the changes, element by element

  const groups = new Map();
  for (const change of changes) {
    const element = elementOf(change.path);
    const id = element ? element.join('\u0000') : `\u0001${change.path.join('\u0000')}`;
    if (!groups.has(id)) groups.set(id, { element, changes: [] });
    groups.get(id).changes.push(change);
  }
  // Scenes before their layers: a scene that has to be written out again takes its layers with it.
  const ordered = [...groups.values()].sort((a, b) => (a.element?.length ?? 0) - (b.element?.length ?? 0));
  const rewrittenScenes = new Set();

  for (const { element, changes: group } of ordered) {
    const keep = (reason) => group.forEach((c) => kept.push({ path: c.path, reason }));
    const done = () => group.forEach((c) => baked.push(c.path));

    if (element && element.length === 4 && rewrittenScenes.has(element[1])) {
      done(); // already part of the scene that was written out again
      continue;
    }

    // A whole element added on the canvas, or deleted there.
    const whole = element && group.length === 1 && group[0].path.length === element.length ? group[0] : null;
    if (whole && getIn(base, element) === undefined) {
      const parent = find(element.slice(0, -1));
      const key = element[element.length - 1];
      if (parent.node && ts.isObjectLiteralExpression(parent.node)) {
        addProp(parent.node, key, elementCode(element, propIndent(parent.node)));
        done();
      } else if (parent.missing) {
        // The container itself is not written in the source yet (say, no `tracks: {}`): create it,
        // once, with everything that goes into it.
        const { object, key: container } = parent.missing;
        const slot = `${object.pos}:${container}`;
        if (!containers.has(slot)) containers.set(slot, { object, container, items: [] });
        const outer = propIndent(object);
        containers.get(slot).items.push(`${outer}  ${printKey(key)}: ${elementCode(element, outer + '  ')},\n`);
        done();
      } else keep(parent.blocked ?? '找不到可以添加它的位置');
      continue;
    }

    const sink = [];
    const reasons = group.map((c) => writeLeaf(c, sink)).filter(Boolean);
    if (reasons.length === 0) {
      sink.forEach((apply) => apply());
      done();
      continue;
    }
    if (!element || whole?.value === null) {
      keep(reasons[0]);
      continue;
    }
    // Some field could not be written in place: write the element out again.
    const at = find(element);
    if (at.node || at.shorthand) {
      replaceAt(at, elementCode(element, lineIndent((at.node ?? at.shorthand).getStart(sf))));
      if (element[0] === 'scenes' && element.length === 2) rewrittenScenes.add(element[1]);
      done();
    } else keep(reasons[0]);
  }

  for (const { object, container, items } of containers.values()) {
    addProp(object, container, `{\n${items.join('')}${propIndent(object)}}`);
  }

  // ---- new properties, one edit per object so their order is kept

  for (const [object, list] of inserts) {
    const props = object.properties;
    const multiline = source.slice(object.getStart(sf), object.getEnd()).includes('\n') || list.some((p) => p.code.includes('\n'));
    const indent = propIndent(object);
    if (props.length === 0) {
      const body = list.map((p) => `${printKey(p.key)}: ${p.code}`);
      const closeIndent = lineIndent(object.getStart(sf));
      edits.push({
        start: object.getStart(sf),
        end: object.getEnd(),
        text: multiline ? `{\n${body.map((b) => `${closeIndent}  ${b},\n`).join('')}${closeIndent}}` : `{ ${body.join(', ')} }`,
      });
      continue;
    }
    const lastEnd = props[props.length - 1].getEnd();
    const comma = /^\s*,/.exec(source.slice(lastEnd));
    const at = lastEnd + (comma ? comma[0].length : 0);
    const body = list.map((p) => (multiline ? `\n${indent}${printKey(p.key)}: ${p.code},` : ` ${printKey(p.key)}: ${p.code},`)).join('');
    edits.push({ start: at, end: at, text: (comma ? '' : ',') + (multiline || comma ? body : body.replace(/,$/, '')) });
  }

  // ---- helper imports the new code needs

  const importDecl = sf.statements.find(
    (st) => ts.isImportDeclaration(st) && ts.isStringLiteral(st.moduleSpecifier) && st.moduleSpecifier.text === 'reelgraph',
  );
  const named = importDecl?.importClause?.namedBindings;
  if (named && ts.isNamedImports(named)) {
    const have = new Set(named.elements.map((e) => e.name.text));
    const need = [...used].filter((name) => !have.has(name));
    if (need.length) {
      const all = [...named.elements.map((e) => text(e)), ...need].sort((a, b) => a.localeCompare(b));
      edits.push({ start: named.getStart(sf), end: named.getEnd(), text: `{ ${all.join(', ')} }` });
    }
  } else if (used.size) {
    edits.push({ start: 0, end: 0, text: `import { ${[...used].sort().join(', ')} } from 'reelgraph';\n` });
  }

  // ---- apply, last edit first; refuse anything that overlaps

  edits.sort((a, b) => b.start - a.start || b.end - a.end);
  let out = source;
  let limit = Infinity;
  for (const e of edits) {
    if (e.end > limit) throw new Error('内部错误：两处改写重叠了，已放弃这次固化');
    out = out.slice(0, e.start) + e.text + out.slice(e.end);
    limit = e.start;
  }

  const check = ts.createSourceFile('video.tsx', out, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  if (check.parseDiagnostics.length) {
    throw new Error(`内部错误：改写后的源码有语法错误（${ts.flattenDiagnosticMessageText(check.parseDiagnostics[0].messageText, ' ')}），已放弃这次固化`);
  }
  return { source: out, baked, kept };
}
