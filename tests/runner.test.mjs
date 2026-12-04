import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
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
