import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execSync } from 'node:child_process';

export function findRoot(start = process.cwd()) {
  let dir = path.resolve(start);
  for (;;) {
    if (fs.existsSync(path.join(dir, '.lean', 'state.json'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

export const globalHome = () => process.env.LEAN_HOME || path.join(os.homedir(), '.lean');

export function git(args) {
  try {
    // windowsHide: on Windows a detached caller (lean ui) otherwise flashes a console window per call.
    return execSync(`git ${args}`, { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }).toString().trim();
  } catch {
    return null;
  }
}

export function parseArgs(argv, booleans = []) {
  const pos = [];
  const opt = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    // `--` ends the options: everything after it is kept as-is in opt['--'] (e.g. a command to run).
    if (a === '--') {
      opt['--'] = argv.slice(i + 1);
      break;
    }
    if (!a.startsWith('--')) {
      pos.push(a);
      continue;
    }
    const key = a.slice(2);
    const eq = key.indexOf('=');
    if (eq >= 0) opt[key.slice(0, eq)] = key.slice(eq + 1);
    else if (booleans.includes(key)) opt[key] = true;
    else opt[key] = argv[++i] ?? '';
  }
  return { pos, opt };
}

// Join argv words back into one shell command line. Words with spaces or shell characters are
// double-quoted, so `lean test -- cargo test "a b"` needs no quotes nested inside quotes.
// cmd.exe (Windows) treats only `"` specially inside double quotes; sh also expands \ $ and `.
export const shellJoin = (words, win = process.platform === 'win32') =>
  words
    .map((w) =>
      w === '' || /[\s"'`$&|;<>()^%!*?]/.test(w) ? `"${w.replace(win ? /(")/g : /(["\\$`])/g, '\\$1')}"` : w,
    )
    .join(' ');

export const list = (v) =>
  (Array.isArray(v) ? v : String(v ?? '').split(','))
    .map((s) => String(s).trim())
    .filter(Boolean);

export const today = () => new Date().toLocaleDateString('sv-SE');

const unquote = (s) => (/^(["']).*\1$/.test(s) ? s.slice(1, -1) : s);

// Minimal frontmatter: `key: value`, `key: [a, b]`, or block lists (`  - a`).
export function parseNote(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!m) return { data: {}, body: text };
  const data = {};
  let lastKey = null;
  for (const line of m[1].split(/\r?\n/)) {
    const item = /^\s+-\s+(.*)$/.exec(line);
    if (item && lastKey) {
      if (!Array.isArray(data[lastKey])) data[lastKey] = [];
      data[lastKey].push(unquote(item[1].trim()));
      continue;
    }
    const kv = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (!kv) continue;
    lastKey = kv[1];
    const v = kv[2].trim();
    data[lastKey] = v.startsWith('[') && v.endsWith(']') ? list(v.slice(1, -1)).map(unquote) : unquote(v);
  }
  return { data, body: m[2] };
}

export function serialize(data, body) {
  const lines = Object.entries(data)
    .filter(([, v]) => v !== undefined && v !== null)
    .map(([k, v]) => `${k}: ${Array.isArray(v) ? `[${v.join(', ')}]` : v}`);
  return `---\n${lines.join('\n')}\n---\n${body}`;
}

export function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

export const writeJson = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n');

// Trailing digits only, so a prefix with digits in it (`V2-003`) still sorts by number.
const num = (id) => parseInt(String(id).match(/(\d+)$/)?.[1] || '', 10) || 0;

const DEFAULT_IDS = { task: 'T', spec: 'S' };
const cleanPrefix = (v, d) => {
  const s = String(v || '').trim().toUpperCase();
  return /^[A-Z][A-Z0-9_]*$/.test(s) ? s : d;
};

// Task and spec id prefixes from `ids` in .lean/config.json (default T and S). New ids use `task`/`spec`;
// `accept` also keeps the defaults so cards made before a rename are still found.
export function idPrefixes(root) {
  const ids = readJson(path.join(root, '.lean', 'config.json'), {}).ids || {};
  const task = cleanPrefix(ids.task, DEFAULT_IDS.task);
  const spec = cleanPrefix(ids.spec, DEFAULT_IDS.spec);
  return { task, spec, accept: { task: [...new Set([task, 'T'])], spec: [...new Set([spec, 'S'])] } };
}

// An id at the start of a file name, e.g. `T-001` in `T-001-login.md`.
export const idRe = (prefixes) => new RegExp(`^(?:${prefixes.join('|')})-\\d+`, 'i');

// Optional issue tracker (e.g. Linear): `tracker.field` is the frontmatter field holding the issue id, and
// `tracker.url` links it, with `{id}` replaced. Without a tracker, cards and specs have no ref.
export function trackerOf(root) {
  const t = readJson(path.join(root, '.lean', 'config.json'), {}).tracker || {};
  if (!/^[a-z][\w-]*$/i.test(String(t.field || ''))) return null;
  const url = typeof t.url === 'string' && /^https?:\/\/.*\{id\}/.test(t.url) ? t.url : null;
  return { field: t.field, url };
}

const refOf = (tracker, data) => (tracker && String(data[tracker.field] ?? '').trim()) || null;
export const refUrl = (tracker, ref) => (tracker?.url && ref ? tracker.url.replace('{id}', encodeURIComponent(ref)) : null);

// `T-014 · MED-23` when the card has a tracker ref, else `T-014`.
export const tagOf = (x) => (x.ref ? `${x.id} · ${x.ref}` : x.id);

// The card's commit subject. The ref goes last so the subject still starts with "T-NNN:" (commitFor relies on it).
export const commitSubject = (c) => `${c.id}: ${c.data.title || ''}${c.ref ? ` (${c.ref})` : ''}`;

export function loadCards(root) {
  const re = idRe(idPrefixes(root).accept.task);
  const tracker = trackerOf(root);
  const cards = [];
  for (const [sub, inDone] of [['tasks', false], [path.join('tasks', 'done'), true]]) {
    const dir = path.join(root, '.lean', sub);
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) {
      if (!re.test(f) || !/\.md$/i.test(f)) continue;
      const file = path.join(dir, f);
      const { data, body } = parseNote(fs.readFileSync(file, 'utf8'));
      const id = String(data.id || f.match(re)[0]).toUpperCase();
      cards.push({ id, ref: refOf(tracker, data), file, data, body, done: inDone || data.status === 'done' });
    }
  }
  return cards.sort((a, b) => num(a.id) - num(b.id));
}

export function readyCards(cards) {
  const done = new Set(cards.filter((c) => c.done).map((c) => c.id));
  return cards.filter(
    (c) => !c.done && c.data.status !== 'doing' && list(c.data.depends).every((d) => done.has(d.toUpperCase()))
  );
}

// Focus is computed from the cards so it can never go stale: the active spec, its progress, and what's next.
export function focusLine(root, cards = loadCards(root)) {
  if (!cards.length) {
    const waiting = loadSpecs(root).find(needsResearch);
    if (waiting) return `${waiting.id} ${waiting.data.title || ''} needs research — next: /lean:research ${waiting.id}`;
    return 'no cards yet — next: /lean:grill <topic>';
  }
  const open = cards.filter((c) => !c.done);
  const doing = open.filter((c) => c.data.status === 'doing');
  const ready = readyCards(cards);
  const pick = doing[0] || ready[0] || open[0] || cards[cards.length - 1];
  const specId = pick.data.spec ? String(pick.data.spec).toUpperCase() : null;
  const inScope = specId ? cards.filter((c) => String(c.data.spec || '').toUpperCase() === specId) : cards;
  const specTitle = specId ? loadSpecs(root).find((s) => s.id === specId)?.data.title : null;

  const parts = [specId ? `${specId} ${specTitle || ''}`.trim() : 'All cards'];
  parts.push(`${inScope.filter((c) => c.done).length}/${inScope.length} done`);
  if (!open.length) parts.push('all cards done — next: /lean:review, then /lean:grill the next phase');
  else if (doing.length) parts.push(`now: ${doing.map(tagOf).join(', ')}`);
  else if (ready.length) parts.push(`next: ${tagOf(ready[0])} ${ready[0].data.title || ''}`.trim());
  else parts.push('open cards are waiting on dependencies');
  return parts.join(' · ');
}

export function render(root) {
  const st = readJson(path.join(root, '.lean', 'state.json'), {});
  const cards = loadCards(root);
  const open = cards.filter((c) => !c.done);
  const doing = open.filter((c) => c.data.status === 'doing');
  const ready = readyCards(cards);
  const waiting = open.length - doing.length - ready.length;
  const label = (c) => `${tagOf(c)} ${c.data.title || ''}`.trim();

  const out = [`# STATE — ${st.project || path.basename(root)}`];
  out.push(`Focus: ${focusLine(root, cards)}`);
  if (st.note) out.push(`Note: ${st.note}`);
  out.push(`Now: ${doing.length ? doing.map(label).join('; ') : '—'}`);
  const readyText = ready.length
    ? ready.slice(0, 6).map(label).join('; ') + (ready.length > 6 ? ` (+${ready.length - 6})` : '')
    : '—';
  out.push(`Ready: ${readyText}${waiting > 0 ? ` · waiting on deps: ${waiting}` : ''}`);
  const research = loadSpecs(root).filter(needsResearch);
  if (research.length) {
    const open = (s) => researchOf(s).filter((q) => !q.answer).length;
    out.push(`Research: ${research.map((s) => `${s.id} (${open(s)} open) → /lean:research ${s.id}`).join('; ')}`);
  }
  if (st.blockers?.length) {
    out.push('Blockers:');
    st.blockers.forEach((b, i) => out.push(`  ${i + 1}. ${b}`));
  }
  if (st.recent?.length) {
    out.push('Recent:');
    for (const r of st.recent.slice(0, 5)) {
      const sha = r.commit || commitFor(root, r.id);
      const commit = sha ? ` @${sha}` : '';
      const notes = r.notes?.length ? ` zk:${r.notes.join(',')}` : '';
      out.push(`  - ${r.date} ${tagOf(r)} ${r.title || ''}${commit}${notes}`);
    }
  }
  if (st.reviewed) out.push(`Last review: ${st.reviewed}`);
  if (st.secured) out.push(`Last security review: ${st.secured.sha} (${st.secured.date})`);
  return out.join('\n');
}

const commitShas = new Map();

// The latest commit whose message starts with "T-NNN:" (the card commit or its merge). `lean done` runs before
// that commit exists, so the sha is looked up here instead of being recorded.
export function commitFor(root, id) {
  // Misses are cached too: lean ui asks for every done card on each 4-second poll.
  if (!commitShas.has(id)) commitShas.set(id, git(`-C "${root}" log -1 --format=%h --grep="^${id}:"`) || null);
  return commitShas.get(id);
}

export function writeState(root) {
  const note = '_Generated by the lean CLI. Change it with `lean focus|block|start|done`, not by hand._';
  fs.writeFileSync(path.join(root, '.lean', 'STATE.md'), `${render(root)}\n\n${note}\n`);
}

export const daysUntil = (date) => Math.ceil((new Date(date) - new Date(today())) / 864e5);

export function loadNotes(root) {
  const vaults = [
    ...(root ? [{ scope: 'P', dir: path.join(root, '.lean', 'zk') }] : []),
    { scope: 'G', dir: path.join(globalHome(), 'zk') },
  ];
  const notes = [];
  for (const v of vaults) {
    if (!fs.existsSync(v.dir)) continue;
    for (const f of fs.readdirSync(v.dir)) {
      if (!f.endsWith('.md')) continue;
      const file = path.join(v.dir, f);
      const { data, body } = parseNote(fs.readFileSync(file, 'utf8'));
      notes.push({ scope: v.scope, file, data, body, id: String(data.id || f.slice(0, 15)) });
    }
  }
  return notes.sort((a, b) => b.id.localeCompare(a.id));
}

// ---- note search: plain term matching, zero tokens ----
const STOP = new Set(
  'a all an and any are as at be but by can for from has have in into is it its no not of on one only or so than that the then this to via was when with'.split(
    ' '
  )
);

// Words of a text. camelCase identifiers also yield their parts: closeTransaction → closetransaction, close, transaction.
export function terms(text) {
  const out = new Set();
  const s = String(text ?? '');
  for (const src of [s, s.replace(/([a-z0-9])([A-Z])/g, '$1 $2')]) {
    for (const w of src.toLowerCase().split(/[^a-z0-9]+/)) if (w.length > 1 && !STOP.has(w)) out.add(w);
  }
  return out;
}

// 1 for the same word, 0.6 when one is a prefix of the other (judge/judges, test/testing), else 0.
const wordMatch = (q, k) => (q === k ? 1 : q.length >= 4 && k.length >= 4 && (k.startsWith(q) || q.startsWith(k)) ? 0.6 : 0);

function bestMatch(set, q) {
  let m = 0;
  for (const k of set) {
    const x = wordMatch(q, k);
    if (x > m && (m = x) === 1) break;
  }
  return m;
}

const noteTerms = (n) =>
  (n._terms ||= {
    title: terms(n.data.title),
    tags: terms(list(n.data.tags).join(' ')),
    body: terms(`${n.body} ${n.data.source || ''}`),
  });

const anyField = (n, q) => {
  const t = noteTerms(n);
  return Math.max(bestMatch(t.title, q), bestMatch(t.tags, q), bestMatch(t.body, q));
};

// Inverse document frequency: a word found in few notes weighs more than one found in many.
function idfOver(notes) {
  const cache = new Map();
  return (q) => {
    if (!cache.has(q)) {
      const df = notes.filter((n) => anyField(n, q) > 0).length;
      cache.set(q, Math.log(1 + (notes.length - df + 0.5) / (df + 0.5)));
    }
    return cache.get(q);
  };
}

// Ranked search: title matches beat tags beat body, rare words beat common ones, weak hits are dropped.
export function searchNotes(notes, query, limit = 5) {
  const words = [...terms(query)];
  if (!words.length) return [];
  const idf = idfOver(notes);
  const ranked = notes
    .map((n) => {
      const t = noteTerms(n);
      const score = words.reduce(
        (s, w) => s + idf(w) * Math.max(3 * bestMatch(t.title, w), 2 * bestMatch(t.tags, w), bestMatch(t.body, w)),
        0
      );
      return { n, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || b.n.id.localeCompare(a.n.id));
  const floor = (ranked[0]?.score || 0) * 0.4;
  return ranked
    .filter((x) => x.score >= floor)
    .slice(0, limit)
    .map((x) => x.n);
}

// Tuned on SharkTank's 77 notes: 0.6 refused 7 related-but-distinct notes; 0.68 flags only the true overlap.
export const SIMILAR = 0.68;

// The existing note closest to a draft, when the two overlap enough to be the same claim.
// Similarity averages how much of the draft's title the note covers and how much of the note's title the draft covers.
export function similarNote(notes, draft) {
  const idf = idfOver(notes);
  const draftTitle = [...terms(draft.title)];
  const draftAll = terms(`${draft.title} ${list(draft.tags).join(' ')} ${draft.body || ''}`);
  const cover = (words, has) => {
    const total = words.reduce((s, w) => s + idf(w), 0);
    return total ? words.reduce((s, w) => s + idf(w) * has(w), 0) / total : 0;
  };
  let best = null;
  for (const n of notes) {
    const sim =
      (cover(draftTitle, (w) => anyField(n, w)) + cover([...noteTerms(n).title], (w) => bestMatch(draftAll, w))) / 2;
    if (sim >= SIMILAR && (!best || sim > best.sim)) best = { n, sim };
  }
  return best;
}

export const noteLine = (n) => {
  const tags = list(n.data.tags);
  return `${n.scope} ${n.id} ${String(n.data.type || '?').padEnd(8)} ${n.data.title || ''}${
    tags.length ? '  ' + tags.map((t) => '#' + t).join(' ') : ''
  }${n.data.superseded_by ? `  (superseded by ${n.data.superseded_by})` : ''}`;
};

// The line that says what to do: Apply, else Fix, else the first body line.
export function applyLine(n, max = 160) {
  const lines = String(n.body || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const line = lines.find((l) => /^apply:/i.test(l)) || lines.find((l) => /^fix:/i.test(l)) || lines[0] || '';
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

export function loadSpecs(root) {
  const dir = path.join(root, '.lean', 'specs');
  if (!fs.existsSync(dir)) return [];
  const re = idRe(idPrefixes(root).accept.spec);
  const tracker = trackerOf(root);
  return fs
    .readdirSync(dir)
    .filter((f) => re.test(f) && /\.md$/i.test(f))
    .map((f) => {
      const file = path.join(dir, f);
      const { data, body } = parseNote(fs.readFileSync(file, 'utf8'));
      return { id: String(data.id || f.match(re)[0]).toUpperCase(), ref: refOf(tracker, data), file, data, body };
    })
    .sort((a, b) => num(a.id) - num(b.id));
}

// A spec's `## Research` section: `- R1: question`, answered by a following `→ answer` (or `Answer:`) line.
export function researchOf(spec) {
  const section = spec.body.split(/^## /m).find((s) => /^Research\b/i.test(s));
  if (!section) return [];
  const items = [];
  for (const line of section.split(/\r?\n/).slice(1)) {
    const q = /^\s*-\s*(R\d+)\s*[:.]\s*(.*)$/i.exec(line);
    if (q) {
      items.push({ id: q[1].toUpperCase(), question: q[2].trim(), answer: null });
      continue;
    }
    const a = /^\s*(?:→|->|answer:)\s*(.+)$/i.exec(line);
    if (a && items.length && !items[items.length - 1].answer) items[items.length - 1].answer = a[1].trim();
  }
  return items;
}

export const needsResearch = (spec) => String(spec.data.status || '').toLowerCase() === 'needs-research';

export function buildReport(root, since = new Date(Date.now() - 7 * 864e5).toLocaleDateString('sv-SE')) {
  const st = readJson(path.join(root, '.lean', 'state.json'), {});
  const cfg = readJson(path.join(root, '.lean', 'config.json'), {});
  const cards = loadCards(root);
  const done = cards.filter((c) => c.done);
  const recentDone = done.filter((c) => String(c.data.done || '') >= since);
  const doing = cards.filter((c) => !c.done && c.data.status === 'doing');
  const ready = readyCards(cards);
  const waiting = cards.length - done.length - doing.length - ready.length;
  const pct = cards.length ? Math.round((done.length / cards.length) * 100) : 0;
  const days = cfg.deadline ? daysUntil(cfg.deadline) : null;
  const tracker = trackerOf(root);
  const ref = (c) => {
    const url = refUrl(tracker, c.ref);
    return c.ref ? ` · ${url ? `[${c.ref}](${url})` : c.ref}` : '';
  };
  const row = (c) => `- **${c.id}**${ref(c)} ${c.data.title || ''}`;
  const section = (title, items) => ['', `## ${title}`, ...(items.length ? items : ['- none'])];

  return [
    `# ${st.project || path.basename(root)} — progress report`,
    '',
    `_${today()}${days != null ? ` · ${days} days to ${cfg.deadlineLabel || cfg.deadline}` : ''}_`,
    '',
    `**Progress:** ${done.length}/${cards.length} tasks done (${pct}%)`,
    '',
    `**Focus:** ${focusLine(root, cards)}`,
    ...(st.note ? ['', `**Note:** ${st.note}`] : []),
    ...section(
      `Done since ${since} (${recentDone.length})`,
      recentDone.map((c) => `${row(c)}${c.data.done ? ` (${c.data.done})` : ''}`)
    ),
    ...section(`In progress (${doing.length})`, doing.map(row)),
    ...section(`Up next (${ready.length})`, ready.slice(0, 8).map(row)),
    ...(waiting > 0 ? ['', `_${waiting} more tasks are waiting on the ones above._`] : []),
    ...section(`Blockers (${st.blockers?.length || 0})`, (st.blockers || []).map((b) => `- ${b}`)),
    '',
  ].join('\n');
}

// ---- test output: keep whole failure blocks and the summary, drop the rest ----
const ANSI = /\x1b\[[0-9;]*[A-Za-z]/g;
export const stripAnsi = (s) => String(s).replace(ANSI, '');
// Lines that sum up a run: vitest/jest, mocha, cargo, pytest, go, node --test, eslint, tsc, junit.
const SUMMARY =
  /^\s*(Test Files|Tests|Test Suites|Suites?)\s*:?\s+\d|\b\d+ (passing|failing|pending)\b|^test result:|^=+ .*\b\d+ (passed|failed|errors?)\b.*=+$|^(ok|FAIL)\s+\S+\s+[\d.]+s$|^ℹ (tests|pass|fail) \d+|✖ \d+ problems?|Found \d+ errors?|^Tests run: \d+/;
// A failure block starts here: cargo test/compile, pytest, go, jest, vitest, node --test, tap, mocha.
const BLOCK_START =
  /^---- .+ stdout ----$|^error(\[E\d+\])?: (?!could not compile|test failed)|^_{3,} .+ _{3,}$|^--- FAIL: |^panic: |^\s*● |^ FAIL |^test at .+:\d+:\d+$|^not ok \d+ |^\s+\d+\) \S/;
// ... and ends at the next start, a summary line, or one of these.
const BLOCK_STOP =
  /^failures:$|^=+ short test summary|^⎯+ Failed Tests|^⎯+\[\d+\/\d+\]⎯|^For more information about this error|^(Snapshots|Time|Ran all test suites)|^warning: build failed/;
// Inside a block: lines that never help (backtrace hints, runner internals).
const NOISE = /^note: run with `RUST_BACKTRACE|^\s+at .*(node:internal|node:async_hooks|node_modules)|^\s+(generatedMessage|code|operator|diff): /;
// Single lines worth keeping outside blocks, with a little context.
const HIT =
  /FAIL|✗|×|✖|\bError\b|error TS\d+|AssertionError|Expected|Received|ERR!|Cannot find|is not assignable|panicked at|^E\s|^error(\[E\d+\])?:|^\[full output: rtk recall/;
const BLOCK_MAX = 30;
const SHOW_MAX = 80;

// Condense a test run's output. Returns the lines to print; never more text than the run printed.
export function condenseTest(output, ok) {
  const lines = stripAnsi(output).split(/\r?\n/).map((l) => l.replace(/\s+$/, ''));
  const all = lines.filter((l) => l.trim());
  const summary = lines.filter((l) => SUMMARY.test(l)).map((l) => l.trim());
  if (ok) return summary.slice(-6);

  const keep = new Set();
  for (let i = 0; i < lines.length; i++) {
    if (!BLOCK_START.test(lines[i])) continue;
    let n = 0;
    for (let j = i; j < lines.length && n < BLOCK_MAX; j++) {
      if (j > i && (BLOCK_START.test(lines[j]) || BLOCK_STOP.test(lines[j]) || SUMMARY.test(lines[j]))) break;
      if (!NOISE.test(lines[j])) {
        keep.add(j);
        n++;
      }
    }
  }
  const inBlocks = new Set([...keep].map((i) => lines[i].trim()));
  lines.forEach((l, i) => {
    if (!HIT.test(l) || keep.has(i) || inBlocks.has(l.trim())) return;
    for (let j = Math.max(0, i - 1); j <= Math.min(lines.length - 1, i + 2); j++) {
      if (lines[j].trim() && !NOISE.test(lines[j])) keep.add(j);
    }
  });

  // Blank lines survive only as single separators inside what is kept.
  let failures = [];
  [...keep].sort((a, b) => a - b).forEach((i, k, arr) => {
    if (k && i !== arr[k - 1] + 1 && failures.at(-1) !== '') failures.push('');
    if (lines[i].trim() || failures.at(-1) !== '') failures.push(lines[i]);
  });
  while (failures.at(-1) === '') failures.pop();
  if (failures.length > SHOW_MAX) {
    failures = [...failures.slice(0, SHOW_MAX - 10), `… ${failures.length - SHOW_MAX} lines omitted …`, ...failures.slice(-10)];
  }
  // With failure blocks found, only summary lines still missing; otherwise the last lines, where most runners end.
  const shownText = new Set(failures.map((l) => l.trim()));
  const found = [...keep].some((i) => BLOCK_START.test(lines[i]));
  const tail = (found ? summary : all.slice(-8)).filter((l) => !shownText.has(l.trim()) && !NOISE.test(l));
  const shown = tail.length ? [...failures, '--- last lines ---', ...tail] : failures;
  // Never worse: when condensing saves nothing, show the run as it was.
  return shown.join('\n').length >= all.join('\n').length ? all : shown;
}
