// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const fixtures = fileURLToPath(new URL('./fixtures/', import.meta.url));
const tarball = path.resolve(process.argv[2]);
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, encoding: 'utf8' });
const git = (cwd, ...args) =>
  run('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], cwd);

async function serve(t, dir) {
  const server = http.createServer((req, res) => {
    const name = new URL(req.url, 'http://localhost').pathname;
    try {
      res.end(fs.readFileSync(path.join(dir, name.endsWith('/') ? `${name}index.html` : name)));
    } catch {
      res.writeHead(404).end();
    }
  });
  t.after(() => new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve()))));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${server.address().port}`;
}

test('an installed tarball builds local docs, serves preview routes, and rejects broken links', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'docs-builder-smoke-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const files = run('tar', ['-tzf', tarball], tmp).trim().split('\n');
  assert(files.includes('package/npm-shrinkwrap.json'));
  assert(files.every((file) => !/(?:^|\/)(?:node_modules|\.cache|dist|build|\.git)(?:\/|$)/.test(file)));
  // Keep the install in the checkout, outside the builder's OS scratch directory.
  const buildDir = fileURLToPath(new URL('../build/', import.meta.url));
  fs.mkdirSync(buildDir, { recursive: true });
  const consumer = fs.mkdtempSync(path.join(buildDir, 'docs-builder-consumer-'));
  t.after(() => fs.rmSync(consumer, { recursive: true, force: true }));
  fs.writeFileSync(path.join(consumer, 'package.json'), '{"private":true}');
  run('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', tarball], consumer);
  const bin = path.join(consumer, 'node_modules/.bin/openshell-docs');
  const alpha = path.join(tmp, 'alpha = checkout');
  const beta = path.join(tmp, 'beta checkout');
  for (const [fixture, dir] of [
    ['alpha', alpha],
    ['beta', beta],
  ]) {
    fs.cpSync(path.join(fixtures, fixture), dir, { recursive: true });
    git(dir, 'init', '-q', '-b', 'main');
    git(dir, 'add', '.');
    git(dir, 'commit', '-qm', 'fixture');
  }
  const manifest = path.join(tmp, 'sources.yml');
  const source = (repo, mount) => ({
    repo,
    mount,
    path: 'docs',
    dev: { ref: 'main' },
    versions: [{ ref: 'does-not-exist' }],
  });
  fs.writeFileSync(
    manifest,
    JSON.stringify({
      site: { title: 'Test' },
      topics: [
        { id: 'alpha', label: 'Alpha', sources: ['alpha'] },
        { id: 'beta', label: 'Beta', sources: ['beta'] },
      ],
      sources: { alpha: source('ai-openshell/alpha', ''), beta: source(beta, 'beta') },
    }),
  );
  const page = path.join(alpha, 'docs/index.mdx');
  fs.appendFileSync(
    page,
    '\n[Markdown jump](#markdown-target) and <a href="#mdx-target">MDX jump</a> and [custom jump](#custom-target).\n\n## Uncommitted preview marker\n\n<CommandTerminal command="echo preview" />\n\n## Markdown target\n\n## MDX target\n\n<span id="custom-target">Custom target</span>\n',
  );
  const args = ['build', '--source', 'alpha', '--checkout', alpha, '--sources', manifest];
  const preview = path.join(tmp, 'preview');
  run(bin, [...args, '--out', preview, '--pr-url', 'https://github.com/ai-openshell/alpha/pull/42'], consumer);
  const origin = await serve(t, preview);
  const get = async (route) => {
    const response = await fetch(origin + route);
    assert.equal(response.status, 200, route);
    return response.text();
  };
  const html = await get('/docs/');
  assert.match(html, /id="uncommitted-preview-marker"/);
  const alternate = html.match(/<link rel="alternate" type="text\/markdown" href="([^"]+)"/);
  assert(alternate, 'Markdown alternate link');
  const alternateUrl = new URL(alternate[1], `${origin}/docs/`);
  assert.equal(alternateUrl.origin, origin);
  assert.match(await get(alternateUrl.pathname), /## Uncommitted preview marker/);
  for (const id of ['markdown-target', 'mdx-target', 'custom-target']) {
    assert(html.includes(`href="#${id}"`));
    assert(html.includes(`id="${id}"`));
  }
  assert.match(html, /name="robots" content="noindex/);
  const contentWidthBanner =
    /<aside class="os-preview-banner-panel"[^>]*>\s*<div class="content-panel"[^>]*>\s*<div class="sl-container"[^>]*>\s*<div class="sl-banner"/;
  assert.match(html, contentWidthBanner);
  const previewTitle =
    /<p><strong>Docs preview for <a href="\/docs\/">ai-openshell\/alpha<\/a> · <a href="https:\/\/github\.com\/ai-openshell\/alpha\/pull\/42">PR #42<\/a><\/strong><\/p>/;
  assert.match(html, previewTitle);
  assert.doesNotMatch(html, /These docs are included from/);
  assert.doesNotMatch(html, /https:\/\/ai-openshell\.github\.io/);
  assert.match(html, /href="\/docs\/beta\/intro\/"/);
  const companion = await get('/docs/beta/intro/');
  assert.match(companion, /Beta intro/);
  assert.match(companion, contentWidthBanner);
  assert.match(companion, previewTitle);
  const betaCommit = git(beta, 'rev-parse', 'HEAD').trim().slice(0, 12);
  assert.match(companion, new RegExp(`<p>These docs are included from beta@${betaCommit} for context\\.</p>`));
  assert.match(await get('/docs/guide/'), /id="setup"/);
  assert.match(await get('/docs/favicon.svg'), /<svg/);
  assert.match(await get('/'), /url=\/docs\//);
  assert.match(await get('/_headers'), /X-Robots-Tag: noindex/);
  assert.deepEqual(Object.keys(JSON.parse(await get('/docs/sources.lock.json'))).sort(), ['alpha@dev', 'beta@dev']);

  const rootPreview = path.join(tmp, 'root-preview');
  execFileSync(bin, [...args, '--base', '/', '--out', rootPreview], {
    cwd: consumer,
    env: { ...process.env, CONTEXT: 'deploy-preview', REVIEW_ID: '17' },
  });
  const rootHtml = fs.readFileSync(path.join(rootPreview, 'index.html'), 'utf8');
  assert.match(rootHtml, /href="\/beta\/intro\/"/);
  assert.match(rootHtml, /href="https:\/\/github\.com\/ai-openshell\/alpha\/pull\/17">PR #17<\/a>/);

  const wrongPr = spawnSync(
    bin,
    [...args, '--out', path.join(tmp, 'wrong-pr'), '--pr-url', 'https://github.com/ai-openshell/beta/pull/42'],
    {
      cwd: consumer,
      encoding: 'utf8',
    },
  );
  assert.notEqual(wrongPr.status, 0);
  assert.match(wrongPr.stderr, /--pr-url must point to a GitHub pull request/);
  assert(fs.existsSync(path.join(rootPreview, 'favicon.svg')));
  assert.equal(fs.existsSync(path.join(rootPreview, 'docs')), false);

  const rerun = spawnSync(bin, [...args, '--out', preview], { cwd: consumer, encoding: 'utf8' });
  assert.notEqual(rerun.status, 0);
  assert.match(rerun.stderr, /output already exists/);
  fs.writeFileSync(
    page,
    fs
      .readFileSync(page, 'utf8')
      .replace('## Markdown target', '## Renamed Markdown heading')
      .replace('## MDX target', '## Renamed MDX heading'),
  );
  const renamedOut = path.join(tmp, 'renamed-headings');
  const renamed = spawnSync(bin, [...args, '--out', renamedOut], { cwd: consumer, encoding: 'utf8' });
  assert.notEqual(renamed.status, 0);
  assert.match(renamed.stderr, /missing heading "#markdown-target"/);
  assert.match(renamed.stderr, /missing heading "#mdx-target"/);
  assert.equal(fs.existsSync(renamedOut), false);

  fs.appendFileSync(page, '\n[Missing page](/missing) and [Missing heading](/guide#missing).\n');
  const brokenOut = path.join(tmp, 'broken');
  const broken = spawnSync(bin, [...args, '--out', brokenOut], { cwd: consumer, encoding: 'utf8' });
  assert.notEqual(broken.status, 0);
  assert.match(broken.stderr, /broken link "\/missing"/);
  assert.match(broken.stderr, /missing heading "\/guide#missing"/);
  assert.equal(fs.existsSync(brokenOut), false);
});
