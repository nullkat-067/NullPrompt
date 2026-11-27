// lib/terminal.js — colors, logo, Markdown rendering, spinner, line input and command parsing.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import readline from 'node:readline';

const out = process.stdout;
export const isTTY = Boolean(out.isTTY);
const useColor = isTTY && !('NO_COLOR' in process.env) && process.env.TERM !== 'dumb';

const sgr = (open, close) => (s) => (useColor ? `\x1b[${open}m${s}\x1b[${close}m` : String(s));
const fg = (n) => sgr(`38;5;${n}`, 39);

export const c = {
  bold: sgr(1, 22),
  dim: sgr(2, 22),
  red: fg(160),
  hot: fg(203),
  gray: fg(245),
  green: fg(71),
  yellow: fg(179),
  fg,
};

const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;
export const stripAnsi = (s) => String(s).replace(ANSI, '');
const visibleLength = (s) => stripAnsi(s).length;

export function columns() {
  return Math.max(20, out.columns || 80);
}

/* ------------------------------------------------------------------ */
/* Logo                                                                */
/* ------------------------------------------------------------------ */

const BIG = {
  N: ['███╗   ██╗', '████╗  ██║', '██╔██╗ ██║', '██║╚██╗██║', '██║ ╚████║', '╚═╝  ╚═══╝'],
  U: ['██╗   ██╗', '██║   ██║', '██║   ██║', '██║   ██║', '╚██████╔╝', ' ╚═════╝ '],
  L: ['██╗     ', '██║     ', '██║     ', '██║     ', '███████╗', '╚══════╝'],
  P: ['██████╗ ', '██╔══██╗', '██████╔╝', '██╔═══╝ ', '██║     ', '╚═╝     '],
  R: ['██████╗ ', '██╔══██╗', '██████╔╝', '██╔══██╗', '██║  ██║', '╚═╝  ╚═╝'],
  O: [' ██████╗ ', '██╔═══██╗', '██║   ██║', '██║   ██║', '╚██████╔╝', ' ╚═════╝ '],
  M: ['███╗   ███╗', '████╗ ████║', '██╔████╔██║', '██║╚██╔╝██║', '██║ ╚═╝ ██║', '╚═╝     ╚═╝'],
  T: ['████████╗', '╚══██╔══╝', '   ██║   ', '   ██║   ', '   ██║   ', '   ╚═╝   '],
};

const MINI = {
  N: ['╔╗╔', '║║║', '╝╚╝'],
  U: ['╦ ╦', '║ ║', '╚═╝'],
  L: ['╦  ', '║  ', '╩═╝'],
  P: ['╔═╗', '╠═╝', '╩  '],
  R: ['╦═╗', '╠╦╝', '╩╚═'],
  O: ['╔═╗', '║ ║', '╚═╝'],
  M: ['╔╦╗', '║║║', '╩ ╩'],
  T: ['╔╦╗', ' ║ ', ' ╩ '],
};

function renderWord(word, font, gap = '') {
  const glyphs = [...word].map((ch) => {
    const rows = font[ch];
    const width = Math.max(...rows.map((r) => r.length));
    return rows.map((r) => r.padEnd(width));
  });
  return glyphs[0].map((_, row) => glyphs.map((g) => g[row]).join(gap));
}

const BIG_NULL = ['252', '252', '250', '248', '246', '244'];
const BIG_PROMPT = ['203', '196', '160', '160', '124', '88'];
const MINI_NULL = ['252', '248', '244'];
const MINI_PROMPT = ['203', '160', '124'];

