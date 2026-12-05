import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs, shellJoin } from '../plugins/lean/scripts/lib.mjs';
import { project } from './helpers.mjs';

test('parseArgs keeps everything after -- as-is', () => {
  const { pos, opt } = parseArgs(['--fast', '--', 'cargo', 'test', '--release', 'a b'], ['fast']);
  assert.deepEqual(pos, []);
  assert.equal(opt.fast, true);
  assert.deepEqual(opt['--'], ['cargo', 'test', '--release', 'a b']);
});

test('shellJoin quotes only words that need it, per shell', () => {
  assert.equal(shellJoin(['cargo', 'test', 'parse::ok'], false), 'cargo test parse::ok');
  assert.equal(shellJoin(['pytest', '-k', 'a and b'], false), 'pytest -k "a and b"');
  assert.equal(shellJoin(['echo', 'say "hi" $HOME'], false), 'echo "say \\"hi\\" \\$HOME"');
  assert.equal(shellJoin(['echo', 'say "hi" $HOME'], true), 'echo "say \\"hi\\" $HOME"');
  assert.equal(shellJoin(['x', ''], false), 'x ""');
});

test('lean test -- <command> runs the words as one command, spaces intact', (t) => {
  const p = project(t);
  p.write('args.mjs', "console.log(JSON.stringify(process.argv.slice(2)));\nprocess.exit(process.argv[2] === 'a b' ? 1 : 0);\n");
  p.commit('add args');
  p.config({ rtk: false });
  const r = p.lean('test', '--', 'node', 'args.mjs', 'a b', 'c');
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /\["a b","c"\]/);
  assert.match(r.out, /FAIL .* node args\.mjs "a b" c/);
});

test('check-syntax hook blocks a broken .mjs and stays quiet otherwise', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lean-syntax-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const hook = fileURLToPath(new URL('../plugins/lean/scripts/check-syntax.mjs', import.meta.url));
  const run = (file) =>
    spawnSync(process.execPath, [hook], { input: JSON.stringify({ tool_name: 'Edit', tool_input: { file_path: file } }), encoding: 'utf8' });

  const good = path.join(dir, 'good.mjs');
  fs.writeFileSync(good, "export const s = 'a\\nb';\n");
  assert.equal(run(good).status, 0);

  const bad = path.join(dir, 'bad.mjs');
  fs.writeFileSync(bad, "export const s = 'a\nb';\n"); // a real newline inside a string: the mangled-escape bug
  const r = run(bad);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /syntax error after editing .*bad\.mjs/);

  const jsx = path.join(dir, 'App.js');
  fs.writeFileSync(jsx, 'export default () => <div>hi</div>;\n');
  assert.equal(run(jsx).status, 0, 'JSX in .js is not flagged');

  const md = path.join(dir, 'notes.md');
  fs.writeFileSync(md, "'unclosed");
  assert.equal(run(md).status, 0, 'non-JS files are ignored');
});
