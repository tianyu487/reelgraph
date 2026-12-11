/** The project skill: its copies match skills/, and what it points to exists. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs at the repository root
import { syncSkills } from '../../../scripts/sync-skills.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const skill = path.join(root, 'skills/reelgraph-figure');

describe('reelgraph-figure skill', () => {
  it('every project copy is the same as skills/ (run node scripts/sync-skills.mjs after editing)', () => {
    expect(syncSkills({ check: true })).toEqual([]);
  });

  it('has a valid front matter and every file it names exists', () => {
    const text = fs.readFileSync(path.join(skill, 'SKILL.md'), 'utf8');
    const front = /^---\nname: (.+)\ndescription: (.+)\n---\n/.exec(text);
    expect(front?.[1]).toBe('reelgraph-figure');
    expect(front![2].length).toBeLessThanOrEqual(1024);
    expect(text.split('\n').length).toBeLessThan(500);
    const named = [...text.matchAll(/`((?:references\/)?[\w-]+\.md)`/g)].map((m) => m[1]).filter((f) => f !== 'AGENTS.md');
    expect(named.length).toBeGreaterThan(3);
    for (const f of named) expect(fs.existsSync(path.join(skill, f)), f).toBe(true);
  });

  it('names only presets and commands that exist', async () => {
    const { PRESETS } = await import('../src/core/diagram/presets');
    const rules = fs.readFileSync(path.join(skill, 'references/journal-rules.md'), 'utf8');
    for (const m of rules.matchAll(/`((?:nature|science|cell|elsevier|ieee)-[\w.\/-]+)`/g)) {
      const [base, ...rest] = m[1].split('/');
      const stem = base.replace(/[\w.]+$/, '');
      for (const key of [base, ...rest.map((r) => stem + r)]) expect(PRESETS[key], key).toBeDefined();
    }
    const cli = fs.readFileSync(path.join(root, 'packages/reelgraph/bin/reelgraph.mjs'), 'utf8');
    const all = fs.readdirSync(skill, { recursive: true }).filter((f) => String(f).endsWith('.md')).map((f) => fs.readFileSync(path.join(skill, String(f)), 'utf8')).join('\n');
    for (const m of all.matchAll(/npx reelgraph (\w+)/g)) expect(cli, m[1]).toContain(`command === '${m[1]}'`);
  });

  it('every project has CLAUDE.md pointing at its agent instructions', () => {
    for (const [dir, target] of [['packages/create-reelgraph/template', 'AGENTS.md'], ['examples/demo', 'AGENTS.md'], ['examples/figures', '../demo/AGENTS.md'], ['examples/showcase', '../demo/AGENTS.md'], ['examples/tour', '../demo/AGENTS.md']]) {
      const line = fs.readFileSync(path.join(root, dir, 'CLAUDE.md'), 'utf8').trim();
      expect(line).toBe(`@${target}`);
      expect(fs.existsSync(path.join(root, dir, target))).toBe(true);
    }
  });
});

describe('reelgraph values', () => {
  it('prints the quantities of a diagram in SI and in their shown unit', async () => {
    const { spawnSync } = await import('node:child_process');
    const r = spawnSync(process.execPath, [path.join(root, 'packages/reelgraph/bin/reelgraph.mjs'), 'values', 'pendulum', '--at', '0.5'], {
      cwd: path.join(root, 'examples/figures'),
      encoding: 'utf8',
    });
    expect(r.status, r.stderr).toBe(0);
    const out = JSON.parse(r.stdout);
    expect(out.t).toBe(0.5);
    const q = out.quantities;
    expect(q.L).toMatchObject({ kind: 'param', si: 0.5, unit: 'cm' });
    expect(q.L.value).toBeCloseTo(50, 12);
    // T0 = 2π √(L/g), computed here
    expect(q.T0.si).toBeCloseTo(2 * Math.PI * Math.sqrt(q.L.si / q.g.si), 12);
    expect(q.theta0.value).toBeCloseTo((q.theta0.si * 180) / Math.PI, 10);
    const bad = spawnSync(process.execPath, [path.join(root, 'packages/reelgraph/bin/reelgraph.mjs'), 'values', 'nope'], { cwd: path.join(root, 'examples/figures'), encoding: 'utf8' });
    expect(bad.status).not.toBe(0);
    expect(bad.stderr).toMatch(/没有名为 nope 的图示/);
  }, 60_000);
});
