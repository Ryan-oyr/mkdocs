/**
 * MkDocs AI 阅读助手 Cloudflare Worker 代理
 *
 * 作用：在服务端安全保存 DeepSeek API Key，向静态站点提供兼容 OpenAI Chat Completions
 * 协议的转发接口，使站点无需在前端填写密钥即可开箱即用。
 *
 * 部署步骤见同目录 README.md。
 * 环境变量：
 *   DEEPSEEK_API_KEY  （必需，通过 wrangler secret put 或 Cloudflare 控制台配置，切勿写入代码仓库）
 *   MODEL             （可选，默认 deepseek-chat）
 *   ALLOWED_ORIGINS   （可选，逗号分隔的允许来源，默认 *；生产环境建议限制为站点域名与本机地址）
 */

const UPSTREAM = 'https://api.deepseek.com/chat/completions';
const DEFAULT_MODEL = 'deepseek-chat';
const MAX_INPUT_CHARS = 12000;
const MAX_CONTENT_CHARS = 6000;
const UPSTREAM_TIMEOUT_MS = 15000;

function jsonResponse(obj, status, corsHeaders) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function resolveCors(request, env) {
  const origin = request.headers.get('Origin') || '';
  const rawAllowed = (env && env.ALLOWED_ORIGINS) || '*';
  const allowed = rawAllowed
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  let allowOrigin = '';
  if (allowed.includes('*')) {
    allowOrigin = '*';
  } else if (origin && allowed.includes(origin)) {
    allowOrigin = origin;
  }
  return {
    ok: Boolean(allowOrigin),
    headers: {
      'Access-Control-Allow-Origin': allowOrigin || 'null',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    },
  };
}

export default {
  async fetch(request, env, ctx) {
    const cors = resolveCors(request, env);
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors.headers });
    }

    if (request.method === 'GET' && url.pathname === '/health') {
      return jsonResponse({ ok: true, service: 'mkdocs-ai-proxy' }, 200, cors.headers);
    }

    if (request.method !== 'POST') {
      return jsonResponse({ error: { message: 'Method Not Allowed' } }, 405, cors.headers);
    }
    if (url.pathname !== '/chat/completions' && url.pathname !== '/') {
      return jsonResponse({ error: { message: 'Not Found' } }, 404, cors.headers);
    }
    if (!cors.ok) {
      return jsonResponse({ error: { message: 'Origin not allowed' } }, 403, cors.headers);
    }
    if (!env || !env.DEEPSEEK_API_KEY) {
      return jsonResponse(
        { error: { message: 'Server missing DEEPSEEK_API_KEY secret' } },
        500,
        cors.headers
      );
    }

    let body;
    try {
      body = await request.json();
    } catch (err) {
      return jsonResponse({ error: { message: 'Invalid JSON body' } }, 400, cors.headers);
    }

    if (!body || !Array.isArray(body.messages) || body.messages.length === 0) {
      return jsonResponse({ error: { message: 'messages is required' } }, 400, cors.headers);
    }

    let totalChars = 0;
    const messages = body.messages.slice(0, 8).map((msg) => {
      const role = msg && ['system', 'assistant', 'user'].includes(msg.role) ? msg.role : 'user';
      let content = String((msg && msg.content) || '').slice(0, MAX_CONTENT_CHARS);
      totalChars += content.length;
      if (totalChars > MAX_INPUT_CHARS) {
        const remain = Math.max(0, MAX_INPUT_CHARS - (totalChars - content.length));
        content = content.slice(0, remain);
      }
      return { role, content };
    });

    if (!messages.some((msg) => msg.content.trim().length > 0)) {
      return jsonResponse({ error: { message: 'messages content is empty' } }, 400, cors.headers);
    }

    const payload = {
      model: (env && env.MODEL) || DEFAULT_MODEL,
      messages,
      temperature:
        typeof body.temperature === 'number'
          ? Math.min(1, Math.max(0, body.temperature))
          : 0.3,
      max_tokens: Math.min(1024, Math.max(64, Number(body.max_tokens) || 512)),
      stream: false,
    };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
    try {
      const upstream = await fetch(UPSTREAM, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${env.DEEPSEEK_API_KEY}`,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      const text = await upstream.text();
      return new Response(text, {
        status: upstream.status,
        headers: {
          ...cors.headers,
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      });
    } catch (err) {
      const reason = err && err.name === 'AbortError' ? 'Upstream timeout' : 'Upstream request failed';
      return jsonResponse({ error: { message: reason } }, 502, cors.headers);
    } finally {
      clearTimeout(timer);
    }
  },
};