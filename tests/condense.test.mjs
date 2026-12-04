import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { condenseTest } from '../plugins/lean/scripts/lib.mjs';

// Real failing runs (local paths replaced), each with lines that must survive and lines that must not.
const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'test-output');
const read = (name) => fs.readFileSync(path.join(fixtures, `${name}.txt`), 'utf8');

const cases = {
  cargo: {
    keep: ["panicked at src\\lib.rs:5:25", 'assertion `left == right` failed: two plus two', '  left: 5', ' right: 4', ' right: 0', 'test result: FAILED. 1 passed; 2 failed'],
    drop: ['RUST_BACKTRACE', 'Compiling demo'],
  },
  cargoerr: {
    keep: ['error[E0277]: cannot add `&str` to `i32`', '--> src\\lib.rs:1:43', 'no implementation for `i32 + &str`'],
    drop: ['Compiling demo'],
  },
  pytest: {
    keep: ['E       assert 5 == 4', 'E         {\'b\': 2} != {\'b\': 3}', 'test_calc.py:8: AssertionError', '2 failed, 1 passed'],
    drop: ['platform win32', 'collected 3 items'],
  },
  go: { keep: ['--- FAIL: TestAdd', 'calc_test.go:6: Add(2, 2) = 5, want 4', 'FAIL\tdemo'], drop: [] },
  nodetest: {
    keep: ['5 !== 4', '+   a: 1', '-   a: 2', 'actual: 5,', 'ℹ fail 2'],
    drop: ['node:internal', 'node:async_hooks', 'generatedMessage', '✔ ok'],
  },
  vitest: {
    keep: ['AssertionError: expected 5 to be 4', '-   "b": 3,', '+   "b": 2,', 'calc.test.js:4:48', 'Tests  2 failed | 1 passed (3)'],
    drop: [' RUN  v'],
  },
  jest: { keep: ['● adds', 'Expected: 4', 'Received: 5', '+   "b": 2,', 'Tests:       2 failed, 1 passed, 3 total'], drop: [] },
};

for (const [name, { keep, drop }] of Object.entries(cases)) {
  test(`failing ${name} output keeps the failure details and summary`, () => {
    const raw = read(name);
    const out = condenseTest(raw, false).join('\n');
    for (const k of keep) assert.ok(out.includes(k), `${name}: missing ${JSON.stringify(k)}\n---\n${out}`);
    for (const d of drop) assert.ok(!out.includes(d), `${name}: should drop ${JSON.stringify(d)}\n---\n${out}`);
    assert.ok(out.length <= raw.length, `${name}: never longer than the run`);
  });
}

test('a passing run prints only its summary lines', () => {
  const out = condenseTest('running 40 tests\n' + 'test x ... ok\n'.repeat(40) + '\ntest result: ok. 40 passed; 0 failed\n', true);
  assert.deepEqual(out, ['test result: ok. 40 passed; 0 failed']);
});

test('many passing tests around one failure condense to the failure', () => {
  const pass = Array.from({ length: 300 }, (_, i) => `test t${i} ... ok`).join('\n');
  const raw = read('cargo').replace('test tests::ok1 ... ok', pass);
  const out = condenseTest(raw, false);
  assert.ok(out.length < 30, `got ${out.length} lines`);
  assert.ok(out.join('\n').includes('left: 5'));
});

test('output nothing matches falls back to the last lines, and never grows', () => {
  const raw = Array.from({ length: 20 }, (_, i) => `step ${i}`).join('\n');
  const out = condenseTest(raw, false);
  assert.ok(out.join('\n').length <= raw.length);
  assert.ok(out.includes('step 19'));
});

test('a short failing run is shown whole', () => {
  assert.deepEqual(condenseTest('boom: something broke\n', false), ['boom: something broke']);
});
