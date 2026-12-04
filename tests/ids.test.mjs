import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { project } from './helpers.mjs';

test('new-id continues after open and done cards', (t) => {
  const p = project(t);
  p.card('T-001');
  p.card('T-004', { done: true });
  assert.equal(p.lean('new-id', 'task', '--count', '2').out.trim(), 'T-005\nT-006');
  assert.equal(p.lean('new-id', 'spec').out.trim(), 'S-001');
});

test('custom id prefixes from config are used for new ids, cards and specs', (t) => {
  const p = project(t);
  assert.deepEqual(JSON.parse(p.read('.lean/config.json')).ids, { task: 'T', spec: 'S' });
  p.config({ ids: { task: 'task', spec: 'Feat' } });
  p.card('T-004', { done: true });
  // Numbering carries on from the old prefix, and old cards stay visible.
  assert.equal(p.lean('new-id', 'task', '--count', '2').out.trim(), 'TASK-005\nTASK-006');
  assert.equal(p.lean('new-id', 'spec').out.trim(), 'FEAT-001');
  p.write('.lean/specs/FEAT-001-demo.md', '---\nid: FEAT-001\ntitle: Demo\nstatus: agreed\n---\n## Problem\nx\n');
  p.card('TASK-005', { spec: 'FEAT-001', depends: ['T-004'] });
  p.card('TASK-006', { spec: 'FEAT-001', depends: ['TASK-005'] });
  const next = p.lean('next').out;
  assert.match(next, /TASK-005/);
  assert.doesNotMatch(next, /TASK-006/);
  assert.equal(p.lean('start', 'task-005').code, 0);
  assert.match(p.lean('status').out, /FEAT-001 Demo/);
  assert.match(p.lean('tasks', '--all').out, /T-004/);
});

test('invalid id prefixes fall back to T and S', (t) => {
  const p = project(t);
  p.config({ ids: { task: '1-bad', spec: '' } });
  assert.equal(p.lean('new-id', 'task').out.trim(), 'T-001');
  assert.equal(p.lean('new-id', 'spec').out.trim(), 'S-001');
});

test('tracker ids show next to card ids and go last in the commit subject', (t) => {
  const p = project(t);
  p.config({ tracker: { field: 'linear', url: 'https://linear.app/acme/issue/{id}' } });
  const f = p.card('T-014', { title: 'Login form', files: ['src/login.js', 'src/login.test.js'] });
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('status: todo', 'linear: MED-23\nstatus: todo'));
  p.card('T-015', { title: 'Logout' });
  assert.match(p.lean('tasks').out, /T-014 · MED-23 READY Login form/);
  assert.match(p.lean('next').out, /^T-014 · MED-23 Login form$/m);
  assert.match(p.lean('next').out, /^T-015 Logout$/m);
  assert.match(p.lean('notes', 'T-014').out, /commit as: "T-014: Login form \(MED-23\)"/);
  assert.match(p.lean('start', 'T-014').out, /commit as: "T-014: Login form \(MED-23\)"/);
  assert.match(p.lean('status').out, /now: T-014 · MED-23/);
  assert.match(p.lean('report').out, /\*\*T-014\*\* · \[MED-23\]\(https:\/\/linear\.app\/acme\/issue\/MED-23\) Login form/);
  p.write('src/login.js', 'export {};\n');
  p.write('src/login.test.js', '// test\n');
  assert.match(p.lean('done', 'T-014').out, /as "T-014: Login form \(MED-23\)"/);
  // The ref goes after the id, so lean still finds the commit by its "T-NNN:" subject.
  const sha = p.commit('T-014: Login form (MED-23)');
  assert.match(p.lean('status').out, new RegExp(`T-014 · MED-23 Login form @${sha}`));
});

test('without a tracker, cards show and commit exactly as before', (t) => {
  const p = project(t);
  const f = p.card('T-001', { title: 'Plain' });
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('status: todo', 'linear: MED-9\nstatus: todo'));
  assert.match(p.lean('next').out, /^T-001 Plain$/m);
  assert.match(p.lean('start', 'T-001').out, /commit as: "T-001: Plain"/);
});
