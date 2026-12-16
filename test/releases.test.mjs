// SPDX-License-Identifier: Apache-2.0

// The `releases` rule: which tags it selects, and an end-to-end build and
// stale check against a local git repo with release, pre-release, annotated
// and lightweight tags.
import assert from 'node:assert/strict';
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { checkRule, selectReleases } from '../assembler/releases.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const assembler = path.join(here, '..', 'assembler', 'assemble.mjs');
const checkDeployed = path.join(here, '..', 'scripts', 'check-deployed.mjs');
const env = { ...process.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: '1', GITHUB_ACTIONS: '' };

describe('selectReleases', () => {
  const tags = [
    'v0.9.0',
    'v1.0.0',
    'v1.1.0-pre.1',
    'v1.1.0-rc.1',
    'v1.1.0',
    '1.1.0',
    'v1.2.0',
    'vm-runtime',
    'v1.10.0',
  ];

  test('selects stable tags at or after since, newest first', () => {
    assert.deepEqual(selectReleases(tags, { since: 'v1.0.0' }), [
      { name: '1.10.0', ref: 'v1.10.0' },
      { name: '1.2.0', ref: 'v1.2.0' },
      { name: '1.1.0', ref: 'v1.1.0' },
      { name: '1.0.0', ref: 'v1.0.0' },
    ]);
  });

  test('skip drops tags and keep limits to the newest', () => {
    assert.deepEqual(
      selectReleases(tags, { since: 'v1.0.0', skip: ['v1.10.0'], keep: 2 }).map((r) => r.ref),
      ['v1.2.0', 'v1.1.0'],
    );
  });

  test('accepts tags without the v prefix', () => {
    assert.deepEqual(selectReleases(['2.0.0', '1.0.0'], { since: '1.0.0' }), [
      { name: '2.0.0', ref: '2.0.0' },
      { name: '1.0.0', ref: '1.0.0' },
    ]);
  });

  test('rejects invalid rules', () => {
    assert.throws(() => checkRule({}), /since/);
    assert.throws(() => checkRule({ since: 'v1.0' }), /since/);
    assert.throws(() => checkRule({ since: 'v1.0.0', keep: 0 }), /keep/);
    assert.throws(() => checkRule({ since: 'v1.0.0', skip: 'v1.0.0' }), /skip/);
    assert.throws(() => checkRule({ since: 'v1.0.0', from: 'x' }), /unknown/);
  });
});

describe('releases from a git repo', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'docs-releases-'));
  const repo = path.join(tmp, 'repos', 'alpha');
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com', ...args], {
      cwd: repo,
      stdio: 'pipe',
      env,
    });
  const commit = (msg, tag, annotated) => {
    fs.appendFileSync(path.join(repo, 'docs', 'index.mdx'), `\n${msg}\n`);
    git('commit', '-q', '-am', msg);
    if (tag) git('tag', ...(annotated ? ['-a', '-m', tag] : []), tag);
  };
  const sources = path.join(tmp, 'sources.yml');
  fs.writeFileSync(
    sources,
    `site:\n  title: Test\ntopics:\n  - id: core\n    label: Core\n    sources: [alpha]\nsources:\n  alpha:\n    mount: ""\n    repo: ${repo}\n    path: docs\n    dev: { ref: main }\n    releases: { since: v1.0.0, skip: [v1.1.0] }\n    versions:\n      - { name: "0.5", ref: v0.5.0 }\n`,
  );
  const assemble = () => {
    const out = path.join(tmp, 'out');
    const r = spawnSync(
      process.execPath,
      [assembler, '--sources', sources, '--out', out, '--cache', path.join(tmp, 'cache')],
      { encoding: 'utf8', env },
    );
    return { status: r.status, log: r.stdout + r.stderr, json: (f) => JSON.parse(fs.readFileSync(path.join(out, f))) };
  };

  let server;
  let lockBody = null;
  const check = async () => {
    const outFile = path.join(tmp, 'github-output');
    fs.writeFileSync(outFile, '');
    const { port } = server.address();
    const { stdout } = await promisify(execFile)(
      process.execPath,
      [checkDeployed, `http://127.0.0.1:${port}/docs/sources.lock.json`, '--sources', sources],
      { env: { ...env, GITHUB_OUTPUT: outFile } },
    );
    return { stdout, stale: fs.readFileSync(outFile, 'utf8').split('\n')[0] };
  };

  before(async () => {
    fs.cpSync(path.join(here, 'fixtures', 'alpha'), repo, { recursive: true });
    git('init', '-q', '-b', 'main');
    git('add', '.');
    git('commit', '-q', '-m', 'first');
    git('tag', 'v0.5.0');
    commit('one', 'v0.9.0');
    commit('two', 'v1.0.0', true);
    commit('three', 'v1.1.0-pre.1');
    commit('four', 'v1.1.0');
    commit('five', 'v1.2.0', true);
    server = http.createServer((_req, res) => {
      if (lockBody === null) res.writeHead(404).end();
      else res.writeHead(200, { 'content-type': 'application/json' }).end(lockBody);
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  });
  after(() => {
    server?.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  test('a build publishes the selected tags with the listed versions, newest first', () => {
    const build = assemble();
    assert.equal(build.status, 0, build.log);
    const nav = build.json('nav.json');
    assert.equal(nav.docsets.alpha.latest, '1.2.0');
    assert.deepEqual(
      nav.docsets.alpha.versions.map((v) => v.name),
      ['dev', '1.2.0', '1.0.0', '0.5'],
    );
    lockBody = JSON.stringify(build.json('public/sources.lock.json'));
  });

  test('the stale check matches the build, then sees a new release', async () => {
    assert.deepEqual(await check(), { stdout: 'Up to date.\n', stale: 'stale=false' });
    commit('six', 'v1.3.0');
    const { stdout, stale } = await check();
    assert.equal(stale, 'stale=true');
    assert.match(stdout, /^alpha@dev: \w{12} -> \w{12}$/m);
    assert.match(stdout, /^alpha@1\.3\.0: add \w{12}$/m);
    const output = fs.readFileSync(path.join(tmp, 'github-output'), 'utf8');
    assert.match(output, /^changes<<(EOF_[\w-]+)\n[\s\S]*alpha@1\.3\.0: add \w{12}\n\1\n$/m);
  });

  test('a missing deployed lock is stale', async () => {
    lockBody = null;
    const { stdout, stale } = await check();
    assert.equal(stale, 'stale=true');
    assert.match(stdout, /not found/);
  });
});
