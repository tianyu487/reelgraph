/**
 * One call to a chat model with tools, for the two kinds of API the AI panel supports.
 *
 * The conversation is kept in a neutral form and converted for each call:
 *   { role: 'user', content: string }
 *   { role: 'assistant', text: string, calls: [{ id, name, input }], reasoning?: string }
 *   { role: 'tool', results: [{ id, name, content: string, isError?: boolean }] }
 *
 * Plain fetch, no SDK: the editor package stays small and any compatible server works.
 */

const TIMEOUT_MS = 180_000;
const MAX_TOKENS = 16_000;

/** Anthropic needs strict user/assistant alternation; tool results travel in a user turn. */
export function toAnthropic(messages) {
  const out = [];
  const push = (role, blocks) => {
    const last = out[out.length - 1];
    if (last && last.role === role) last.content.push(...blocks);
    else out.push({ role, content: blocks });
  };
  for (const m of messages) {
    if (m.role === 'user') push('user', [{ type: 'text', text: m.content }]);
    else if (m.role === 'assistant') {
      const blocks = [];
      if (m.text) blocks.push({ type: 'text', text: m.text });
      for (const c of m.calls ?? []) blocks.push({ type: 'tool_use', id: c.id, name: c.name, input: c.input ?? {} });
      if (blocks.length) push('assistant', blocks);
    } else if (m.role === 'tool') {
      push(
        'user',
        m.results.map((r) => ({ type: 'tool_result', tool_use_id: r.id, content: r.content, ...(r.isError ? { is_error: true } : {}) })),
      );
    }
  }
  return out;
}

export function toOpenAI(system, messages) {
  const out = [{ role: 'system', content: system }];
  for (const m of messages) {
    if (m.role === 'user') out.push({ role: 'user', content: m.content });
    else if (m.role === 'assistant') {
      const msg = { role: 'assistant', content: m.text || null };
      if (m.reasoning) msg.reasoning_content = m.reasoning;
      if (m.calls?.length) {
        msg.tool_calls = m.calls.map((c) => ({
          id: c.id,
          type: 'function',
          function: { name: c.name, arguments: JSON.stringify(c.input ?? {}) },
        }));
      }
      out.push(msg);
    } else if (m.role === 'tool') {
      for (const r of m.results) out.push({ role: 'tool', tool_call_id: r.id, content: r.content });
    }
  }
  return out;
}

/** Arguments arrive as a JSON string that a model occasionally gets wrong. */
function parseArguments(text) {
  if (!text) return {};
  try {
    const value = JSON.parse(text);
    return value && typeof value === 'object' ? value : {};
  } catch {
    return { __invalid: text };
  }
}

export function fromAnthropic(body) {
  const blocks = body.content ?? [];
  return {
    text: blocks.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim(),
    calls: blocks.filter((b) => b.type === 'tool_use').map((b) => ({ id: b.id, name: b.name, input: b.input ?? {} })),
    truncated: body.stop_reason === 'max_tokens',
  };
}

export function fromOpenAI(body) {
  const choice = body.choices?.[0] ?? {};
  const msg = choice.message ?? {};
  return {
    text: (typeof msg.content === 'string' ? msg.content : '').trim(),
    calls: (msg.tool_calls ?? []).map((c, i) => ({
      id: c.id || `call_${i}`,
      name: c.function?.name ?? '',
      input: parseArguments(c.function?.arguments),
    })),
    reasoning: msg.reasoning_content || undefined,
    truncated: choice.finish_reason === 'length',
  };
}

async function post(url, headers, body, signal) {
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    if (timeout.aborted) throw new Error(`模型 ${TIMEOUT_MS / 1000} 秒没有回应`);
    throw new Error(`连不上模型接口 ${new URL(url).host}：${err.cause?.message ?? err.message}`);
  }
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    // not JSON; reported below
  }
  if (!res.ok) {
    const detail = data?.error?.message ?? data?.message ?? text.slice(0, 300);
    const hint = res.status === 401 || res.status === 403 ? '（请检查 API key）' : res.status === 404 ? '（请检查接口地址和模型名）' : '';
    throw new Error(`模型接口返回 ${res.status}${hint}：${detail}`);
  }
  if (!data) throw new Error(`模型接口返回的不是 JSON：${text.slice(0, 200)}`);
  return data;
}

/**
 * @param {ReturnType<import('./ai-config.mjs').loadAiConfig> & { ok: true }} config
 * @param {{ system: string, messages: any[], tools: { name: string, description: string, schema: object }[], signal?: AbortSignal }} req
 * @returns {Promise<{ text: string, calls: { id: string, name: string, input: any }[], reasoning?: string, truncated: boolean }>}
 */
export async function callModel(config, { system, messages, tools, signal }) {
  if (config.provider === 'anthropic') {
    const body = await post(
      `${config.baseUrl}/v1/messages`,
      { 'x-api-key': config.apiKey, 'anthropic-version': '2023-06-01' },
      {
        model: config.model,
        max_tokens: MAX_TOKENS,
        system,
        messages: toAnthropic(messages),
        tools: tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.schema })),
      },
      signal,
    );
    return fromAnthropic(body);
  }
  const body = await post(
    `${config.baseUrl}/chat/completions`,
    { authorization: `Bearer ${config.apiKey}` },
    {
      model: config.model,
      max_tokens: MAX_TOKENS,
      messages: toOpenAI(system, messages),
      tools: tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.schema } })),
    },
    signal,
  );
  return fromOpenAI(body);
}
