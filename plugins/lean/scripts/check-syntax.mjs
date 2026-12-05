#!/usr/bin/env node
// PostToolUse hook: after Edit/Write on a JavaScript file, run `node --check` so a mangled
// escape or quote shows up on the same turn instead of at the next test run.
// Exit 2 with the error on stderr: Claude Code shows it to the model. Anything else: exit 0, silent.
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';

let input = {};
try {
  input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
} catch {
  process.exit(0);
}
const file = input.tool_input?.file_path;
if (!file || !/\.(mjs|cjs|js)$/i.test(file) || !fs.existsSync(file)) process.exit(0);

const res = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8', windowsHide: true, timeout: 10000 });
if (res.status === 0 || res.error) process.exit(0);
const err = (res.stderr || '').trim();
// Plain .js may be JSX or Flow, which node cannot parse; those are not our concern.
if (/\.js$/i.test(file) && /Unexpected token '<'|Unexpected token ':'|Unexpected identifier 'type'/.test(err)) process.exit(0);
console.error(`lean: syntax error after editing ${file} (node --check):\n${err.split(/\r?\n/).slice(0, 12).join('\n')}`);
process.exit(2);
