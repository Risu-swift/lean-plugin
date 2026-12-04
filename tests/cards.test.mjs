import test from 'node:test';
import assert from 'node:assert/strict';
import { project } from './helpers.mjs';

test('next lists only cards whose dependencies are done', (t) => {
  const p = project(t);
  p.card('T-001', { done: true });
  p.card('T-002', { depends: ['T-001'] });
  p.card('T-003', { depends: ['T-002'] });
  const out = p.lean('next').out;
  assert.match(out, /T-002/);
  assert.doesNotMatch(out, /T-003/);
});

test('done refuses a card whose commits changed no test file', (t) => {
  const p = project(t);
  p.card('T-001', { files: ['src/a.js'] });
  p.write('src/a.js', '1');
  p.commit('T-001: add a');
  const r = p.lean('done', 'T-001');
  assert.equal(r.code, 1);
  assert.match(r.out, /no test file in its commits or uncommitted changes/);
  assert.ok(p.exists('.lean/tasks/T-001-card.md'));
});

test('done moves the card to done/ and records it when a commit changed a test file', (t) => {
  const p = project(t);
  p.card('T-001', { files: ['src/a.js', 'src/a.test.js'] });
  p.write('src/a.test.js', 'test');
  const sha = p.commit('T-001: add a');
  const r = p.lean('done', 'T-001', '--commit', sha, '--notes', 'z1');
  assert.equal(r.code, 0, r.out);
  assert.ok(p.exists('.lean/tasks/done/T-001-card.md'));
  assert.ok(!p.exists('.lean/tasks/T-001-card.md'));
  const state = JSON.parse(p.read('.lean/state.json'));
  assert.deepEqual([state.recent[0].id, state.recent[0].commit, state.recent[0].notes], ['T-001', sha, ['z1']]);
});

test('done accepts --no-tests with a reason, and HUMAN cards need no tests', (t) => {
  const p = project(t);
  p.card('T-001');
  p.card('T-002', { title: 'HUMAN: check the live deploy' });
  assert.equal(p.lean('done', 'T-001', '--no-tests', 'docs only').code, 0);
  assert.match(p.read('.lean/tasks/done/T-001-card.md'), /no_tests: docs only/);
  assert.equal(p.lean('done', 'T-002').code, 0);
});

test('check-parallel flags shared files and same-batch dependencies', (t) => {
  const p = project(t);
  p.card('T-001', { files: ['src/a.js'] });
  p.card('T-002', { files: ['src/a.js'] });
  p.card('T-003', { files: ['src/c.js'], depends: ['T-001'] });
  p.card('T-004', { files: ['src/d.js'] });
  let r = p.lean('check-parallel', 'T-001', 'T-002');
  assert.equal(r.code, 2);
  assert.match(r.out, /both touch src\/a\.js/);
  assert.match(p.lean('check-parallel', 'T-001', 'T-003').out, /T-003 depends on T-001 \(same batch\)/);
  r = p.lean('check-parallel', 'T-001', 'T-004');
  assert.equal(r.code, 0);
  assert.match(r.out, /^OK/);
});

test('start prints the card and the test commands, so the agent needs no extra reads', (t) => {
  const p = project(t);
  p.config({ test: 'npm test', testFast: 'npm run unit' });
  p.card('T-001', { files: ['src/a.js'], body: 'Make the vote count exact.' });
  const out = p.lean('start', 'T-001').out;
  assert.match(out, /--- T-001 \(files: src\/a\.js · tdd: strict\) ---/);
  assert.match(out, /Make the vote count exact\./);
  assert.match(out, /tests: lean test \(npm test\) · lean test --fast \(npm run unit\)/);
});

test('done --and-commit commits the card files and .lean/ in one commit and leaves other changes', (t) => {
  const p = project(t);
  p.card('T-001', { title: 'Count votes', files: ['src/a.js', 'src/a.test.js'] });
  p.commit('add card');
  p.lean('start', 'T-001');
  p.write('src/a.js', 'code');
  p.write('src/a.test.js', 'test');
  p.write('notes.txt', 'unrelated');
  const r = p.lean('done', 'T-001', '--and-commit');
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /committed \w+ "T-001: Count votes" \(\d+ file\(s\)\)/);
  assert.match(r.out, /not committed \(outside the card's files\): notes\.txt/);
  assert.equal(p.git('log', '-1', '--format=%s'), 'T-001: Count votes');
  const files = p.git('show', '--name-only', '--format=', 'HEAD').split('\n');
  assert.ok(files.includes('src/a.js') && files.includes('src/a.test.js'));
  assert.ok(files.includes('.lean/tasks/done/T-001-card.md'));
  assert.ok(!files.includes('notes.txt'));
  assert.equal(p.git('status', '--porcelain'), '?? notes.txt');
});

test('done records the card\'s lean test runs on the card', (t) => {
  const p = project(t);
  p.write('check.mjs', 'process.exit(0);\n');
  p.commit('check');
  p.config({ test: 'node check.mjs', rtk: false });
  p.card('T-001', { files: ['src/a.test.js'] });
  p.lean('start', 'T-001');
  p.write('src/a.test.js', 'test');
  p.lean('test');
  p.lean('test');
  assert.equal(p.lean('done', 'T-001').code, 0);
  assert.match(p.read('.lean/tasks/done/T-001-card.md'), /^tests: 1 runs, 1 cached, \d+% less output$/m);
  assert.doesNotMatch(p.lean('gain').out, /open cards/);
});
