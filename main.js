#!/usr/bin/env node
// NullPrompt — Aris, The Digital Prompt Assistant. Made by NullKat Development. MIT License.
import fs from 'node:fs';
import {
  AiError,
  API_TYPES,
  PROVIDER_PRESETS,
  chat,
  configProblems,
  effectiveKey,
  isLocalUrl,
  isValidBaseUrl,
  loadConfig,
  maskKey,
  migratedLegacy,
  redact,
  saveConfig,
} from './lib/ai.js';
import {
  PROJECT_DIR,
  ProjectError,
  buildGenerateFollowUpTask,
  buildGenerateTask,
  buildRefineTask,
  buildSystemPrompt,
  cleanRefined,
  diffStats,
  listProjects,
  loadSystemPrompt,
  nextFreeName,
  parseGeneration,
  projectExists,
  readProject,
  slugify,
  writeProject,
} from './lib/prompt.js';
import {
  c,
  columns,
  copyToClipboard,
  createInput,
  createStreamPrinter,
  eraseUp,
  fail,
  info,
  isTTY,
  loadingScreen,
  ok,
  parseCommand,
  printBanner,
  printMessage,
  rickroll,
  spinner,
  splitFirstArg,
  warn,
} from './lib/terminal.js';

if (Number(process.versions.node.split('.')[0]) < 18) {
  console.error('NullPrompt needs Node.js 18 or newer.');
  process.exit(1);
}

const pkg = JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const out = process.stdout;
const input = createInput();

const MAX_HISTORY = 40;
let config = null;
let history = []; // conversation context: [{ role, content }]
let pending = null; // { idea } while Aris waits for answers to a clarifying question
let busy = null; // AbortController for the request in flight
let lastSigint = 0;
let exiting = false;
let starting = true; // true while the startup animation plays

class SetupCancelled extends Error {}

const assistantName = () => config?.assistantName || 'Aris';
const userName = () => config?.userName || 'User';

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function shutdown(code = 0) {
  if (exiting) return;
  exiting = true;
  busy?.abort();
  if (isTTY) out.write('\x1b[?25h');
  out.write(`${c.gray('Bye.')}\n`);
  input.close();
  process.exitCode = code;
  setTimeout(() => process.exit(code), 400).unref();
}

function trimHistory() {
  if (history.length > MAX_HISTORY) history = history.slice(history.length - MAX_HISTORY);
  while (history.length && history[0].role !== 'user') history.shift();
}

const systemMessage = () => ({ role: 'system', content: buildSystemPrompt(config) });

/** Runs an API call with a spinner and a Ctrl+C-cancellable signal. Resolves to { value } or { error }. */
async function run(label, task) {
  const ctrl = new AbortController();
  busy = ctrl;
  const sp = spinner(label);
  try {
    return { value: await task(ctrl.signal, sp) };
  } catch (error) {
    return { error };
  } finally {
    sp.stop();
    busy = null;
  }
}

function reportError(error) {
  if (error instanceof AiError && error.code === 'ABORTED') {
    info('Cancelled.');
    return;
  }
  fail(redact(error?.message || String(error), config));
}

function usage(syntax, example) {
  out.write(`${c.bold('Usage:')} ${syntax}\n`);
  if (example) out.write(`${c.gray('Example:')} ${example}\n`);
}

async function askYesNo(question, def = false) {
  const line = await input.read(`${question} ${c.gray(def ? '[Y/n]' : '[y/N]')} `, { sub: true });
  if (line === null) return false;
  const v = line.trim().toLowerCase();
  if (!v) return def;
  return v === 'y' || v === 'yes' || v === 'ya';
}

function statusLine() {
  if (config?.provider && config?.model) {
    info(`${c.red('●')} ${config.provider} · ${config.model}`);
  }
}

/* ------------------------------------------------------------------ */
/* First-run setup                                                     */
/* ------------------------------------------------------------------ */

