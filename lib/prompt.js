// lib/prompt.js — system prompt, task templates, and safe access to the project/ folder.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, SYSTEM_PROMPT_PATH, scrubKey } from './ai.js';

export const PROJECT_DIR = path.join(ROOT, 'project');
export const MAX_REFINE_BYTES = 200 * 1024;

export class ProjectError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ProjectError';
  }
}

/* ------------------------------------------------------------------ */
/* System prompt                                                       */
/* ------------------------------------------------------------------ */

const FALLBACK_SYSTEM =
  'You are {{assistant_name}}, a prompt engineering assistant. Help the user develop project ideas and turn them into clear, specific prompts for AI coding assistants. Be direct, natural and concise, and reply in the user\'s language.';

export function loadSystemPrompt() {
  try {
    const text = fs.readFileSync(SYSTEM_PROMPT_PATH, 'utf8').trim();
    if (text) return { text, missing: false };
  } catch {
    /* fall through */
  }
  return { text: FALLBACK_SYSTEM, missing: true };
}

export function buildSystemPrompt(cfg) {
  const name = cfg?.assistantName || 'Aris';
  const user = cfg?.userName || 'User';
  const { text } = loadSystemPrompt();
  const base = text.replaceAll('{{assistant_name}}', name).replaceAll('{{user_name}}', user);
  const notes = [
    '---',
    'Runtime notes from NullPrompt (not part of your persona):',
    '- You are talking to the user in a terminal. Keep replies compact and easy to read on a narrow screen.',
    '- The user can run /prompt <idea> to have you write a complete prompt that is saved as a Markdown file in project/, and /refine <file.md> <change> to edit a saved prompt. Mention them only when it is natural to do so.',
  ];
  if (cfg?.userName) notes.push(`- The user's display name is "${cfg.userName}". Use it sparingly, if at all.`);
  return `${base}\n\n${notes.join('\n')}`;
}

/* ------------------------------------------------------------------ */
/* Task templates                                                      */
/* ------------------------------------------------------------------ */

export function buildGenerateTask(idea, { allowClarify }) {
  const clarify = allowClarify
    ? [
        '- If, and only if, a critical detail is missing that you cannot reasonably infer or decide yourself, reply with one line that starts with "CLARIFY:" followed by one short message with at most 3 questions in the user\'s language, each with a default they can accept. Output nothing else in that case.',
        '- Otherwise write the prompt.',
      ]
    : [
        '- Do not ask any questions. Decide whatever is missing and state important assumptions inside the prompt.',
      ];
  return [
    'Task: write a prompt for an AI coding assistant based on the request below and on anything we have discussed so far.',
    '',
    'Output rules (read by a program, follow exactly):',
    ...clarify,
    '- The first line of a prompt reply must be "FILENAME: <short-kebab-case-name>" (2 to 4 ASCII words, no extension), then a blank line, then the prompt in Markdown.',
    '- Everything after that line is saved as the file. Include no preamble, no closing remarks, and do not wrap it in a code fence.',
    '',
    'Request:',
    idea,
  ].join('\n');
}

export function buildGenerateFollowUpTask(idea) {
  return [
    'Task: write the prompt now for the /prompt request from earlier in this conversation, using the answers the user just gave. Do not ask further questions.',
    '',
    'Output rules (read by a program, follow exactly):',
    '- The first line must be "FILENAME: <short-kebab-case-name>" (2 to 4 ASCII words, no extension), then a blank line, then the prompt in Markdown.',
    '- Everything after that line is saved as the file. Include no preamble, no closing remarks, and do not wrap it in a code fence.',
    '',
    'Original request:',
    idea,
  ].join('\n');
}

export function buildRefineTask(edit, existing) {
  return [
    'Task: edit the existing prompt below according to the requested change.',
    '',
    'Rules:',
    '- Make a focused edit. Keep every requirement, decision, name and phrase that the change does not touch.',
    '- Apply the change completely, including the knock-on edits elsewhere that keep the prompt consistent.',
    '- Do not add unrelated improvements, reorganize, or shorten.',
    '- Reply with the complete updated prompt in Markdown and nothing else: no preamble, no notes, no FILENAME line, no code fence around it.',
    '',
    'Requested change:',
    edit,
    '',
    'Existing prompt:',
    '<prompt>',
    existing.trimEnd(),
    '</prompt>',
  ].join('\n');
}

/* ------------------------------------------------------------------ */
/* Parsing model output                                                */
/* ------------------------------------------------------------------ */

export function slugify(input, max = 48) {
  const s = String(input ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  return s[max] === '-' ? cut : cut.replace(/-[^-]*$/, '') || cut;
}

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'to', 'for', 'of', 'and', 'with', 'please', 'create', 'build', 'make', 'write',
  'generate', 'buat', 'buatkan', 'bikin', 'bikinin', 'sebuah', 'suatu', 'tolong', 'saya', 'aku',
  'kamu', 'yang', 'dengan', 'untuk', 'dan', 'dari', 'di', 'ke', 'ini', 'itu',
]);

export function fallbackName(idea) {
  const words = String(idea ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 1 && !STOP_WORDS.has(w))
    .slice(0, 4);
  return slugify(words.join('-')) || 'prompt';
}

