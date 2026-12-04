import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const json = (rel) => JSON.parse(fs.readFileSync(path.join(repo, rel), 'utf8'));

test('plugin.json, marketplace.json and package.json carry the same version, and the changelog has it', () => {
  const plugin = json('plugins/lean/.claude-plugin/plugin.json').version;
  const market = json('.claude-plugin/marketplace.json').plugins.find((p) => p.name === 'lean').version;
  const pkg = json('package.json').version;
  assert.equal(market, plugin, 'marketplace.json');
  assert.equal(pkg, plugin, 'package.json');
  assert.match(fs.readFileSync(path.join(repo, 'CHANGELOG.md'), 'utf8'), new RegExp(`^## ${plugin.replace(/\./g, '\\.')}\\b`, 'm'));
});