async function setupWizard(existing = null, { fresh = false } = {}) {
  const cur = existing ?? {};
  out.write(`${c.bold(fresh ? 'New provider' : 'Setup')} ${c.gray('· saved to .env, which Git ignores')}\n`);
  out.write(`${c.gray(`Known providers: ${Object.keys(PROVIDER_PRESETS).join(', ')} — or any OpenAI-compatible endpoint.`)}\n\n`);

  const ask = async (label, { def = '', hidden = false, required = false, validate } = {}) => {
    for (;;) {
      const shown = def ? c.gray(` [${hidden ? maskKey(def) : def}]`) : '';
      const line = await input.read(`${label}${shown}: `, { hidden, sub: true });
      if (line === null) throw new SetupCancelled();
      const value = line.trim() || def;
      if (!value && required) {
        fail(`${label} is required.`);
        continue;
      }
      if (value && validate) {
        const problem = validate(value);
        if (problem) {
          fail(problem);
          continue;
        }
      }
      return value;
    }
  };

  const provider = await ask('Provider name', { def: fresh ? '' : cur.provider || 'openai', required: true });
  let apiKey = await ask('API key (hidden; empty is fine for local servers)', { def: cur.apiKey || '', hidden: true });
  const presetUrl = PROVIDER_PRESETS[provider.toLowerCase()];
  const baseUrl = await ask('Base URL', {
    def: cur.provider === provider && cur.baseUrl ? cur.baseUrl : presetUrl || cur.baseUrl || '',
    required: true,
    validate: (v) => (isValidBaseUrl(v) ? '' : 'Enter a full URL starting with http:// or https://'),
  });
  while (!apiKey && !isLocalUrl(baseUrl)) {
    warn('This provider needs an API key.');
    apiKey = await ask('API key (hidden)', { hidden: true, required: true });
  }
  const apiType = await ask('API format (openai or anthropic)', {
    def: provider.toLowerCase() === 'anthropic' ? 'anthropic' : cur.apiType || 'openai',
    required: true,
    validate: (v) => (API_TYPES.includes(v.toLowerCase()) ? '' : 'Choose openai (works for most providers) or anthropic.'),
  });
  const model = await ask('Model name', { def: cur.model || '', required: true });
  const name = await ask('Assistant name', { def: cur.assistantName || 'Aris', required: true });
  let user = await ask('Your display name (optional, Enter to skip)', { def: cur.userName || '' });
  if (user === '-') user = '';

  return { ...cur, provider, apiKey, baseUrl, apiType: apiType.toLowerCase(), model, assistantName: name, userName: user };
}

/* ------------------------------------------------------------------ */
/* /config                                                             */
/* ------------------------------------------------------------------ */

const CONFIG_KEYS = {
  provider: 'provider',
  baseurl: 'baseUrl',
  'base-url': 'baseUrl',
  url: 'baseUrl',
  apitype: 'apiType',
  format: 'apiType',
  model: 'model',
  apikey: 'apiKey',
  'api-key': 'apiKey',
  key: 'apiKey',
  assistantname: 'assistantName',
  assistant: 'assistantName',
  username: 'userName',
  user: 'userName',
  maxtokens: 'maxTokens',
  'max-tokens': 'maxTokens',
  temperature: 'temperature',
  stream: 'stream',
};

function showConfig() {
  const row = (k, v) => out.write(`  ${c.gray(k.padEnd(11))} ${v}\n`);
  out.write(`${c.bold('Configuration')} ${c.gray('· .env')}\n`);
  row('provider', config.provider || '—');
  row('base URL', config.baseUrl || '—');
  row('model', config.model || '—');
  row('API format', config.apiType || 'openai');
  row('API key', process.env.NULLPROMPT_API_KEY ? `${maskKey(effectiveKey(config))} ${c.gray('(from NULLPROMPT_API_KEY)')}` : maskKey(config.apiKey));
  row('assistant', assistantName());
  row('user name', config.userName || c.gray('User (default)'));
  row('max tokens', config.maxTokens ?? c.gray('provider default'));
  row('temperature', config.temperature ?? c.gray('provider default'));
  row('streaming', config.stream === false ? 'off' : 'on');
  out.write(`${c.gray('Change: /config set <key> <value> · /config setup · /config test')}\n`);
}

