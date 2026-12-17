#!/usr/bin/env node
/**
 * reelgraph <command> [options]
 *
 * Run inside a project folder (one with video.tsx), or pass --project <dir>.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HELP = `用法：reelgraph <命令> [选项]

命令：
  dev       打开编辑器（默认 http://localhost:5173）
  render    导出 MP4 和字幕文件到 out/
  still     把指定的几帧导出为 PNG（封面、预览图）
  figure    把图示导出为 SVG / PDF / PNG（论文插图）
  values    把一个图示的参数和算出的量导出为 JSON（给 Manim 等外部程序用同一组数）
  bake      把画布上的手动调整写回 video.tsx
  check     检查项目：每个场景都能画出来，图示的检查在整个取值范围和时间上都通过
  build     打包成一个可以单独打开的 HTML（在线演示用）
  icons     从 Bioicons 找矢量图标（search）并加入项目（add），记下许可证和作者
  voiceover 按字幕逐句生成配音（阿里云百炼或 OpenAI 的语音合成），对齐到字幕的时间

通用选项：
  --project <目录>   项目文件夹（含 video.tsx），默认当前目录
  -h, --help        显示帮助
  -v, --version     显示版本

dev：     --port <端口>  --host <地址>
render：  --out <文件>（默认 out/video.mp4） --scale <倍数> --crf <画质，越小越好，默认 18> --url <已运行的编辑器地址>
still：   --frames <帧号,帧号…>  --out <目录>（默认 stills） --scale <倍数>
figure：  [图示 id …] --format svg,pdf,png（默认 svg,pdf） --out <目录>（默认 figures） --dpi <PNG 分辨率，默认 600>
          --at <秒，导出哪一时刻> --strict（有检查未通过就不写文件）
          --draft（有对象画不出来时，仍导出其余部分为 <id>-draft）
values：  <图示 id> --at <秒> --out <文件.json>（不写则打印）
bake：    --dry-run   只列出会写入什么，不改文件
check：   --json      以 JSON 输出（errors、warnings、summary）；有问题时退出码为 1
build：   --out <目录>（默认 dist）
icons：   search <词…> [--all 含相同方式共享许可的]
          add <名字> [--author 作者] [--category 类别] [--as 在项目里的名字] [--share-alike]
          [--no-crop 不裁掉图标四周的空白]
voiceover：--dry-run   只列出要合成的句子和字数，不调用服务
          服务和音色在 .env.local 里设置：DASHSCOPE_API_KEY、DASHSCOPE_BASE_URL（或 OPENAI_API_KEY），
          REELGRAPH_TTS_MODEL、REELGRAPH_TTS_VOICE、REELGRAPH_TTS_RATE、REELGRAPH_TTS_INSTRUCTION`;

/** Options by command: name -> kind. 'flag' takes no value. */
const OPTIONS = {
  dev: { port: 'number', host: 'string' },
  render: { out: 'string', scale: 'number', crf: 'number', url: 'string' },
  still: { frames: 'string', out: 'string', scale: 'number', url: 'string' },
  figure: { format: 'string', out: 'string', dpi: 'number', at: 'number', strict: 'flag', draft: 'flag' },
  values: { at: 'number', out: 'string' },
  bake: { 'dry-run': 'flag' },
  check: { json: 'flag' },
  build: { out: 'string' },
  voiceover: { 'dry-run': 'flag' },
  icons: { all: 'flag', author: 'string', category: 'string', as: 'string', 'share-alike': 'flag', 'no-crop': 'flag' },
};

function parse(argv) {
  const [command, ...rest] = argv;
  const opts = {};
  const known = { project: 'string', ...(OPTIONS[command] ?? {}) };
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (!arg.startsWith('--')) {
      // diagram ids are the only positional arguments
      if (command !== 'figure' && command !== 'values' && command !== 'icons') throw new Error(`看不懂的参数：${arg}`);
      (opts.ids ??= []).push(arg);
      continue;
    }
    const [name, inline] = arg.slice(2).split('=', 2);
    const kind = known[name];
    if (!kind) throw new Error(`${command} 不支持参数 --${name}。运行 reelgraph --help 查看用法。`);
    if (kind === 'flag') {
      opts[name] = true;
      continue;
    }
    const value = inline ?? rest[++i];
    if (value === undefined) throw new Error(`参数 --${name} 缺少取值`);
    opts[name] = kind === 'number' ? Number(value) : value;
    if (kind === 'number' && !Number.isFinite(opts[name])) throw new Error(`参数 --${name} 需要一个数字`);
  }
  return { command, opts };
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.length === 0 || argv.includes('-h') || argv.includes('--help') || argv[0] === 'help') return console.log(HELP);
  if (argv[0] === '-v' || argv[0] === '--version') {
    const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    return console.log(pkg.version);
  }

  const { command, opts } = parse(argv);
  if (!OPTIONS[command]) throw new Error(`没有命令 ${command}。运行 reelgraph --help 查看用法。`);
  const { findProject, createConfig } = await import('../scripts/vite-config.mjs');
  if (command === 'icons') {
    const { runIcons } = await import('../scripts/icons.mjs');
    // searching needs no project; adding writes into it
    const projectDir = opts.ids?.[0] === 'add' ? findProject(opts.project).projectDir : null;
    await runIcons({ projectDir, args: opts.ids ?? [], opts });
    return;
  }
  const { projectDir } = findProject(opts.project);

  if (command === 'dev') {
    const { createServer } = await import('vite');
    const server = await createServer(
      createConfig({ projectDir, command: 'serve', server: { port: opts.port ?? 5173, host: opts.host } }),
    );
    await server.listen();
    console.log(`\n  ReelGraph · ${path.basename(projectDir)}\n`);
    server.printUrls();
    console.log('\n  编辑 video.tsx 会自动刷新；画布上的调整保存在 canvas.json。按 Ctrl+C 退出。\n');
    return;
  }
  if (command === 'render') {
    const { runRender } = await import('../scripts/render.mjs');
    await runRender({ projectDir, ...opts });
    return;
  }
  if (command === 'still') {
    const { runStill } = await import('../scripts/render.mjs');
    await runStill({ projectDir, ...opts });
    return;
  }
  if (command === 'figure') {
    const { runFigure } = await import('../scripts/figure.mjs');
    await runFigure({ projectDir, ...opts });
    return;
  }
  if (command === 'values') {
    const { runValues } = await import('../scripts/figure.mjs');
    await runValues({ projectDir, ...opts });
    return;
  }
  if (command === 'bake') {
    const { runBake } = await import('../scripts/bake.mjs');
    await runBake({ projectDir, dryRun: !!opts['dry-run'] });
    return;
  }
  if (command === 'check') {
    const { runCheck } = await import('../scripts/check.mjs');
    await runCheck({ projectDir, json: !!opts.json });
    return;
  }
  if (command === 'voiceover') {
    const { runVoiceover } = await import('../scripts/voiceover.mjs');
    await runVoiceover({ projectDir, dryRun: !!opts['dry-run'] });
    return;
  }
  if (command === 'build') {
    const { build } = await import('vite');
    const outDir = path.resolve(projectDir, opts.out ?? 'dist');
    await build(createConfig({ projectDir, command: 'build', singleFile: true, outDir, logLevel: 'warn' }));
    console.log(`已生成 ${path.join(outDir, 'index.html')}`);
  }
}

// Only when run as a program (not when imported by tests).
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  main().catch((err) => {
    console.error(`reelgraph：${err.message}`);
    if (process.env.REELGRAPH_STACK) console.error(err.stack);
    process.exit(1);
  });
}
