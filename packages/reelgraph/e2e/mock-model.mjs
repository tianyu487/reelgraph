/**
 * A stand-in for an OpenAI-compatible chat API, for the AI panel's browser tests.
 * It plays fixed scenarios chosen by words in the user's message, and records
 * every request (GET /requests) so tests can see what the editor sent.
 *
 *   node e2e/mock-model.mjs <port>
 */
import fs from 'node:fs';
import http from 'node:http';

const port = Number(process.argv[2] ?? 5192);
const requests = [];

const TITLE_OLD = "title: text('用代码写视频\\n在画布上调整')";
const TITLE_NEW = "title: text('AI 写的标题')";

// "绘制弹簧振子并生成简谐振动动画": the oscillator of examples/figures, first written with the
// ranges it originally had, in which the spring can be crushed (A up to 5 cm, L0 down to 4 cm).
const SPRING_GOOD = fs.readFileSync(new URL('../../../examples/figures/spring.ts', import.meta.url), 'utf8');
const A_GOOD = "A: param(0.03, 'm', { min: 0, max: 0.04";
const L0_GOOD = "L0: param(0.06, 'm', { min: 0.06";
const SPRING_BAD = SPRING_GOOD.replace(A_GOOD, "A: param(0.03, 'm', { min: 0, max: 0.05").replace(L0_GOOD, "L0: param(0.06, 'm', { min: 0.04");
if (SPRING_BAD === SPRING_GOOD) throw new Error('mock-model: spring.ts changed, update the scripted edits');
const OSC_STEPS = [
  ['write_file', { path: 'oscillator.ts', content: SPRING_BAD }],
  [
    'edit_file',
    {
      path: 'video.tsx',
      old_text: "import { StepCards } from './components/StepCards';",
      new_text: "import { StepCards } from './components/StepCards';\nimport { oscillator } from './oscillator';",
    },
  ],
  ['edit_file', { path: 'video.tsx', old_text: '  assets: {\n', new_text: '  assets: {\n    oscillator,\n' }],
  [
    'edit_file',
    {
      path: 'video.tsx',
      old_text: '  scenes: {\n',
      new_text:
        "  scenes: {\n    spring: scene({\n      label: '弹簧振子',\n      duration: sec(5),\n      background: '#ffffff',\n      layers: {\n        figure: layer('oscillator', {\n          x: 40,\n          y: 20,\n          w: 1200,\n          h: 680,\n          time: { speed: 0.5 },\n          keyframes: { 0: { params: { A: 0 } }, 60: { params: { A: 0.03 }, ease: 'outCubic' } },\n        }),\n      },\n    }),\n",
    },
  ],
  ['edit_file', { path: 'video.tsx', old_text: "'motion', 'outro']", new_text: "'motion', 'outro', 'spring']" }],
];

const call = (id, name, args) => ({ id, type: 'function', function: { name, arguments: JSON.stringify(args) } });
const reply = (content, toolCalls) => ({
  id: 'mock',
  object: 'chat.completion',
  choices: [
    {
      index: 0,
      finish_reason: toolCalls ? 'tool_calls' : 'stop',
      message: { role: 'assistant', content, ...(toolCalls ? { tool_calls: toolCalls } : {}) },
    },
  ],
});

/** Decides the next reply from the conversation so far. */
function respond(messages) {
  const users = messages.filter((m) => m.role === 'user');
  const lastUser = users[users.length - 1]?.content ?? '';
  const firstOfTurn = [...users].reverse().find((m) => !m.content.startsWith('[自动检查]'))?.content ?? '';
  const afterUser = messages.slice(messages.lastIndexOf(users[users.length - 1]) + 1);
  const toolsUsed = afterUser.filter((m) => m.role === 'tool').length;

  if (firstOfTurn.includes('标题')) {
    if (toolsUsed === 0) return reply(null, [call('t1', 'edit_file', { path: 'video.tsx', old_text: TITLE_OLD, new_text: TITLE_NEW })]);
    return reply('已把开场标题改成「AI 写的标题」。');
  }
  if (firstOfTurn.includes('写坏')) {
    if (lastUser.startsWith('[自动检查]')) {
      if (toolsUsed === 0) {
        return reply(null, [
          call('f1', 'edit_file', { path: 'video.tsx', old_text: "sequence: ['intro', 'nowhere'", new_text: "sequence: ['intro'" }),
        ]);
      }
      return reply('修好了：去掉了不存在的场景。');
    }
    if (toolsUsed === 0) {
      return reply(null, [call('b1', 'edit_file', { path: 'video.tsx', old_text: "sequence: ['intro'", new_text: "sequence: ['intro', 'nowhere'" })]);
    }
    return reply('加好了。');
  }
  if (firstOfTurn.includes('弹簧振子')) {
    if (lastUser.startsWith('[自动检查]')) {
      if (toolsUsed === 0) {
        return reply(null, [
          call('o9', 'edit_file', { path: 'oscillator.ts', old_text: "A: param(0.03, 'm', { min: 0, max: 0.05", new_text: A_GOOD }),
        ]);
      }
      if (toolsUsed === 1) {
        return reply(null, [
          call('o10', 'edit_file', { path: 'oscillator.ts', old_text: "L0: param(0.06, 'm', { min: 0.04", new_text: L0_GOOD }),
        ]);
      }
      return reply('检查指出弹簧在 A 接近 L0 时会被压穿，已把取值范围改为 A ≤ 4 cm、L0 ≥ 6 cm。');
    }
    if (toolsUsed < OSC_STEPS.length) return reply(null, [call(`o${toolsUsed}`, ...OSC_STEPS[toolsUsed])]);
    return reply('已添加弹簧振子图示和简谐振动动画（半速，振幅在 2 秒内增大到 3 cm）。');
  }
  if (firstOfTurn.includes('振幅改成 4 cm')) {
    if (toolsUsed === 0) {
      return reply(null, [call('a1', 'edit_file', { path: 'oscillator.ts', old_text: "A: param(0.03, 'm'", new_text: "A: param(0.04, 'm'" })]);
    }
    return reply('已把振幅改成 4 cm。');
  }
  if (firstOfTurn.includes('慢')) return new Promise((resolve) => setTimeout(() => resolve(reply('终于好了。')), 20_000));
  return reply('你好，我是测试用的模型。');
}

http
  .createServer(async (req, res) => {
    if (req.method === 'GET' && req.url === '/requests') {
      res.setHeader('content-type', 'application/json');
      return res.end(JSON.stringify(requests));
    }
    if (req.method === 'DELETE' && req.url === '/requests') {
      requests.length = 0;
      return res.end('{}');
    }
    if (req.method === 'GET') return res.end('mock model');
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    requests.push({ url: req.url, auth: req.headers.authorization, body });
    if (req.url !== '/v1/chat/completions') {
      res.statusCode = 404;
      return res.end(JSON.stringify({ error: { message: 'unknown path' } }));
    }
    const out = await respond(body.messages);
    if (res.destroyed) return;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(out));
  })
  .listen(port, '127.0.0.1');
