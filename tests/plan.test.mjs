import test from 'node:test';
import assert from 'node:assert/strict';
import { project } from './helpers.mjs';

test('batch picks ready cards with disjoint files, most-unblocking first, and hands HUMAN cards back', (t) => {
  const p = project(t);
  p.config({ parallel: { maxAgents: 2 } });
  p.card('T-001', { files: ['a.js'] });
  p.card('T-002', { files: ['a.js'] });
  p.card('T-003', { files: ['c.js'] });
  p.card('T-004', { files: ['d.js'], depends: ['T-003'] });
  p.card('T-005', { files: ['e.js'], depends: ['T-003'] });
  p.card('T-006', { title: 'HUMAN: deploy', depends: ['T-001', 'T-002', 'T-004', 'T-005'] });
  const done = (...ids) => ids.forEach((id) => assert.equal(p.lean('done', id, '--no-tests', 'fixture').code, 0));

  let out = p.lean('batch').out;
  assert.match(out, /^batch: T-003 T-001$/m, 'T-003 unblocks two cards; T-002 shares a.js with T-001');
  assert.match(out, /^waves left: 4$/m);
  done('T-001', 'T-003');
  assert.match(p.lean('batch').out, /^batch: T-002 T-004$/m, 'capped at maxAgents');
  done('T-002', 'T-004');
  assert.match(p.lean('batch').out, /^batch: T-005$/m);
  done('T-005');
  assert.match(p.lean('batch').out, /^human: T-006 HUMAN: deploy/m);
  done('T-006');
  assert.match(p.lean('batch').out, /^phase done/m);
});

test('check-plan reports waves and suggests merges for conflicts, re-touches, chains and over-budget plans', (t) => {
  const spec = (p, criteria) =>
    p.write('.lean/specs/S-001-demo.md', `---\nid: S-001\ntitle: Demo\nstatus: agreed\n---\n## Problem\nx\n## Acceptance\n${criteria.map((a) => `- ${a}: works`).join('\n')}\n## Risks\nnone\n`);
  const s = { spec: 'S-001' };

  const p = project(t);
  spec(p, ['A1', 'A2']);
  p.card('T-001', { ...s, files: ['src/types.ts'] });
  p.card('T-002', { ...s, files: ['src/a.ts', 'src/shared.ts'] });
  p.card('T-003', { ...s, files: ['src/b.ts', 'src/shared.ts'] });
  p.card('T-004', { ...s, files: ['src/c.ts'], depends: ['T-001'] });
  p.card('T-005', { ...s, files: ['src/a.ts', 'src/shared.ts'], depends: ['T-002'] });
  const out = p.lean('check-plan', 'S-001').out;
  assert.match(out, /S-001: 5 cards \(5 open\) · 2 acceptance criteria · 3 waves at up to 3 agents/);
  assert.match(out, /wave 1: T-001 T-002\n\s+wave 2: T-003 T-004\n\s+wave 3: T-005/);
  assert.match(out, /budget: 5 cards for 2 acceptance criteria/);
  assert.match(out, /conflict: T-002 \+ T-003 share shared\.ts/);
  assert.match(out, /re-touch: T-002 \+ T-005 both edit a\.ts, shared\.ts/);
  assert.match(out, /chain: T-001 → T-004/);

  const clean = project(t);
  spec(clean, ['A1', 'A2', 'A3', 'A4']);
  clean.card('T-001', { ...s, files: ['src/x.ts'] });
  clean.card('T-002', { ...s, files: ['src/y.ts'] });
  assert.match(clean.lean('check-plan', 'S-001').out, /1 waves[\s\S]*No suggestions/);
});

