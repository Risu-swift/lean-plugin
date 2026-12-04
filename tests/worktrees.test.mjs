import test from 'node:test';
import assert from 'node:assert/strict';
import { project } from './helpers.mjs';

// merged (own commit, merged), unmerged (own commit), empty (no commits), dirty (merged but has changes)
function workers(p) {
  p.worktree('agent-merged', { commit: 'T-001: merged work' });
  p.merge('agent-merged');
  p.worktree('agent-unmerged', { commit: 'T-002: unmerged work' });
  const dirty = p.worktree('agent-dirty', { commit: 'T-003: dirty work' });
  p.merge('agent-dirty');
  p.write('scratch.txt', 'wip', dirty);
  p.worktree('agent-empty');
}

test('done removes merged worker worktrees and keeps unmerged, dirty and empty ones', (t) => {
  const p = project(t);
  p.card('T-001');
  workers(p);
  const r = p.lean('done', 'T-001');
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /removed merged worker worktrees: worktree-agent-merged/);
  assert.ok(!p.exists('.claude/worktrees/agent-merged'));
  assert.doesNotMatch(p.git('branch'), /worktree-agent-merged/);
  for (const name of ['agent-unmerged', 'agent-dirty', 'agent-empty']) assert.ok(p.exists(`.claude/worktrees/${name}`), name);
});

test('doctor reports worktrees, and --fix removes only merged and empty ones plus merged branches', (t) => {
  const p = project(t);
  workers(p);
  p.worktree('agent-locked', { commit: 'T-004: locked work' });
  p.merge('agent-locked');
  p.git('worktree', 'lock', '.claude/worktrees/agent-locked');
  p.git('branch', 'wip/old');

  let r = p.lean('doctor');
  assert.match(r.out, /merged\s+worktree-agent-merged · T-001: merged work/);
  assert.match(r.out, /unmerged\s+worktree-agent-unmerged · T-002: unmerged work/);
  assert.match(r.out, /dirty\s+worktree-agent-dirty/);
  assert.match(r.out, /empty\s+worktree-agent-empty/);
  assert.match(r.out, /locked\s+worktree-agent-locked/);
  assert.match(r.out, /Merged branches: wip\/old/);
  assert.match(r.out, /removes 2 worktree\(s\) and deletes 1 merged branch/);
  assert.ok(p.exists('.claude/worktrees/agent-merged'), 'report only without --fix');

  r = p.lean('doctor', '--fix');
  assert.ok(!p.exists('.claude/worktrees/agent-merged'), r.out);
  assert.ok(!p.exists('.claude/worktrees/agent-empty'), r.out);
  for (const name of ['agent-unmerged', 'agent-dirty', 'agent-locked']) assert.ok(p.exists(`.claude/worktrees/${name}`), name);
  assert.doesNotMatch(p.git('branch'), /wip\/old|worktree-agent-merged|worktree-agent-empty/);
  assert.match(p.lean('doctor').out, /Nothing to clean/);
});

test('done counts uncommitted test files, so one commit holds the code and the record', (t) => {
  const p = project(t);
  p.card('T-001', { title: 'Add a', files: ['src/a.js', 'src/a.test.js'] });
  p.write('src/a.js', '1');
  p.write('src/a.test.js', 'test');
  const r = p.lean('done', 'T-001', '--notes', 'z1');
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /next: commit the work and \.lean\/ together as "T-001: Add a"/);
  const sha = p.commit('T-001: Add a');
  assert.equal(p.git('status', '--porcelain'), '', 'nothing left for a separate mark-done commit');
  assert.match(p.lean('status').out, new RegExp(`T-001 Add a @${sha}`));
});