function logoLines(cols) {
  // Wide: one line. Medium: stacked. Narrow (phones): compact 3-row logo. Tiny: plain text.
  if (cols >= 92) {
    const a = renderWord('NULL', BIG);
    const b = renderWord('PROMPT', BIG);
    return a.map((row, i) => c.fg(BIG_NULL[i])(row) + c.fg(BIG_PROMPT[i])(b[i]));
  }
  if (cols >= 56) {
    const a = renderWord('NULL', BIG);
    const b = renderWord('PROMPT', BIG);
    return [
      ...a.map((row, i) => c.fg(BIG_NULL[i])(row)),
      ...b.map((row, i) => c.fg(BIG_PROMPT[i])(row)),
    ];
  }
  if (cols >= 40) {
    const a = renderWord('NULL', MINI, ' ');
    const b = renderWord('PROMPT', MINI, ' ');
    return a.map((row, i) => `${c.fg(MINI_NULL[i])(row)} ${c.fg(MINI_PROMPT[i])(b[i])}`);
  }
  return [c.bold('NULL') + c.red('PROMPT')];
}

export async function printBanner({ version, assistantName, provider, model, animate = false }) {
  const cols = columns();
  const pad = cols >= 56 ? '  ' : ' ';
  const logo = logoLines(cols).map((l) => pad + l);
  const block = `${logo.join('\n')}\n`;

  out.write(`\n${block}`);
  if (animate && isTTY) {
    // Blink the logo three times, then leave it on.
    const up = `\x1b[${logo.length}A\r`;
    out.write('\x1b[?25l');
    cursorHidden = true;
    for (let i = 0; i < 3; i += 1) {
      await sleep(240);
      out.write(`${up}\x1b[0J`);
      await sleep(170);
      out.write(block);
    }
    out.write('\x1b[?25h');
    cursorHidden = false;
  }

  const lines = [''];
  lines.push(`${pad}${c.bold(`${assistantName} — The Digital Prompt Assistant`)}`);
  lines.push(`${pad}${c.gray(`v${version}`)}`);
  lines.push(`${pad}${c.gray('made by:')} ${c.bold(c.red('NullKat'))} ${c.gray('Development')}`);
  if (provider && model) {
    const status = `${provider} · ${model}`;
    const max = Math.max(10, cols - pad.length - 3);
    lines.push(`${pad}${c.red('●')} ${c.gray(status.length > max ? `${status.slice(0, max - 1)}…` : status)}`);
  }
  lines.push('');
  out.write(`${lines.join('\n')}\n`);
}

/* ------------------------------------------------------------------ */
/* Messages                                                            */
/* ------------------------------------------------------------------ */

export const info = (msg) => out.write(`${c.gray(msg)}\n`);
export const ok = (msg) => out.write(`${c.green('✔')} ${msg}\n`);
export const fail = (msg) => out.write(`${c.red('✖')} ${msg}\n`);
export const warn = (msg) => out.write(`${c.yellow('!')} ${msg}\n`);

export function rule(width = Math.min(columns() - 2, 52)) {
  return c.gray('─'.repeat(Math.max(8, width)));
}

/* ------------------------------------------------------------------ */
/* Markdown rendering (lightweight, terminal-friendly)                  */
/* ------------------------------------------------------------------ */