async function cmdConfig(args) {
  const { first: sub, rest } = splitFirstArg(args);
  const action = sub.toLowerCase();

  if (!action) return showConfig();

  if (action === 'setup') {
    try {
      const next = await setupWizard(config);
      saveConfig(next);
      config = next;
      ok('Configuration saved.');
      statusLine();
    } catch (err) {
      if (err instanceof SetupCancelled) return info('Setup cancelled. Nothing was changed.');
      throw err;
    }
    return undefined;
  }

  if (action === 'test') {
    const problems = configProblems(config);
    if (problems.length) return fail(`Configuration incomplete: ${problems.join(', ')}.`);
    const res = await run('Testing connection', (signal) =>
      chat(config, [{ role: 'user', content: 'Reply with the single word: ok' }], { signal, retries: 0 }),
    );
    if (res.error) return reportError(res.error);
    return ok(`Connected to ${config.provider} (${config.model}).`);
  }

  if (action === 'set') {
    const { first: rawKey, rest: rawValue } = splitFirstArg(rest);
    const key = CONFIG_KEYS[rawKey.toLowerCase()];
    if (!key) {
      return usage(
        '/config set <provider|baseUrl|apiType|model|apiKey|assistantName|userName|maxTokens|temperature|stream> <value>',
        '/config set model gpt-4o-mini',
      );
    }
    let value = rawValue;
    if (key === 'apiKey' && !value) {
      const line = await input.read('New API key (hidden): ', { hidden: true, sub: true });
      if (line === null) return info('Cancelled.');
      value = line.trim();
    }
    const clear = /^(-|default|none|reset)$/i.test(value);
    const next = { ...config };

    if (key === 'maxTokens') {
      if (clear || !value) delete next.maxTokens;
      else if (/^\d+$/.test(value) && Number(value) > 0) next.maxTokens = Number(value);
      else return fail('maxTokens must be a positive whole number (or "default").');
    } else if (key === 'temperature') {
      if (clear || !value) delete next.temperature;
      else if (!Number.isNaN(Number(value)) && Number(value) >= 0 && Number(value) <= 2) next.temperature = Number(value);
      else return fail('temperature must be a number between 0 and 2 (or "default").');
    } else if (key === 'stream') {
      if (/^(on|true|yes|1)$/i.test(value)) delete next.stream;
      else if (/^(off|false|no|0)$/i.test(value)) next.stream = false;
      else return fail('stream must be on or off.');
    } else if (key === 'userName') {
      next.userName = clear ? '' : value;
    } else if (key === 'assistantName') {
      if (!value) return fail('assistantName cannot be empty.');
      next.assistantName = value;
    } else if (key === 'apiType') {
      if (!API_TYPES.includes(value.toLowerCase())) return fail('apiType must be openai or anthropic.');
      next.apiType = value.toLowerCase();
    } else if (key === 'baseUrl') {
      if (!isValidBaseUrl(value)) return fail('Enter a full URL starting with http:// or https://');
      next.baseUrl = value;
    } else {
      if (!value) return fail(`Give a value for ${key}.`);
      next[key] = value;
    }
    saveConfig(next);
    config = next;
    return ok(`${key} updated.`);
  }

  return usage('/config [setup | test | set <key> <value>]');
}

/* ------------------------------------------------------------------ */
/* /delete-provider                                                    */
/* ------------------------------------------------------------------ */

/**
 * Removes the current provider settings (provider, API key, base URL, model, format and tuning
 * options) and asks for a new set right away. The old settings are replaced only once the new
 * ones are complete, so cancelling halfway leaves everything as it was.
 */
async function cmdDeleteProvider() {
  out.write(`${c.bold('Replace provider')} ${c.gray('· the current provider settings are deleted once the new ones are saved')}\n`);
  out.write(`${c.gray('Press Ctrl+C at any question to cancel and keep the current settings.')}\n\n`);
  let next;
  try {
    // Only the names carry over; everything about the old provider is left behind.
    next = await setupWizard({ assistantName: config?.assistantName, userName: config?.userName }, { fresh: true });
  } catch (err) {
    if (err instanceof SetupCancelled) return info('Cancelled. The current provider settings were not changed.');
    throw err;
  }
  saveConfig(next);
  config = next;
  ok('Old provider removed. New provider saved to .env.');
  statusLine();
  return info('Run /config test to check the connection.');
}

/* ------------------------------------------------------------------ */
/* Chat                                                                */
/* ------------------------------------------------------------------ */

