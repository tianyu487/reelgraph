/**
 * The NIST Statistical Reference Datasets for nonlinear regression
 * (https://www.itl.nist.gov/div898/strd/nls/nls_main.shtml), public domain.
 * Files copied unchanged from the lmfit-py repository (NIST_STRD/).
 */
import { readFileSync, readdirSync } from 'node:fs';
import { analyze, compile, parseExpr, DIMENSIONLESS } from '../../src/core/expr';

/** The models, in ReelGraph expression syntax (x, or x1 and x2 for Nelson). */
export const MODELS: Record<string, string> = {
  Misra1a: 'b1*(1-exp(-b2*x))',
  Chwirut2: 'exp(-b1*x)/(b2+b3*x)',
  Chwirut1: 'exp(-b1*x)/(b2+b3*x)',
  Lanczos3: 'b1*exp(-b2*x) + b3*exp(-b4*x) + b5*exp(-b6*x)',
  Gauss1: 'b1*exp(-b2*x) + b3*exp(-(x-b4)^2 / b5^2) + b6*exp(-(x-b7)^2 / b8^2)',
  Gauss2: 'b1*exp(-b2*x) + b3*exp(-(x-b4)^2 / b5^2) + b6*exp(-(x-b7)^2 / b8^2)',
  DanWood: 'b1*x^b2',
  Misra1b: 'b1 * (1-(1+b2*x/2)^(-2))',
  Kirby2: '(b1 + b2*x + b3*x^2) / (1 + b4*x + b5*x^2)',
  Hahn1: '(b1+b2*x+b3*x^2+b4*x^3) / (1+b5*x+b6*x^2+b7*x^3)',
  Nelson: 'b1 - b2*x1 * exp(-b3*x2)',
  MGH17: 'b1 + b2*exp(-x*b4) + b3*exp(-x*b5)',
  Lanczos1: 'b1*exp(-b2*x) + b3*exp(-b4*x) + b5*exp(-b6*x)',
  Lanczos2: 'b1*exp(-b2*x) + b3*exp(-b4*x) + b5*exp(-b6*x)',
  Gauss3: 'b1*exp(-b2*x) + b3*exp(-(x-b4)^2 / b5^2) + b6*exp(-(x-b7)^2 / b8^2)',
  Misra1c: 'b1 * (1-(1+2*b2*x)^(-0.5))',
  Misra1d: 'b1*b2*x*((1+b2*x)^(-1))',
  Roszman1: 'b1 - b2*x - atan(b3/(x-b4))/pi',
  ENSO: 'b1 + b2*cos(2*pi*x/12) + b3*sin(2*pi*x/12) + b5*cos(2*pi*x/b4) + b6*sin(2*pi*x/b4) + b8*cos(2*pi*x/b7) + b9*sin(2*pi*x/b7)',
  MGH09: 'b1*(x^2+x*b2) / (x^2+x*b3+b4)',
  Thurber: '(b1 + b2*x + b3*x^2 + b4*x^3) / (1 + b5*x + b6*x^2 + b7*x^3)',
  BoxBOD: 'b1*(1-exp(-b2*x))',
  Rat42: 'b1 / (1+exp(b2-b3*x))',
  MGH10: 'b1 * exp(b2/(x+b3))',
  Eckerle4: '(b1/b2) * exp(-0.5*((x-b3)/b2)^2)',
  Rat43: 'b1 / ((1+exp(b2-b3*x))^(1/b4))',
  Bennett5: 'b1 * (b2+x)^(-1/b3)',
};

export interface Dataset {
  name: string;
  difficulty: 'Lower' | 'Average' | 'Higher';
  starts: [number[], number[]];
  certified: number[];
  certifiedSd: number[];
  rss: number;
  /** Predictor columns then the response. */
  x: number[][];
  y: number[];
  model: (i: number, p: Float64Array) => number;
}

export function loadDataset(file: string): Dataset {
  const text = readFileSync(file, 'utf8');
  const name = /Dataset Name:\s+(\w+)/.exec(text)![1];
  const difficulty = /(Lower|Average|Higher) Level of Difficulty/.exec(text)![1] as Dataset['difficulty'];
  const lines = text.split(/\r?\n/);
  const s1: number[] = [], s2: number[] = [], cert: number[] = [], sd: number[] = [];
  for (const l of lines) {
    const m = /^\s*b(\d+)\s*=\s*(\S+)\s+(\S+)\s+(\S+)\s+(\S+)/.exec(l);
    if (m) {
      s1.push(Number(m[2]));
      s2.push(Number(m[3]));
      cert.push(Number(m[4]));
      sd.push(Number(m[5]));
    }
  }
  const rss = Number(/Residual Sum of Squares:\s+(\S+)/.exec(text)![1]);
  const start = lines.findIndex((l) => /^Data:\s+y/.test(l));
  const rows = lines.slice(start + 1).filter((l) => l.trim()).map((l) => l.trim().split(/\s+/).map(Number));
  const y = rows.map((r) => r[0]);
  const x = rows.map((r) => r.slice(1));
  const src = MODELS[name];
  const node = parseExpr(src);
  const vars = name === 'Nelson' ? ['x1', 'x2'] : ['x'];
  const { types, errors } = analyze(node, (n) => (vars.includes(n) || /^b\d$/.test(n) ? { kind: 'num', dims: DIMENSIONLESS } : undefined));
  if (errors.length) throw errors[0];
  const fn = compile(node, (sub) => (types.get(sub) as { dims?: typeof DIMENSIONLESS } | undefined)?.dims);
  const model = (i: number, p: Float64Array) =>
    fn((n) => (n[0] === 'b' ? p[Number(n.slice(1)) - 1] : n === 'x' || n === 'x1' ? x[i][0] : x[i][1])) as number;
  // Nelson's response is log(y)
  return { name, difficulty, starts: [s1, s2], certified: cert, certifiedSd: sd, rss, x, y: name === 'Nelson' ? y.map(Math.log) : y, model };
}

export const datasets = (dir: string) => readdirSync(dir).filter((f) => f.endsWith('.dat')).sort().map((f) => loadDataset(`${dir}/${f}`));