/** Removes a ```markdown fence that wraps the entire reply. Inner code blocks are left alone. */
function unwrapFence(text) {
  const m = /^(`{3,4})(?:markdown|md)[ \t]*\n([\s\S]*?)\n\1[ \t]*$/i.exec(text.trim());
  return m ? m[2] : text;
}

export function parseGeneration(raw, idea) {
  let text = unwrapFence(String(raw ?? '').trim()).trim();
  const clarify = /^CLARIFY:\s*([\s\S]+)$/i.exec(text);
  if (clarify) return { type: 'clarify', question: clarify[1].trim() };

  let name = '';
  const m = /^FILENAME:[ \t]*([^\n]*)\n?/i.exec(text);
  if (m) {
    name = m[1];
    text = text.slice(m[0].length);
  }
  text = unwrapFence(text.trim()).trim();
  const filename = slugify(name.replace(/\.md\s*$/i, '')) || fallbackName(idea);
  return { type: 'prompt', filename, body: text };
}

export function cleanRefined(raw) {
  let text = unwrapFence(String(raw ?? '').trim()).trim();
  text = text.replace(/^FILENAME:[^\n]*\n+/i, '');
  const tagged = /^<prompt>\s*\n?([\s\S]*?)\n?\s*<\/prompt>$/i.exec(text);
  if (tagged) text = tagged[1];
  return unwrapFence(text.trim()).trim();
}

/** Rough line-level change summary: how many non-empty lines were added and removed. */
export function diffStats(before, after) {
  const count = (text) => {
    const map = new Map();
    for (const line of text.split('\n')) {
      const t = line.trim();
      if (t) map.set(t, (map.get(t) ?? 0) + 1);
    }
    return map;
  };
  const a = count(before);
  const b = count(after);
  let added = 0;
  let removed = 0;
  for (const [line, n] of b) added += Math.max(0, n - (a.get(line) ?? 0));
  for (const [line, n] of a) removed += Math.max(0, n - (b.get(line) ?? 0));
  return { added, removed };
}

/* ------------------------------------------------------------------ */
/* project/ folder access                                              */
/* ------------------------------------------------------------------ */

const BAD_NAME =
  'Invalid file name. Use a plain file name from project/ (see /history); folders and paths are not allowed.';

/**
 * Turns user input into a file path that is guaranteed to sit directly inside project/.
 * Rejects separators, dot-files, and anything that resolves elsewhere (including symlinks).
 */
export function resolveProjectFile(input) {
  let name = String(input ?? '').trim();
  if (!name) throw new ProjectError('No file name given.');
  if (/[\\/\0]/.test(name) || name.startsWith('.') || name === '..') throw new ProjectError(BAD_NAME);
  if (!/\.md$/i.test(name)) name += '.md';

  const full = path.join(PROJECT_DIR, name);
  const rel = path.relative(PROJECT_DIR, full);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || rel.includes(path.sep)) {
    throw new ProjectError(BAD_NAME);
  }

  if (fs.existsSync(full)) {
    let realDir;
    let realFile;
    try {
      realDir = fs.realpathSync(PROJECT_DIR);
      realFile = fs.realpathSync(full);
    } catch {
      throw new ProjectError(BAD_NAME);
    }
    if (path.dirname(realFile) !== realDir) throw new ProjectError(BAD_NAME);
  }
  return { name, full };
}

export function projectExists(name) {
  return fs.existsSync(resolveProjectFile(name).full);
}

export function readProject(input) {
  const { name, full } = resolveProjectFile(input);
  let stat;
  try {
    stat = fs.statSync(full);
  } catch {
    throw new ProjectError(`File not found: project/${name}. Use /history to see saved prompts.`);
  }
  if (!stat.isFile()) throw new ProjectError(`project/${name} is not a regular file.`);
  if (stat.size > MAX_REFINE_BYTES) {
    throw new ProjectError(`project/${name} is larger than ${MAX_REFINE_BYTES / 1024} KB; refusing to load it.`);
  }
  return { name, full, content: fs.readFileSync(full, 'utf8') };
}

/** Atomic write inside project/. Generated text never contains the configured API key. */
export function writeProject(input, content, cfg) {
  const { name, full } = resolveProjectFile(input);
  fs.mkdirSync(PROJECT_DIR, { recursive: true });
  const body = `${scrubKey(content, cfg).replace(/\s+$/, '')}\n`;
  const tmp = path.join(PROJECT_DIR, `.${name}.${process.pid}.tmp`);
  try {
    fs.writeFileSync(tmp, body);
    fs.renameSync(tmp, full);
  } catch (err) {
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
      /* ignore */
    }
    throw new ProjectError(`Could not write project/${name} (${err.code || 'unknown error'}).`);
  }
  return { name, full, body };
}

export function nextFreeName(base) {
  const stem = slugify(base.replace(/\.md$/i, '')) || 'prompt';
  let name = `${stem}.md`;
  for (let i = 2; fs.existsSync(path.join(PROJECT_DIR, name)); i += 1) name = `${stem}-${i}.md`;
  return name;
}

export function listProjects() {
  let entries;
  try {
    entries = fs.readdirSync(PROJECT_DIR, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((e) => e.isFile() && /\.md$/i.test(e.name) && !e.name.startsWith('.'))
    .map((e) => {
      const full = path.join(PROJECT_DIR, e.name);
      const stat = fs.statSync(full);
      let title = '';
      let lines = 0;
      try {
        const text = fs.readFileSync(full, 'utf8');
        lines = text.split('\n').length;
        title = (text.split('\n').find((l) => l.trim()) ?? '').replace(/^#+\s*/, '').trim();
      } catch {
        /* unreadable file: list it without details */
      }
      return { name: e.name, mtime: stat.mtime, size: stat.size, lines, title };
    })
    .sort((a, b) => b.mtime - a.mtime);
}