async function handleChat(text) {
  history.push({ role: 'user', content: text });
  trimHistory();
  const printer = createStreamPrinter(assistantName());
  const res = await run(`${assistantName()} is thinking`, (signal, sp) =>
    chat(config, [systemMessage(), ...history], {
      signal,
      onToken: (t) => {
        sp.stop();
        printer.write(t);
      },
    }),
  );
  printer.end();
  if (res.error) {
    history.pop();
    return reportError(res.error);
  }
  history.push({ role: 'assistant', content: res.value.content });
  if (!printer.started) printMessage(assistantName(), res.value.content); // provider did not stream
  if (res.value.finishReason === 'length') {
    warn('The reply was cut off by the token limit. Raise it with /config set maxTokens <number>.');
  }
  return undefined;
}

/* ------------------------------------------------------------------ */
/* /prompt                                                             */
/* ------------------------------------------------------------------ */

async function chooseFileName(baseName) {
  let name = `${baseName}.md`;
  for (;;) {
    if (!projectExists(name)) return name;
    out.write(`${c.yellow('!')} ${c.bold(`project/${name}`)} already exists.\n`);
    out.write(`  ${c.red('o')} overwrite   ${c.red('n')} save as ${c.gray(nextFreeName(name))}   ${c.red('r')} choose a name   ${c.red('c')} cancel\n`);
    const answer = await input.read(`Choice ${c.gray('[o/n/r/c]')}: `, { sub: true });
    const choice = (answer ?? 'c').trim().toLowerCase();
    if (choice === 'o' || choice === 'overwrite') return name;
    if (choice === 'n') return nextFreeName(name);
    if (choice === 'r') {
      const typed = await input.read('New file name: ', { sub: true });
      if (typed === null) return null;
      const slug = slugify(typed.trim().replace(/\.md$/i, ''));
      if (!slug) {
        fail('That is not a usable file name.');
        continue;
      }
      name = `${slug}.md`;
      continue;
    }
    if (choice === 'c' || choice === 'cancel' || answer === null) return null;
    info('Please answer o, n, r or c.');
  }
}

function describeSaved(saved, verb) {
  const lines = saved.body.split('\n').length;
  const words = saved.body.split(/\s+/).filter(Boolean).length;
  ok(`${verb} ${c.bold(saved.name)}`);
  out.write(`  ${c.gray('location')} ${saved.full}\n`);
  out.write(`  ${c.gray('size')}     ${lines} lines · ${words} words\n`);
}

/**
 * Generates a prompt from `idea` and saves it. `answered` is true when the previous turn was a
 * clarifying question, in which case the model must not ask again.
 */
async function generatePrompt(idea, { answered }) {
  const task = answered ? buildGenerateFollowUpTask(idea) : buildGenerateTask(idea, { allowClarify: true });
  const res = await run('Writing prompt', (signal, sp) => {
    let chars = 0;
    return chat(config, [systemMessage(), ...history, { role: 'user', content: task }], {
      signal,
      onToken: (t) => {
        chars += t.length;
        sp.update(`Writing prompt · ${chars.toLocaleString('en-US')} chars`);
      },
    });
  });
  if (res.error) return { ok: false, error: res.error };

  if (res.value.finishReason === 'length') {
    return {
      ok: false,
      error: new Error('The response was cut off by the token limit, so nothing was saved. Raise it with /config set maxTokens <number>.'),
    };
  }

  const parsed = parseGeneration(res.value.content, idea);
  if (parsed.type === 'clarify') {
    if (answered) {
      return { ok: false, error: new Error(`${assistantName()} still needs more detail. Try /prompt again with a more specific idea.`) };
    }
    return { ok: true, clarify: parsed.question };
  }
  if (parsed.body.length < 40) {
    return { ok: false, error: new Error('The model returned an empty or unusable prompt. Nothing was saved; try again.') };
  }
  return { ok: true, parsed };
}

