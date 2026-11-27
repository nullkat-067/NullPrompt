// lib/ai.js — configuration storage and the OpenAI-compatible chat client.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CONFIG_DIR = path.join(ROOT, 'config');
export const ENV_PATH = path.join(ROOT, '.env');
export const LEGACY_CONFIG_PATH = path.join(CONFIG_DIR, 'config.json'); // older versions stored settings here
export const SYSTEM_PROMPT_PATH = path.join(CONFIG_DIR, 'prompt.txt');

// Suggestions only. Always check your provider's documentation for the current endpoint.
export const PROVIDER_PRESETS = {
  openai: 'https://api.openai.com/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  groq: 'https://api.groq.com/openai/v1',
  together: 'https://api.together.xyz/v1',
  deepseek: 'https://api.deepseek.com/v1',
  mistral: 'https://api.mistral.ai/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai',
  anthropic: 'https://api.anthropic.com/v1',
  ollama: 'http://localhost:11434/v1',
  lmstudio: 'http://localhost:1234/v1',
};

export class AiError extends Error {
  constructor(message, code = 'ERROR', { retryable = false } = {}) {
    super(message);
    this.name = 'AiError';
    this.code = code;
    this.retryable = retryable;
  }
}

export class ConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ConfigError';
  }
}

/* ------------------------------------------------------------------ */
/* Configuration                                                       */
/* ------------------------------------------------------------------ */

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', '0.0.0.0']);

export function isLocalUrl(value) {
  try {
    return LOCAL_HOSTS.has(new URL(value).hostname);
  } catch {
    return false;
  }
}

export function isValidBaseUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

/** Key actually used for requests: the environment variable wins, and is never written to disk. */
export function effectiveKey(cfg) {
  return process.env.NULLPROMPT_API_KEY || cfg?.apiKey || '';
}

export function maskKey(key) {
  if (!key) return '(none)';
  return key.length <= 8 ? '••••' : `••••${key.slice(-4)}`;
}

/** Returns a list of human-readable problems; empty when the config is usable. */
export function configProblems(cfg) {
  const problems = [];
  if (!cfg || typeof cfg !== 'object') return ['no configuration found'];
  if (!isValidBaseUrl(cfg.baseUrl)) problems.push('base URL is missing or invalid');
  if (!cfg.model || typeof cfg.model !== 'string') problems.push('model name is missing');
  if (!effectiveKey(cfg) && !isLocalUrl(cfg.baseUrl)) problems.push('API key is missing');
  return problems;
}

/* ---- .env storage ---- */

// config field -> variable name in .env
const ENV_MAP = [
  ['provider', 'NULLPROMPT_PROVIDER'],
  ['apiKey', 'NULLPROMPT_API_KEY'],
  ['baseUrl', 'NULLPROMPT_BASE_URL'],
  ['apiType', 'NULLPROMPT_API_TYPE'],
  ['model', 'NULLPROMPT_MODEL'],
  ['assistantName', 'NULLPROMPT_ASSISTANT_NAME'],
  ['userName', 'NULLPROMPT_USER_NAME'],
  ['maxTokens', 'NULLPROMPT_MAX_TOKENS'],
  ['temperature', 'NULLPROMPT_TEMPERATURE'],
  ['stream', 'NULLPROMPT_STREAM'],
];
const ENV_NAMES = new Set(ENV_MAP.map(([, name]) => name));

/** True when the migration from config/config.json to .env happened during this run. */
export let migratedLegacy = false;

const ASSIGNMENT = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/;

