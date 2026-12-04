/**
 * A stand-in for an OpenAI-compatible chat API, for the AI panel's browser tests.
 * It plays fixed scenarios chosen by words in the user's message, and records
 * every request (GET /requests) so tests can see what the editor sent.
 *
 *   node e2e/mock-model.mjs <port>
 */
import http from 'node:http';

const port = Number(process.argv[2] ?? 5192);
const requests = [];

const TITLE_OLD = "title: text('用代码写视频\\n在画布上调整')";
const TITLE_NEW = "title: text('AI 写的标题')";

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