/** Returns true only when a prompt file was written. */
async function cmdPrompt(args, { answered = false, ideaOverride = null } = {}) {
  const idea = ideaOverride ?? args.trim();
  if (!idea) {
    usage('/prompt <idea>', '/prompt A developer portfolio site with an interactive terminal and a red/black cyberpunk look');
    info('Long idea? Press Ctrl+N to write it over several lines, then Ctrl+K to send.');
    return false;
  }

  const result = await generatePrompt(idea, { answered });
  if (!result.ok) {
    if (answered) pending = { idea }; // let the user answer again
    reportError(result.error);
    return false;
  }

  if (result.clarify) {
    history.push({ role: 'user', content: `/prompt ${idea}` }, { role: 'assistant', content: result.clarify });
    trimHistory();
    pending = { idea };
    printMessage(assistantName(), result.clarify);
    info('Answer to continue, or /clear to cancel.');
    return false;
  }

  const name = await chooseFileName(result.parsed.filename);
  if (!name) {
    info('Not saved. The generated prompt was discarded.');
    return false;
  }
  let saved;
  try {
    saved = writeProject(name, result.parsed.body, config);
  } catch (err) {
    fail(err.message);
    return false;
  }
  if (!answered) history.push({ role: 'user', content: `/prompt ${idea}` });
  history.push({ role: 'assistant', content: `Saved the prompt as project/${saved.name}.` });
  trimHistory();
  describeSaved(saved, 'Saved');
  info(`Next: /copy ${saved.name} · /refine ${saved.name} <change>`);
  return true;
}

/* ------------------------------------------------------------------ */
/* /refine, /show, /history                                            */
/* ------------------------------------------------------------------ */

async function cmdRefine(args) {
  const { first, rest } = splitFirstArg(args);
  if (!first || !rest) {
    return usage('/refine <filename.md> <edit>', '/refine developer-portfolio.md Add a dark mode and make every component responsive.');
  }
  let file;
  try {
    file = readProject(first);
  } catch (err) {
    return fail(err.message);
  }

  const res = await run('Refining prompt', (signal, sp) => {
    let chars = 0;
    return chat(config, [systemMessage(), { role: 'user', content: buildRefineTask(rest, file.content) }], {
      signal,
      onToken: (t) => {
        chars += t.length;
        sp.update(`Refining prompt · ${chars.toLocaleString('en-US')} chars`);
      },
    });
  });
  if (res.error) return reportError(res.error);
  if (res.value.finishReason === 'length') {
    return fail('The response was cut off by the token limit, so the file was left unchanged. Raise it with /config set maxTokens <number>.');
  }

  const updated = cleanRefined(res.value.content);
  if (updated.length < 40) return fail('The model returned an empty or unusable result. The file was left unchanged.');
  if (updated.trim() === file.content.trim()) return info('No changes were needed. The file is unchanged.');

  if (updated.length < file.content.length * 0.6) {
    warn('The updated prompt is much shorter than the original, which may mean content was lost.');
    if (!(await askYesNo('Save it anyway?', false))) return info('Left the file unchanged.');
  }

  let saved;
  try {
    saved = writeProject(file.name, updated, config);
  } catch (err) {
    return fail(err.message);
  }
  const { added, removed } = diffStats(file.content, saved.body);
  history.push({ role: 'user', content: `/refine ${file.name} ${rest}` }, { role: 'assistant', content: `Updated project/${file.name}.` });
  trimHistory();
  ok(`Updated ${c.bold(saved.name)} ${c.gray(`(+${added} −${removed} lines)`)}`);
  return out.write(`  ${c.gray('location')} ${saved.full}\n`);
}

function cmdShow(args) {
  const { first } = splitFirstArg(args);
  if (!first) return usage('/show <filename.md>');
  try {
    const file = readProject(first);
    out.write(`${c.gray(`── project/${file.name} ──`)}\n${file.content.trimEnd()}\n${c.gray('──')}\n`);
  } catch (err) {
    fail(err.message);
  }
  return undefined;
}