/** Minimal .env parser: KEY=value, quotes, # comments, optional "export". Later duplicates win. */
export function parseEnv(text) {
  const values = new Map();
  for (const line of String(text).split(/\r?\n/)) {
    const m = ASSIGNMENT.exec(line);
    if (!m) continue;
    let rest = m[2].trim();
    let value;
    if (rest.startsWith('"')) {
      let out = '';
      let i = 1;
      for (; i < rest.length && rest[i] !== '"'; i += 1) {
        if (rest[i] === '\\' && i + 1 < rest.length) {
          i += 1;
          out += { n: '\n', r: '\r', t: '\t' }[rest[i]] ?? rest[i];
        } else out += rest[i];
      }
      value = out;
    } else if (rest.startsWith("'")) {
      const end = rest.indexOf("'", 1);
      value = end === -1 ? rest.slice(1) : rest.slice(1, end);
    } else {
      rest = rest.replace(/\s+#.*$/, '');
      value = rest.trim();
    }
    values.set(m[1], value);
  }
  return values;
}

function formatEnvValue(value) {
  const v = String(value).replace(/[\r\n]+/g, ' ');
  if (v === '' || !/[\s#"'\\$`]/.test(v)) return v;
  return `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function fromEnv(values) {
  const cfg = {
    provider: '',
    apiKey: '',
    baseUrl: '',
    model: '',
    apiType: 'openai',
    assistantName: 'Aris',
    userName: '',
  };
  let found = 0;
  for (const [field, name] of ENV_MAP) {
    if (!values.has(name)) continue;
    found += 1;
    const v = values.get(name);
    if (field === 'maxTokens') {
      if (/^\d+$/.test(v) && Number(v) > 0) cfg.maxTokens = Number(v);
    } else if (field === 'temperature') {
      if (v !== '' && !Number.isNaN(Number(v))) cfg.temperature = Number(v);
    } else if (field === 'stream') {
      if (/^(off|false|no|0)$/i.test(v)) cfg.stream = false;
    } else if (field === 'apiType') {
      cfg.apiType = v.toLowerCase() === 'anthropic' ? 'anthropic' : 'openai';
    } else if (field === 'assistantName') {
      cfg.assistantName = v || 'Aris';
    } else {
      cfg[field] = v;
    }
  }
  return found ? cfg : null;
}

function readLegacy() {
  let raw;
  try {
    raw = fs.readFileSync(LEGACY_CONFIG_PATH, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw new ConfigError(`Cannot read config/config.json (${err.code || 'unknown error'}).`);
  }
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new ConfigError('config/config.json is not valid JSON. Fix it by hand, or delete it to run setup again.');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new ConfigError('config/config.json must contain a JSON object.');
  }
  return data;
}

/**
 * Reads settings from .env. Returns null when there are none yet (first run).
 * Settings from the older config/config.json are moved into .env automatically.
 */
export function loadConfig() {
  let text = null;
  try {
    text = fs.readFileSync(ENV_PATH, 'utf8');
  } catch (err) {
    if (err.code !== 'ENOENT') throw new ConfigError(`Cannot read .env (${err.code || 'unknown error'}).`);
  }
  const cfg = text == null ? null : fromEnv(parseEnv(text));
  if (cfg) return cfg;

  const legacy = readLegacy();
  if (!legacy) return null;
  const moved = {
    provider: String(legacy.provider ?? ''),
    apiKey: String(legacy.apiKey ?? ''),
    baseUrl: String(legacy.baseUrl ?? ''),
    model: String(legacy.model ?? ''),
    apiType: legacy.apiType,
    assistantName: legacy.assistantName,
    userName: String(legacy.userName ?? ''),
    maxTokens: legacy.maxTokens,
    temperature: legacy.temperature,
    stream: legacy.stream,
  };
  saveConfig(moved);
  const back = fromEnv(parseEnv(fs.readFileSync(ENV_PATH, 'utf8')));
  const same = back && ['provider', 'apiKey', 'baseUrl', 'model'].every((k) => back[k] === moved[k]);
  if (!same) throw new ConfigError('Could not move settings from config/config.json to .env. Nothing was deleted.');
  try {
    fs.rmSync(LEGACY_CONFIG_PATH);
  } catch {
    /* the copy in .env is what counts */
  }
  migratedLegacy = true;
  return back;
}

/**
 * Writes settings to .env. Atomic, so a crash or Ctrl+C can never leave a half-written file.
 * Other lines already in .env (your own variables, comments) are kept as they are.
 */
export function saveConfig(cfg) {
  const next = new Map([
    ['NULLPROMPT_PROVIDER', cfg.provider || 'custom'],
    ['NULLPROMPT_API_KEY', cfg.apiKey || ''],
    ['NULLPROMPT_BASE_URL', cfg.baseUrl],
    ['NULLPROMPT_API_TYPE', cfg.apiType === 'anthropic' ? 'anthropic' : 'openai'],
    ['NULLPROMPT_MODEL', cfg.model],
    ['NULLPROMPT_ASSISTANT_NAME', cfg.assistantName || 'Aris'],
    ['NULLPROMPT_USER_NAME', cfg.userName || ''],
  ]);
  if (cfg.maxTokens != null) next.set('NULLPROMPT_MAX_TOKENS', String(cfg.maxTokens));
  if (cfg.temperature != null) next.set('NULLPROMPT_TEMPERATURE', String(cfg.temperature));
  if (cfg.stream === false) next.set('NULLPROMPT_STREAM', 'off');

  let existing = '';
  try {
    existing = fs.readFileSync(ENV_PATH, 'utf8');
  } catch {
    /* new file */
  }
  const lines = [];
  if (!existing.trim()) {
    lines.push('# NullPrompt settings. Created by NullPrompt; keep this file private (Git ignores it).');
  }
  const written = new Set();
  for (const line of existing ? existing.replace(/\n+$/, '').split(/\r?\n/) : []) {
    const m = ASSIGNMENT.exec(line);
    if (!m || !ENV_NAMES.has(m[1])) {
      lines.push(line);
      continue;
    }
    if (written.has(m[1]) || !next.has(m[1])) continue; // duplicate, or cleared option: drop it
    lines.push(`${m[1]}=${formatEnvValue(next.get(m[1]))}`);
    written.add(m[1]);
  }
  for (const [name, value] of next) {
    if (!written.has(name)) lines.push(`${name}=${formatEnvValue(value)}`);
  }

  const tmp = `${ENV_PATH}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, `${lines.join('\n')}\n`, { mode: 0o600 });
    fs.renameSync(tmp, ENV_PATH);
    try {
      fs.chmodSync(ENV_PATH, 0o600);
    } catch {
      /* not supported on every filesystem */
    }
  } catch (err) {
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
      /* ignore */
    }
    throw new ConfigError(`Could not save .env (${err.code || 'unknown error'}).`);
  }
}

