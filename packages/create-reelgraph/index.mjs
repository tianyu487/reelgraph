#!/usr/bin/env node
/**
 * npm create reelgraph@latest [folder] [-- --reelgraph <version or path>]
 *
 * Copies the starter project into a new folder and writes its package.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const own = JSON.parse(fs.readFileSync(path.join(here, 'package.json'), 'utf8'));

function parse(argv) {
  const opts = { dir: '', reelgraph: `^${own.version}` };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--reelgraph') opts.reelgraph = argv[++i];
    else if (argv[i] === '-h' || argv[i] === '--help') opts.help = true;
    else if (!argv[i].startsWith('-') && !opts.dir) opts.dir = argv[i];
    else throw new Error(`看不懂的参数：${argv[i]}`);
  }
  return opts;
}

/** A valid npm package name from a folder name. */
const packageName = (dir) =>
  path
    .basename(dir)
    .toLowerCase()
    .replace(/[^a-z0-9._~-]+/g, '-')
    .replace(/^[._-]+|-+$/g, '') || 'my-video';

function copy(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    // npm drops .gitignore from published packages, so the template ships it as _gitignore.
    const name = entry.name === '_gitignore' ? '.gitignore' : entry.name;
    if (entry.isDirectory()) copy(path.join(from, entry.name), path.join(to, name));
    else fs.copyFileSync(path.join(from, entry.name), path.join(to, name));
  }
}

function main() {
  const opts = parse(process.argv.slice(2));
  if (opts.help || !opts.dir) {
    console.log('用法：npm create reelgraph@latest <文件夹名>\n\n新建一个 ReelGraph 视频项目。');
    if (!opts.help) process.exitCode = 1;
    return;
  }
  const target = path.resolve(opts.dir);
  if (fs.existsSync(target) && fs.readdirSync(target).length > 0) {
    throw new Error(`${target} 已存在且不是空文件夹。换一个名字，或先清空它。`);
  }
  const name = packageName(target);

  copy(path.join(here, 'template'), target);
  const readme = path.join(target, 'README.md');
  fs.writeFileSync(readme, fs.readFileSync(readme, 'utf8').replaceAll('{{name}}', name));
  const pkg = {
    name,
    version: '0.1.0',
    private: true,
    type: 'module',
    scripts: {
      dev: 'reelgraph dev',
      render: 'reelgraph render',
      bake: 'reelgraph bake',
      check: 'reelgraph check',
      build: 'reelgraph build',
      typecheck: 'tsc --noEmit',
    },
    dependencies: own.starter.dependencies,
    devDependencies: own.starter.devDependencies,
  };
  pkg.dependencies = { ...pkg.dependencies, reelgraph: opts.reelgraph };
  fs.writeFileSync(path.join(target, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');

  const rel = path.relative(process.cwd(), target) || '.';
  console.log(`\n已在 ${target} 新建项目 ${name}。接下来：\n`);
  if (rel !== '.') console.log(`  cd ${rel}`);
  console.log('  npm install\n  npm run dev\n');
  console.log('导出视频（npm run render）需要本机装有 Chrome 和 FFmpeg。');
}

try {
  main();
} catch (err) {
  console.error(`create-reelgraph：${err.message}`);
  process.exit(1);
}
