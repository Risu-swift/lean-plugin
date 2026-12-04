import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { project } from './helpers.mjs';

test('test reuses a passing run until the code changes', (t) => {
  const p = project(t);
  p.write('check.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('fail.flag') ? 1 : 0);\n");
  p.write('src/a.js', '1');
  p.commit('add check');
  p.config({ test: 'node check.mjs', testFast: 'node check.mjs --fast' });
  const cached = (r) => /^PASS \(cached/.test(r.out);

  let r = p.lean('test');
  assert.equal(r.code, 0, r.out);
  assert.ok(!cached(r));
  assert.ok(cached(p.lean('test')), 'same code, cached');
  assert.ok(cached(p.lean('test', '--fast')), 'a passing full run covers --fast');

  p.lean('focus', 'bookkeeping only');
  assert.ok(cached(p.lean('test')), '.lean/ changes do not count');

  p.write('src/a.js', '2');
  assert.ok(!cached(p.lean('test')), 'tracked change reruns');
  assert.ok(cached(p.lean('test')));

  p.write('src/new.js', 'x');
  assert.ok(!cached(p.lean('test')), 'untracked file reruns');
  assert.ok(!cached(p.lean('test', '--force')), '--force reruns');

  p.write('fail.flag', '');
  r = p.lean('test');
  assert.equal(r.code, 1);
  assert.match(r.out, /^FAIL/);
  fs.rmSync(path.join(p.dir, 'fail.flag'));
  assert.ok(!cached(p.lean('test')), 'a failure clears the cached pass');
});

test('test saves the full output to a git-ignored log and counts savings per card', (t) => {
  const p = project(t);
  p.write('check.mjs', "for (let i = 0; i < 200; i++) console.log(`test t${i} ... ok`);\nconsole.error('--- FAIL: TestAdd\\n    add_test.go:6: got 5, want 4');\nprocess.exit(1);\n");
  p.commit('add check');
  p.config({ test: 'node check.mjs', rtk: false });
  p.card('T-001');
  p.lean('start', 'T-001');

  const r = p.lean('test');
  assert.equal(r.code, 1);
  assert.match(r.out, /got 5, want 4/);
  assert.doesNotMatch(r.out, /test t150 \.\.\. ok/, 'passing tests are dropped');
  assert.match(r.out, /full output: \.lean\/last-test\.log/);
  assert.match(p.read('.lean/last-test.log'), /test t150 \.\.\. ok/, 'the log keeps everything');
  assert.match(p.read('.lean/.gitignore'), /^last-test\.log$/m);
  assert.equal(p.git('status', '--porcelain', '--', '.lean/last-test.log'), '');

  const gain = p.lean('gain').out;
  assert.match(gain, /1 runs, 0 cached/);
  assert.match(gain, /T-001 1 runs/);
});

test('the status line shows the tokens lean test kept out of context', (t) => {
  const p = project(t);
  p.write('check.mjs', "for (let i = 0; i < 2000; i++) console.log(`test t${i} ... ok`);\nconsole.log('test result: FAILED. 1999 passed; 1 failed');\nconsole.error('--- FAIL: TestAdd');\nprocess.exit(1);\n");
  p.commit('add check');
  p.config({ test: 'node check.mjs', rtk: false });
  p.lean('test');
  const line = (columns) =>
    spawnSync(process.execPath, [path.join(p.scripts, 'statusline.mjs')], {
      input: JSON.stringify({ cwd: p.dir }),
      env: { ...process.env, LEAN_HOME: p.home, COLUMNS: String(columns) },
      encoding: 'utf8',
    }).stdout.replace(/\x1b\[[0-9;]*m/g, '');
  assert.match(line(200), /⚡\d+k saved/);
  assert.doesNotMatch(line(30), /⚡/, 'dropped first when the terminal is narrow');
});

test('gain before any test run says so and exits 0', (t) => {
  const p = project(t);
  const none = p.lean('gain');
  assert.equal(none.code, 0);
  assert.match(none.out, /no lean test runs recorded yet/);
});