function inline(text) {
  return text
    .split(/(`[^`\n]+`)/)
    .map((part, i) => {
      if (i % 2 === 1) return c.yellow(part.slice(1, -1));
      return part
        .replace(/\*\*([^*\n]+)\*\*/g, (_, t) => c.bold(t))
        .replace(/\[([^\]\n]+)\]\((https?:[^)\s]+)\)/g, (_, t, u) => `${t} ${c.gray(`(${u})`)}`);
    })
    .join('');
}

function wrapWords(text, width, firstWidth = width) {
  const lines = [];
  let cur = '';
  let curW = 0;
  let limit = Math.max(8, firstWidth);
  for (const word of text.split(' ')) {
    const w = visibleLength(word);
    if (curW === 0) {
      cur = word;
      curW = w;
    } else if (curW + 1 + w <= limit) {
      cur += ` ${word}`;
      curW += 1 + w;
    } else {
      lines.push(cur);
      cur = word;
      curW = w;
      limit = Math.max(8, width);
    }
  }
  lines.push(cur);
  return lines;
}

function createMdRenderer(width, firstOffset = 0) {
  let inCode = false;
  let first = true;
  let lastBlank = true;
  const room = (indent) => Math.max(8, width - indent - (first ? firstOffset : 0));
  const done = (lines) => {
    first = false;
    lastBlank = false;
    return lines;
  };

  /** Renders one source line into zero or more output lines. */
  const renderLine = function renderLine(raw) {
    if (/^\s*```/.test(raw)) {
      inCode = !inCode;
      return [];
    }
    if (inCode) return done([`  ${c.gray(raw)}`]);
    if (!raw.trim()) {
      if (lastBlank) return [];
      lastBlank = true;
      return [''];
    }
    let m;
    if ((m = /^(#{1,6})\s+(.*)$/.exec(raw))) {
      return done(wrapWords(c.bold(c.hot(inline(m[2]))), width, room(0)));
    }
    if ((m = /^(\s*)[-*+]\s+(.*)$/.exec(raw))) {
      const indent = Math.min(m[1].length, 6);
      const body = wrapWords(inline(m[2]), width, room(indent + 2));
      return done(body.map((l, i) => `${' '.repeat(indent)}${i === 0 ? c.red('•') : ' '} ${l}`));
    }
    if ((m = /^(\s*)(\d+[.)])\s+(.*)$/.exec(raw))) {
      const indent = Math.min(m[1].length, 6);
      const hang = m[2].length + 1;
      const body = wrapWords(inline(m[3]), width, room(indent + hang));
      return done(body.map((l, i) => `${' '.repeat(indent)}${i === 0 ? c.red(m[2]) : ' '.repeat(m[2].length)} ${l}`));
    }
    if ((m = /^>\s?(.*)$/.exec(raw))) {
      return done(wrapWords(inline(m[1]), width, room(2)).map((l) => `${c.gray('│')} ${c.gray(l)}`));
    }
    if (/^\s*([-*_])\1{2,}\s*$/.test(raw)) return done([rule()]);
    return done(wrapWords(inline(raw.trim()), width, room(0)));
  };
  renderLine.inCode = () => inCode;
  return renderLine;
}

/** Renders a Markdown subset (headings, lists, bold, code, quotes) and wraps it to the terminal width. */
export function renderMarkdown(text, width = columns(), firstOffset = 0) {
  const render = createMdRenderer(width, firstOffset);
  return text.replace(/\r\n?/g, '\n').split('\n').flatMap(render).join('\n').trimEnd();
}

/** Prints "<Name>: reply" with the label inline on the first line. */
export function printMessage(name, text, { labelColor = c.red } = {}) {
  const label = `<${name}>:`;
  out.write(`${labelColor(label)} ${renderMarkdown(text.trim(), columns(), label.length + 1)}\n`);
}

/** Prints a reply while it is still being generated, one finished line at a time. */
export function createStreamPrinter(name) {
  const label = `<${name}>:`;
  const width = columns();
  const render = createMdRenderer(width, label.length + 1);
  let buf = '';
  let started = false;
  const emit = (lines) => {
    if (!lines.length) return;
    const body = lines.join('\n');
    out.write(started ? `${body}\n` : `${c.red(label)} ${body}\n`);
    started = true;
  };
  const balanced = (t) =>
    (t.match(/\*\*/g) || []).length % 2 === 0 &&
    (t.match(/`/g) || []).length % 2 === 0 &&
    (t.match(/\[/g) || []).length === (t.match(/\]/g) || []).length;
  // A plain paragraph can be shown line by line while it is still being written.
  const flushLong = () => {
    for (;;) {
      if (render.inCode() || /^\s*([-*+>#]|\d+[.)]|```)/.test(buf)) return;
      const limit = Math.max(16, width - (started ? 0 : label.length + 1) - 2);
      if (buf.length < limit + 14) return;
      const cut = buf.lastIndexOf(' ', limit);
      if (cut <= 0 || !balanced(buf.slice(0, cut))) return;
      emit(render(buf.slice(0, cut)));
      buf = buf.slice(cut + 1);
    }
  };
  return {
    write(delta) {
      buf += delta;
      const parts = buf.split('\n');
      buf = parts.pop();
      emit(parts.flatMap((l) => render(l.replace(/\r$/, ''))));
      flushLong();
    },
    end() {
      if (buf.trim()) emit(render(buf));
      buf = '';
    },
    get started() {
      return started;
    },
  };
}