/* ------------------------------------------------------------------ */
/* Secret hygiene                                                      */
/* ------------------------------------------------------------------ */

/** Strips anything that looks like a credential. Used for every error shown to the user. */
export function redact(text, cfg) {
  let s = String(text ?? '');
  for (const key of [cfg?.apiKey, process.env.NULLPROMPT_API_KEY]) {
    if (key && key.length >= 6) s = s.split(key).join('[redacted]');
  }
  return s
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]{8,}/g, 'Bearer [redacted]')
    .replace(/\b(?:sk|gsk|xai|pk)[-_][A-Za-z0-9_-]{12,}/gi, '[redacted]')
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[redacted]');
}

/** Removes only the exact configured key. Used before writing generated text to disk. */
export function scrubKey(text, cfg) {
  let s = String(text ?? '');
  for (const key of [cfg?.apiKey, process.env.NULLPROMPT_API_KEY]) {
    if (key && key.length >= 6) s = s.split(key).join('[redacted]');
  }
  return s;
}

/* ------------------------------------------------------------------ */
/* Chat client                                                         */
/* ------------------------------------------------------------------ */

export const API_TYPES = ['openai', 'anthropic'];
export const apiTypeOf = (cfg) => (cfg?.apiType === 'anthropic' ? 'anthropic' : 'openai');

function endpoint(baseUrl, type) {
  const base = String(baseUrl).replace(/\/+$/, '');
  const tail = type === 'anthropic' ? '/messages' : '/chat/completions';
  return base.endsWith(tail) ? base : `${base}${tail}`;
}

/** Anthropic wants the system text separate and strictly alternating user/assistant turns. */
function toAnthropic(messages) {
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const turns = [];
  for (const m of messages) {
    if (m.role === 'system') continue;
    const last = turns[turns.length - 1];
    if (last && last.role === m.role) last.content += `\n\n${m.content}`;
    else turns.push({ role: m.role, content: m.content });
  }
  return { system, turns };
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new AiError('Request cancelled.', 'ABORTED'));
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new AiError('Request cancelled.', 'ABORTED'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function extractText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map((part) => (typeof part === 'string' ? part : part?.text ?? '')).join('');
  }
  return '';
}

