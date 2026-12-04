import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { project } from './helpers.mjs';

const server = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'plugins', 'lean', 'scripts', 'ui-server.mjs');

const get = (port, host, pathname = '/api/data', method = 'GET') =>
  new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: pathname, method, headers: { host } }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    req.end();
  });

test('the dashboard answers only requests addressed to localhost (no DNS rebinding) and only GET', async (t) => {
  const p = project(t);
  const port = 47000 + Math.floor(Math.random() * 900);
  const child = spawn(process.execPath, [server, p.dir, String(port)], { env: { ...process.env, LEAN_HOME: p.home } });
  t.after(() => child.kill());
  const actual = await new Promise((resolve, reject) => {
    child.stdout.on('data', (d) => {
      const m = String(d).match(/127\.0\.0\.1:(\d+)/);
      if (m) resolve(Number(m[1]));
    });
    child.on('exit', (code) => reject(new Error(`ui-server exited ${code}`)));
  });

  assert.equal(await get(actual, `127.0.0.1:${actual}`), 200);
  assert.equal(await get(actual, `localhost:${actual}`), 200);
  assert.equal(await get(actual, `evil.example:${actual}`), 403);
  assert.equal(await get(actual, `127.0.0.1.evil.example`), 403);
  assert.equal(await get(actual, `127.0.0.1:${actual}`, '/api/data', 'POST'), 405);
});