/* ------------------------------------------------------------------ */
/* Spinner                                                             */
/* ------------------------------------------------------------------ */

const FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
let cursorHidden = false;
let altScreen = false;
process.on('exit', () => {
  if (!isTTY) return;
  if (altScreen) out.write('\x1b[0m\x1b[?1049l');
  if (cursorHidden || altScreen) out.write('\x1b[?25h');
});

export function spinner(label) {
  if (!isTTY) return { stop() {}, update() {} };
  const start = Date.now();
  let text = label;
  let stopped = false;
  let i = 0;
  const draw = () => {
    const secs = Math.floor((Date.now() - start) / 1000);
    const hint = secs >= 3 ? ` ${secs}s${columns() >= 44 ? ' · Ctrl+C cancels' : ''}` : '';
    const line = `${text}${hint}`.slice(0, columns() - 3);
    out.write(`\r\x1b[2K${c.red(FRAMES[i % FRAMES.length])} ${c.gray(line)}`);
    i += 1;
  };
  out.write('\x1b[?25l');
  cursorHidden = true;
  draw();
  const timer = setInterval(draw, 90);
  return {
    update(next) {
      text = next;
    },
    stop() {
      if (stopped) return;
      stopped = true;
      clearInterval(timer);
      out.write('\r\x1b[2K\x1b[?25h');
      cursorHidden = false;
    },
  };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Moves up `n` lines and clears everything below (removes the loading checklist). */
export function eraseUp(n) {
  if (isTTY && n > 0) out.write(`\x1b[${n}A\r\x1b[0J`);
}

/**
 * Startup checklist: one step per line, top to bottom. Each step spins for its share of `totalMs`,
 * turns into a check mark, and the next one starts on the line below.
 * `steps` is [{ label, detail?: () => string }]. Resolves to the number of lines printed.
 */
export async function loadingScreen({ steps, totalMs = 3500, shouldStop = () => false }) {
  if (!isTTY) return 0;
  const pad = columns() >= 56 ? '  ' : ' ';
  const per = totalMs / steps.length;
  const fit = (text) => text.slice(0, Math.max(8, columns() - pad.length - 4));
  out.write('\x1b[?25l');
  cursorHidden = true;
  let lines = 0;
  for (const step of steps) {
    if (shouldStop()) break;
    let detail = '';
    try {
      detail = step.detail?.() ?? '';
    } catch {
      detail = '';
    }
    const full = detail ? `${step.label} · ${detail}` : step.label;
    const text = full.length <= fit(full).length ? full : fit(step.label); // no room: drop the detail
    const shownLabel = text.slice(0, step.label.length);
    const shownDetail = text.slice(step.label.length);
    const started = Date.now();
    let frame = 0;
    while (Date.now() - started < per && !shouldStop()) {
      out.write(`\r\x1b[2K${pad}${c.red(FRAMES[frame % FRAMES.length])} ${c.gray(text)}`);
      frame += 1;
      await sleep(70);
    }
    out.write(`\r\x1b[2K${pad}${c.green('✔')} ${shownLabel}${c.gray(shownDetail)}\n`);
    lines += 1;
  }
  out.write('\x1b[?25h');
  cursorHidden = false;
  return lines;
}

/**
 * Plays `curl ascii.live/rick` for `ms` milliseconds on the alternate screen, then restores the
 * screen exactly as it was. Any failure (offline, blocked, slow) skips it silently.
 */
export async function rickroll({
  ms = 1000,
  url = 'https://ascii.live/rick',
  connectMs = 2000,
  shouldStop = () => false,
} = {}) {
  if (!isTTY) return false;
  const ctrl = new AbortController();
  let timer = setTimeout(() => ctrl.abort(), connectMs);
  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'curl/8.5.0', Accept: '*/*' }, signal: ctrl.signal });
    if (!res.ok || !res.body) return false;
    const reader = res.body.getReader();
    const first = await reader.read(); // still covered by the connect timeout
    if (first.done || shouldStop()) return false;
    clearTimeout(timer);
    out.write('\x1b[?1049h\x1b[?25l\x1b[2J\x1b[H');
    altScreen = true;
    const end = Date.now() + ms;
    timer = setTimeout(() => ctrl.abort(), ms + 150); // a stalled stream can't hold up startup
    out.write(first.value);
    while (Date.now() < end && !shouldStop()) {
      const { done, value } = await reader.read();
      if (done) break;
      out.write(value);
    }
    return true;
  } catch {
    return altScreen;
  } finally {
    clearTimeout(timer);
    ctrl.abort();
    if (altScreen) {
      out.write('\x1b[0m\x1b[?25h\x1b[?1049l');
      altScreen = false;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Clipboard                                                           */
/* ------------------------------------------------------------------ */

const TERMUX_CLIP = '/data/data/com.termux/files/usr/bin/termux-clipboard-set';

function pipeTo(cmd, args, input, timeoutMs = 4000) {
  return new Promise((resolve) => {
    let child;
    try {
      // Own process group (not on Windows), so a timeout can stop the tool and anything it started.
      child = spawn(cmd, args, { stdio: ['pipe', 'ignore', 'ignore'], detached: process.platform !== 'win32' });
    } catch {
      resolve(false);
      return;
    }
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(ok);
    };
    const timer = setTimeout(() => {
      try {
        if (process.platform === 'win32') child.kill('SIGKILL');
        else process.kill(-child.pid, 'SIGKILL');
      } catch {
        /* already gone */
      }
      finish(false);
    }, timeoutMs);
    child.on('error', () => finish(false)); // tool not installed
    child.on('close', (code) => finish(code === 0));
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

function clipboardTools(text) {
  const tools = [];
  const custom = (process.env.NULLPROMPT_COPY_CMD || '').trim();
  if (custom) {
    const [cmd, ...args] = custom.split(/\s+/);
    tools.push({ name: cmd, cmd, args });
  }
  tools.push({ name: 'termux-clipboard-set', cmd: 'termux-clipboard-set', args: [] });
  if (fs.existsSync(TERMUX_CLIP)) tools.push({ name: 'termux-clipboard-set', cmd: TERMUX_CLIP, args: [] });
  if (process.platform === 'darwin') tools.push({ name: 'pbcopy', cmd: 'pbcopy', args: [] });
  if (process.platform === 'win32') {
    // clip.exe reads UTF-16 with a BOM correctly; plain UTF-8 would garble non-ASCII text.
    tools.push({ name: 'clip', cmd: 'clip', args: [], input: Buffer.from(`﻿${text}`, 'utf16le') });
  } else if (process.platform !== 'darwin') {
    tools.push({ name: 'wl-copy', cmd: 'wl-copy', args: [] });
    tools.push({ name: 'xclip', cmd: 'xclip', args: ['-selection', 'clipboard'] });
    tools.push({ name: 'xsel', cmd: 'xsel', args: ['--clipboard', '--input'] });
    tools.push({ name: 'clip.exe', cmd: 'clip.exe', args: [], input: Buffer.from(`﻿${text}`, 'utf16le') }); // WSL
  }
  return tools;
}

/**
 * Puts `text` on the system clipboard using whatever tool the machine has.
 * Resolves to { ok: true, tool }, or { ok: false, unconfirmed } where `unconfirmed` means the
 * text was also offered to the terminal through an OSC 52 sequence, whose result cannot be known.
 */
export async function copyToClipboard(text) {
  for (const tool of clipboardTools(text)) {
    if (await pipeTo(tool.cmd, tool.args, tool.input ?? text)) return { ok: true, tool: tool.name };
  }
  const payload = Buffer.from(text, 'utf8').toString('base64');
  if (isTTY && payload.length <= 100_000) {
    const seq = `\x1b]52;c;${payload}\x07`;
    out.write(process.env.TMUX ? `\x1bPtmux;${seq.replace(/\x1b/g, '\x1b\x1b')}\x1b\\` : seq);
    return { ok: false, unconfirmed: true };
  }
  return { ok: false, unconfirmed: false };
}

/* ------------------------------------------------------------------ */
/* Command parsing                                                     */
/* ------------------------------------------------------------------ */

/** "/refine file.md make it faster" -> { name: 'refine', args: 'file.md make it faster' }. Returns null for non-commands. */
export function parseCommand(line) {
  const m = /^\/([A-Za-z][\w-]*)(?:\s+([\s\S]*))?$/.exec(String(line).trim());
  if (!m) return null;
  return { name: m[1].toLowerCase(), args: (m[2] ?? '').trim() };
}

const QUOTES = { '"': '"', "'": "'", '“': '”', '‘': '’' };

/** Splits off the first argument, honoring quotes, and returns the rest untouched. */
export function splitFirstArg(args) {
  const s = String(args ?? '').trim();
  if (!s) return { first: '', rest: '' };
  const close = QUOTES[s[0]];
  if (close) {
    const end = s.indexOf(close, 1);
    if (end > 0) return { first: s.slice(1, end), rest: s.slice(end + 1).trim() };
  }
  const m = /^(\S+)\s*([\s\S]*)$/.exec(s);
  return { first: m[1], rest: m[2].trim() };
}

/* ------------------------------------------------------------------ */
/* Line input                                                          */
/* ------------------------------------------------------------------ */

/**
 * A queue-based line reader. It works for interactive terminals and for piped stdin
 * (lines that arrive while a request is running are kept, not lost).
 * read() resolves to null on end of input, or when a sub-prompt is cancelled with Ctrl+C.
 */
export function createInput({ composeCommand = '/prompt' } = {}) {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: Boolean(process.stdin.isTTY && out.isTTY),
    historySize: 200,
    prompt: '',
  });

  const queue = [];
  let waiter = null;
  let waitingSub = false;
  let closed = false;
  let muted = false;
  let sigintHandler = null;

  // While reading a secret, readline may redraw "prompt + typed text". Show only the prompt part.
  let maskPrompt = '';
  const nativeWrite = rl._writeToOutput?.bind(rl);
  if (nativeWrite) {
    rl._writeToOutput = (s) => {
      if (!muted) nativeWrite(s);
      else if (maskPrompt && s.startsWith(maskPrompt)) nativeWrite(maskPrompt);
    };
  }

  const settle = (value) => {
    const w = waiter;
    waiter = null;
    waitingSub = false;
    if (w) w(value);
  };

  /* ---- multi-line compose (Ctrl+N to start, Ctrl+K to send) ---- */
  const MULTI_PROMPT = c.red('> ');
  let multi = null; // { lines: [] } while composing

  const wipeLine = () => {
    rl.write(null, { ctrl: true, name: 'e' });
    rl.write(null, { ctrl: true, name: 'u' });
  };

  function startMulti() {
    const seed = rl.line; // whatever was already typed becomes the first line
    multi = { lines: seed.trim() ? [seed] : [] };
    wipeLine();
    const hint = columns() >= 64 ? 'Multi-line · Enter: new line · Ctrl+K: send · Ctrl+C: cancel' : 'Enter: new line · Ctrl+K: send';
    out.write(`\r\x1b[2K${c.gray(hint)}\n`);
    for (const l of multi.lines) out.write(`${MULTI_PROMPT}${l}\n`);
    rl.setPrompt(MULTI_PROMPT);
    rl.prompt();
  }

  function finishMulti() {
    const lines = multi.lines;
    const tail = rl.line; // text typed after the last Enter (read before readline handles the key itself)
    if (tail.trim()) lines.push(tail);
    multi = null;
    rl.setPrompt(''); // readline redraws its prompt after this key; keep that invisible
    wipeLine();
    out.write('\r\x1b[2K');
    if (tail.trim()) out.write(`${MULTI_PROMPT}${tail}\n`); // the wipe erased it; keep it visible
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    let text = lines.join('\n');
    if (!text.trim()) {
      out.write(`${c.gray('Nothing to send.')}\n`);
      settle('');
      return;
    }
    if (!/^\s*\//.test(text)) text = `${composeCommand} ${text}`;
    const count = lines.length;
    out.write(`${c.gray(`↳ sending ${count} line${count === 1 ? '' : 's'} · ${text.length.toLocaleString('en-US')} chars`)}\n`);
    settle(text);
  }

  function cancelMulti() {
    multi = null;
    rl.setPrompt('');
    wipeLine();
    out.write(`\r\x1b[2K${c.gray('Cancelled.')}\n`);
    settle('');
  }

  if (rl.terminal) {
    // Runs before readline's own handling, so Ctrl+K sees the full line even with the cursor mid-text.
    process.stdin.prependListener('keypress', (_str, key) => {
      if (!key?.ctrl || key.meta) return;
      if (key.name === 'n' && !multi && waiter && !waitingSub && !muted) startMulti();
      else if (key.name === 'k' && multi) finishMulti();
    });
  }

  rl.on('line', (line) => {
    if (multi) {
      multi.lines.push(line);
      rl.setPrompt(MULTI_PROMPT);
      rl.prompt();
      return;
    }
    if (waiter) settle(line);
    else queue.push(line);
  });
  rl.on('close', () => {
    closed = true;
    settle(null);
  });
  rl.on('SIGINT', () => {
    if (multi) {
      cancelMulti();
      return;
    }
    if (waiter && waitingSub) {
      rl.write(null, { ctrl: true, name: 'u' });
      muted = false;
      out.write('\n');
      settle(null);
    } else if (sigintHandler) {
      sigintHandler();
    }
  });
  if (!rl.terminal) process.on('SIGINT', () => sigintHandler?.());

  function read(promptText = '', { hidden = false, sub = false } = {}) {
    if (queue.length) {
      const line = queue.shift();
      if (!rl.terminal) out.write(`${promptText}${hidden ? '' : line}\n`);
      return Promise.resolve(line);
    }
    if (closed) return Promise.resolve(null);
    return new Promise((resolve) => {
      waitingSub = sub;
      waiter = (line) => {
        const wasMuted = muted;
        muted = false;
        if (rl.terminal) {
          if (wasMuted && line !== null) out.write('\n');
        } else if (line !== null) {
          out.write(`${hidden ? '' : line}\n`);
        }
        resolve(line);
      };
      rl.setPrompt(promptText);
      if (hidden) {
        maskPrompt = promptText;
        muted = true;
      }
      rl.prompt();
    });
  }

  return {
    read,
    onSigint(fn) {
      sigintHandler = fn;
    },
    currentLine: () => rl.line || '',
    clearLine() {
      rl.write(null, { ctrl: true, name: 'u' });
    },
    redraw() {
      if (waiter && rl.terminal) rl.prompt(true);
    },
    /** Hides keystroke echo (used during the startup animation). */
    mute(value) {
      muted = value;
      maskPrompt = '';
    },
    /** Drops anything typed while the app was busy starting up (interactive terminals only). */
    discardTyped() {
      if (!rl.terminal) return;
      queue.length = 0;
      rl.write(null, { ctrl: true, name: 'u' });
    },
    close() {
      rl.close();
    },
    get closed() {
      return closed;
    },
  };
}