function providerMessage(text) {
  try {
    const data = JSON.parse(text);
    const msg = data?.error?.message ?? data?.message ?? data?.detail ?? data?.error;
    if (typeof msg === 'string') return msg;
  } catch {
    /* not JSON */
  }
  return '';
}

const THINK_BLOCK = /<think>[\s\S]*?<\/think>/gi;

async function requestOnce(cfg, messages, { signal, timeoutMs, onToken }) {
  const key = effectiveKey(cfg);
  const type = apiTypeOf(cfg);
  const url = endpoint(cfg.baseUrl, type);
  const headers = { 'Content-Type': 'application/json', 'User-Agent': 'NullPrompt' };
  let body;
  if (type === 'anthropic') {
    if (key) headers['x-api-key'] = key;
    headers['anthropic-version'] = '2023-06-01';
    const { system, turns } = toAnthropic(messages);
    body = { model: cfg.model, max_tokens: cfg.maxTokens ?? 8192, messages: turns };
    if (system) body.system = system;
  } else {
    if (key) headers.Authorization = `Bearer ${key}`;
    body = { model: cfg.model, messages };
    if (cfg.maxTokens != null) body.max_tokens = cfg.maxTokens;
  }
  if (cfg.temperature != null) body.temperature = cfg.temperature;
  if (onToken) body.stream = true;

  const ctrl = new AbortController();
  let timedOut = false;
  let received = false;
  const onAbort = () => ctrl.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  if (signal?.aborted) ctrl.abort();
  let timer;
  // Without streaming this is the total wait. With streaming it is the longest silence allowed.
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      timedOut = true;
      ctrl.abort();
    }, timeoutMs);
  };
  arm();

  const netError = (err) => {
    if (err instanceof AiError) return err;
    if (signal?.aborted) return new AiError('Request cancelled.', 'ABORTED');
    if (timedOut) {
      return received
        ? new AiError('The provider stopped responding in the middle of the reply.', 'TIMEOUT')
        : new AiError('The provider took too long to respond.', 'TIMEOUT', { retryable: true });
    }
    let host = 'the provider';
    try {
      host = new URL(url).host;
    } catch {
      /* keep default */
    }
    const reason = err?.cause?.code || err?.code || '';
    return new AiError(
      `Could not reach ${host}${reason ? ` (${reason})` : ''}. Check the base URL and your connection.`,
      'NETWORK',
      { retryable: !received },
    );
  };

  try {
    let res;
    try {
      res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal: ctrl.signal });
    } catch (err) {
      throw netError(err);
    }

    if (!res.ok) {
      let text = '';
      try {
        text = await res.text();
      } catch (err) {
        throw netError(err);
      }
      const detail = redact(providerMessage(text) || text.replace(/\s+/g, ' '), cfg).slice(0, 300);
      const suffix = detail ? ` — ${detail}` : '';
      if (res.status === 401 || res.status === 403) {
        throw new AiError(`Authentication failed (${res.status}). Check the API key with /config${suffix}`, 'AUTH');
      }
      if (res.status === 404) {
        throw new AiError(`Not found (404). Check the base URL and model name with /config${suffix}`, 'NOT_FOUND');
      }
      if (res.status === 429) {
        throw new AiError(`Rate limited or out of quota (429)${suffix}`, 'RATE_LIMIT', { retryable: true });
      }
      if (res.status >= 500) {
        throw new AiError(`The provider returned an error (${res.status})${suffix}`, 'SERVER', {
          retryable: res.status === 502 || res.status === 503 || res.status === 504,
        });
      }
      throw new AiError(`Request rejected (${res.status})${suffix}`, 'BAD_REQUEST');
    }

    /* ---- streaming (server-sent events) ---- */
    if (onToken && (res.headers.get('content-type') || '').includes('text/event-stream')) {
      const decoder = new TextDecoder();
      let pending = '';
      let raw = '';
      let shown = 0;
      let finish = null;

      const emit = (final) => {
        let vis = raw.replace(THINK_BLOCK, '');
        const open = vis.search(/<think>/i);
        if (open !== -1) vis = vis.slice(0, open); // inside a reasoning block: hide it
        else if (!final) {
          const lt = vis.lastIndexOf('<');
          if (lt !== -1 && '<think>'.startsWith(vis.slice(lt).toLowerCase())) vis = vis.slice(0, lt);
        }
        if (vis.length > shown) {
          const delta = vis.slice(shown);
          shown = vis.length;
          received = true;
          onToken(delta);
        }
      };

      const handle = (data) => {
        if (!data || data === '[DONE]') return;
        let j;
        try {
          j = JSON.parse(data);
        } catch {
          return;
        }
        if (j?.error || j?.type === 'error') {
          const e = j.error ?? {};
          const msg = typeof e === 'string' ? e : e.message || 'stream error';
          throw new AiError(`The provider reported an error: ${redact(msg, cfg).slice(0, 300)}`, 'SERVER');
        }
        if (type === 'anthropic') {
          if (j.type === 'content_block_delta' && j.delta?.type === 'text_delta') {
            raw += j.delta.text ?? '';
            emit(false);
          } else if (j.type === 'message_delta' && j.delta?.stop_reason) {
            finish = j.delta.stop_reason === 'max_tokens' ? 'length' : j.delta.stop_reason;
          }
        } else {
          const ch = j?.choices?.[0];
          const t = ch?.delta?.content;
          if (typeof t === 'string' && t) {
            raw += t;
            emit(false);
          }
          if (ch?.finish_reason) finish = ch.finish_reason;
        }
      };

      try {
        for await (const chunk of res.body) {
          arm();
          pending += decoder.decode(chunk, { stream: true });
          let nl;
          while ((nl = pending.indexOf('\n')) !== -1) {
            const line = pending.slice(0, nl).replace(/\r$/, '');
            pending = pending.slice(nl + 1);
            if (line.startsWith('data:')) handle(line.slice(5).trim());
          }
        }
        if (pending.startsWith('data:')) handle(pending.slice(5).trim());
      } catch (err) {
        throw netError(err);
      }
      emit(true);
      const content = raw.replace(THINK_BLOCK, '').trim();
      if (!content) throw new AiError('The model returned an empty response.', 'EMPTY');
      return { content, finishReason: finish, streamed: received };
    }

    /* ---- plain JSON response ---- */
    let text;
    try {
      text = await res.text();
    } catch (err) {
      throw netError(err);
    }
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new AiError(
        'The server did not return a valid chat completion. The base URL usually needs to end in /v1 (or the provider\'s equivalent).',
        'BAD_RESPONSE',
      );
    }
    const choice = data?.choices?.[0];
    let finishReason = choice?.finish_reason ?? null;
    let content;
    if (type === 'anthropic') {
      content = extractText(Array.isArray(data?.content) ? data.content.filter((b) => b?.type === 'text') : '');
      finishReason = data?.stop_reason === 'max_tokens' ? 'length' : data?.stop_reason ?? null;
    } else {
      content = extractText(choice?.message?.content);
    }
    // Some reasoning models inline their thoughts; they don't belong in chat or in saved prompts.
    content = content.replace(THINK_BLOCK, '').trim();
    if (!content) throw new AiError('The model returned an empty response.', 'EMPTY');
    return { content, finishReason, streamed: false };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

/**
 * Sends a chat request. Resolves to { content, finishReason, streamed }.
 * When `onToken` is given (and streaming is not disabled in the config) text is delivered as it is
 * generated; `streamed` tells the caller whether that actually happened.
 * Rejects with AiError (code 'ABORTED' when cancelled through `signal`).
 */
export async function chat(cfg, messages, { signal, timeoutMs = 120_000, retries = 1, onToken } = {}) {
  let delivered = false;
  const sink = onToken && cfg.stream !== false
    ? (t) => {
        delivered = true;
        onToken(t);
      }
    : undefined;
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await requestOnce(cfg, messages, { signal, timeoutMs, onToken: sink });
    } catch (err) {
      if (err instanceof AiError && err.retryable && attempt < retries && !delivered && !signal?.aborted) {
        await sleep(1500 * (attempt + 1), signal);
        continue;
      }
      throw err;
    }
  }
}