test('start prints the notes most related to a single card, skipping ones its Watch list cites', (t) => {
  const p = project(t);
  const cited = p
    .zk('new', '--type', 'gotcha', '--title', 'Close transaction must re-read the pitch state', '--body', 'Apply: read inside the transaction')
    .out.match(/created P (\S+)/)[1];
  p.zk('new', '--type', 'pattern', '--title', 'Vote close retries on transaction contention', '--tags', 'close-race', '--body', 'Apply: retry 5 times with jitter', '--force');
  p.zk('new', '--type', 'fact', '--title', 'Weekly client report is sent on Fridays');
  p.card('T-001', {
    title: 'Votes never get lost when voting closes',
    files: ['functions/src/closeTransaction.ts'],
    body: `## Watch\n- re-read state (zk ${cited})`,
  });

  const r = p.lean('start', 'T-001');
  assert.match(r.out, /notes for T-001/);
  assert.match(r.out, /Vote close retries on transaction contention/);
  assert.match(r.out, /Apply: retry 5 times with jitter/);
  assert.doesNotMatch(r.out, /must re-read the pitch state/, 'already cited in the card');
  assert.doesNotMatch(r.out, /Weekly client report/);
  assert.match(p.lean('notes', 'T-001').out, /Vote close retries/);

  p.card('T-002');
  p.card('T-003');
  assert.doesNotMatch(p.lean('start', 'T-002', 'T-003').out, /notes for/, 'parallel workers look up their own notes');
});

test('reset puts the card back to todo and records its unmerged worker branch', (t) => {
  const p = project(t);
  p.card('T-002', { status: 'doing' });
  p.worktree('agent-x', { commit: 'T-002: half done' });
  const r = p.lean('reset', 'T-002');
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /T-002 → worktree-agent-x/);
  const text = p.read('.lean/tasks/T-002-card.md');
  assert.match(text, /status: todo/);
  assert.match(text, /branch: worktree-agent-x/);
});

test('research lists open questions, blocks close until all are answered, and flags check-plan', (t) => {
  const p = project(t);
  const spec = (research) =>
    p.write(
      '.lean/specs/S-001-demo.md',
      `---\nid: S-001\ntitle: Demo board\nstatus: needs-research\ntags: [a, b]\n---\n## Problem\nx\n## Research\n${research}\n## Acceptance\n- A1: works\n`
    );
  spec('- R1: Does the NPU driver support INT8?\n  → Yes, since v1.6 (source: vendor docs)\n- R2: Can it boot from NVMe?');

  assert.match(p.lean('research').out, /S-001 Demo board · 1 open → \/lean:research S-001/);
  assert.match(p.lean('status').out, /Focus: S-001 Demo board needs research — next: \/lean:research S-001/);
  assert.match(p.lean('status').out, /Research: S-001 \(1 open\)/);

  const shown = p.lean('research', 'S-001').out;
  assert.match(shown, /1\/2 open/);
  assert.match(shown, /R1 done  Does the NPU driver support INT8\?\n\s+→ Yes, since v1\.6/);
  assert.match(shown, /R2 OPEN  Can it boot from NVMe\?/);

  const refused = p.lean('research', 'S-001', '--close');
  assert.equal(refused.code, 1);
  assert.match(refused.out, /R2 still open/);
  assert.match(p.read('.lean/specs/S-001-demo.md'), /status: needs-research/);

  p.card('T-001', { spec: 'S-001', files: ['src/a.ts'] });
  assert.match(p.lean('check-plan', 'S-001').out, /research: R2 still open → run \/lean:research S-001/);

  spec('- R1: Does the NPU driver support INT8?\n  → Yes, since v1.6\n- R2: Can it boot from NVMe?\n  Answer: Yes, with the SPI bootloader update');
  const closed = p.lean('research', 'S-001', '--close');
  assert.equal(closed.code, 0, closed.out);
  assert.match(closed.out, /S-001 agreed — next: \/lean:plan S-001/);
  const text = p.read('.lean/specs/S-001-demo.md');
  assert.match(text, /^---\nid: S-001\ntitle: Demo board\nstatus: agreed\ntags: \[a, b\]\n---/);
  assert.equal(p.lean('research').out.trim(), 'no specs need research');
  assert.doesNotMatch(p.lean('check-plan', 'S-001').out, /research:/);
});