async function cmdCopy(args) {
  const { first } = splitFirstArg(args);
  if (!first) return usage('/copy <filename.md>', `/copy ${listProjects()[0]?.name ?? 'developer-portfolio.md'}`);
  let file;
  try {
    file = readProject(first);
  } catch (err) {
    return fail(err.message);
  }
  const sp = spinner('Copying');
  let result;
  try {
    result = await copyToClipboard(file.content);
  } finally {
    sp.stop();
  }
  const lines = file.content.trimEnd().split('\n').length;
  const detail = `${lines} lines · ${file.content.length.toLocaleString('en-US')} chars`;
  if (result.ok) {
    ok(`Copied ${c.bold(file.name)} to the clipboard`);
    return info(`  ${detail} · via ${result.tool}`);
  }
  if (result.unconfirmed) {
    warn(`No clipboard tool found. I sent ${c.bold(file.name)} through your terminal's clipboard sequence, but I can't confirm it worked.`);
  } else {
    fail('No clipboard tool is available, so nothing was copied.');
  }
  info('  Termux: pkg install termux-api, and install the Termux:API app from F-Droid');
  info('  Linux: install xclip, xsel or wl-clipboard');
  info('  Any other: set NULLPROMPT_COPY_CMD to a command that reads text from stdin');
  return info(`  Or print it with /show ${file.name} and select the text.`);
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function cmdHistory() {
  const items = listProjects();
  if (!items.length) return info('No prompts yet. Try /prompt <idea>.');
  out.write(`${c.bold('Saved prompts')} ${c.gray(`(${items.length}) · ${PROJECT_DIR}`)}\n`);
  items.forEach((item, i) => {
    const d = item.mtime;
    const when = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
    const meta = `${when} · ${item.lines} lines`;
    const room = Math.max(0, columns() - meta.length - 9);
    const title = item.title && room > 12 ? ` · ${item.title.length > room ? `${item.title.slice(0, room - 1)}…` : item.title}` : '';
    out.write(`${c.red(String(i + 1).padStart(3))}  ${c.bold(item.name)}\n     ${c.gray(meta + title)}\n`);
  });
  return undefined;
}

/* ------------------------------------------------------------------ */
/* /help, /clear                                                       */
/* ------------------------------------------------------------------ */

function cmdHelp() {
  const rows = [
    ['/prompt <idea>', 'Write a complete prompt and save it to project/'],
    ['/refine <file.md> <edit>', 'Edit a saved prompt, keeping everything else'],
    ['/show <file.md>', 'Print a saved prompt'],
    ['/copy <file.md>', 'Copy a saved prompt to the clipboard'],
    ['/history', 'List saved prompts'],
    ['/config', 'View settings (setup · test · set <key> <value>)'],
    ['/delete-provider', 'Delete the current provider and enter a new one'],
    ['/clear', 'Forget the current conversation'],
    ['/help', 'Show this help'],
    ['/exit', 'Quit (Ctrl+D works too)'],
  ];
  const wide = columns() >= 78;
  out.write(`${c.bold('Commands')}\n`);
  for (const [cmd, desc] of rows) {
    if (wide) out.write(`  ${c.red(cmd.padEnd(26))} ${desc}\n`);
    else out.write(`  ${c.red(cmd)}\n    ${c.gray(desc)}\n`);
  }
  out.write(`\n${c.bold('Multi-line input')}\n`);
  out.write(`  ${c.red('Ctrl+N')}  start: every Enter adds a new line instead of sending\n`);
  out.write(`  ${c.red('Ctrl+K')}  send everything as a /prompt (Ctrl+C cancels)\n`);
  out.write(`\n${c.gray(`Anything else is sent to ${assistantName()} as a normal message.`)}\n`);
  out.write(`${c.gray('Example: /prompt A habit tracker CLI in Python with streaks and a weekly report')}\n`);
}

/* ------------------------------------------------------------------ */
/* Main loop                                                           */
/* ------------------------------------------------------------------ */

async function handleLine(line) {
  const text = line.trim();
  if (!text) return;

  const wasPending = pending;
  pending = null;

  const cmd = text.startsWith('/') ? parseCommand(text) : null;
  if (cmd) {
    switch (cmd.name) {
      case 'prompt':
        return cmdPrompt(cmd.args);
      case 'refine':
        return cmdRefine(cmd.args);
      case 'show':
        return cmdShow(cmd.args);
      case 'copy':
        return cmdCopy(cmd.args);
      case 'history':
        return cmdHistory();
      case 'config':
        return cmdConfig(cmd.args);
      case 'delete-provider':
      case 'delete_provider':
        return cmdDeleteProvider();
      case 'help':
      case '?':
        return cmdHelp();
      case 'clear':
        history = [];
        return info('Conversation cleared.');
      case 'exit':
      case 'quit':
        return shutdown(0);
      default:
        return fail(`Unknown command /${cmd.name}. Type /help to see what is available.`);
    }
  }

  if (wasPending) {
    // The previous turn was a clarifying question: this message is the answer.
    history.push({ role: 'user', content: text });
    const saved = await cmdPrompt('', { answered: true, ideaOverride: wasPending.idea });
    if (!saved) history.pop(); // generation failed: drop the answer so it can be re-sent
    return undefined;
  }
  return handleChat(text);
}

async function main() {
  const animate = isTTY && !process.env.NULLPROMPT_NO_ANIM;
  if (animate) input.mute(true);

  let loaded;
  let loadError = null;
  try {
    loaded = loadConfig();
  } catch (err) {
    loadError = err;
  }
  config = loaded ?? null;

  if (animate) {
    const lines = await loadingScreen({
      totalMs: 3500,
      shouldStop: () => exiting,
      steps: [
        { label: 'Starting NullPrompt', detail: () => `v${pkg.version}` },
        {
          label: 'Reading configuration',
          detail: () => (loadError ? 'invalid file' : config ? `${config.provider} · ${config.model}` : 'first run'),
        },
        {
          label: 'Loading Aris instructions',
          detail: () => (loadSystemPrompt().missing ? 'prompt.txt missing, using built-in' : 'config/prompt.txt'),
        },
        {
          label: 'Checking project folder',
          detail: () => {
            fs.mkdirSync(PROJECT_DIR, { recursive: true });
            return 'project/';
          },
        },
        { label: 'Getting ready' },
      ],
    });
    if (!exiting) await rickroll({ ms: 1000, url: process.env.NULLPROMPT_RICK_URL || undefined, shouldStop: () => exiting });
    if (exiting) return undefined;
    eraseUp(lines);
  }
  await printBanner({
    version: pkg.version,
    assistantName: assistantName(),
    provider: config?.provider,
    model: config?.model,
    animate,
  });
  if (animate) {
    input.mute(false);
    input.discardTyped();
  }
  starting = false;
  if (migratedLegacy) info('Settings moved from config/config.json to .env (the old file was removed).\n');

  if (loadError) {
    fail(loadError.message);
    return shutdown(1);
  }

  const problems = config ? configProblems(config) : ['no configuration found'];
  if (problems.length) {
    if (config) warn(`Configuration incomplete: ${problems.join(', ')}.`);
    else out.write(`${c.gray('No configuration found. Let\'s set things up.')}\n\n`);
    try {
      const next = await setupWizard(config);
      saveConfig(next);
      config = next;
    } catch (err) {
      if (err instanceof SetupCancelled) {
        info('\nSetup cancelled. Nothing was saved.');
        return shutdown(0);
      }
      fail(redact(err.message, config));
      return shutdown(1);
    }
    out.write('\n');
    ok('Configuration saved.');
    statusLine();
    out.write('\n');
  }

  if (loadSystemPrompt().missing) {
    warn('config/prompt.txt is missing or empty; using a minimal built-in instruction.');
  }
  info(`Type a message to talk to ${assistantName()}, or /help for commands.\n`);

  for (;;) {
    const line = await input.read(`${c.bold(c.hot(`<${userName()}>:`))} `);
    if (line === null || exiting) break;
    try {
      await handleLine(line);
    } catch (err) {
      fail(redact(err?.message || String(err), config));
    }
    if (exiting) break;
    out.write('\n');
  }
  return shutdown(0);
}

input.onSigint(() => {
  if (starting) {
    out.write('\n');
    shutdown(0);
    return;
  }
  if (busy) {
    busy.abort();
    return;
  }
  if (input.currentLine()) {
    input.clearLine();
    return;
  }
  const now = Date.now();
  if (now - lastSigint < 2500) {
    out.write('\n');
    shutdown(0);
    return;
  }
  lastSigint = now;
  out.write(`\n${c.gray('Press Ctrl+C again or type /exit to quit.')}\n`);
  input.redraw();
});

for (const signal of ['SIGTERM', 'SIGHUP']) process.on(signal, () => shutdown(0));
process.on('uncaughtException', (err) => {
  fail(redact(err?.message || String(err), config));
  shutdown(1);
});
process.on('unhandledRejection', (err) => {
  fail(redact(err?.message || String(err), config));
  shutdown(1);
});

main().catch((err) => {
  fail(redact(err?.message || String(err), config));
  shutdown(1);
});
