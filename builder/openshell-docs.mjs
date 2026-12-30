#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import YAML from 'yaml';
import pkg from '../package.json' with { type: 'json' };

const usage =
  'Usage: openshell-docs build --source <id> --checkout <path> --out <new directory> [--sources <file>] [--base /docs/] [--pr-url <url>]';
const template = fileURLToPath(new URL('../template/', import.meta.url));
const require = createRequire(import.meta.url);

function run(script, args, cwd, env) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd, env, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${script} failed (${result.signal ?? result.status})`);
}

function dependencyDir(name, resolver) {
  const dir = resolver.resolve
    .paths(name)
    .map((p) => path.join(p, name))
    .find((p) => fs.existsSync(path.join(p, 'package.json')));
  if (!dir) throw new Error(`missing dependency ${name}`);
  return fs.realpathSync(dir);
}

function linkPackage(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.symlinkSync(from, to, 'junction');
}

function linkDependencies(workspace) {
  const modules = path.join(workspace, 'node_modules');
  for (const name of Object.keys(pkg.dependencies)) {
    const from = dependencyDir(name, require);
    const dest = path.join(modules, name);
    if (name !== '@astrojs/starlight') {
      linkPackage(from, dest);
      continue;
    }
    // Astro needs Starlight's absolute component paths and virtual CSS modules to share a build tree.
    const manifest = path.join(from, 'package.json');
    const starlightRequire = createRequire(manifest);
    const { dependencies } = JSON.parse(fs.readFileSync(manifest, 'utf8'));
    fs.cpSync(from, dest, {
      recursive: true,
      mode: fs.constants.COPYFILE_FICLONE,
      filter: (file) => path.basename(file) !== 'node_modules',
    });
    for (const dep of Object.keys(dependencies)) {
      linkPackage(dependencyDir(dep, starlightRequire), path.join(dest, 'node_modules', dep));
    }
  }
}

function previewManifest(file, source, checkout) {
  const manifest = YAML.parse(fs.readFileSync(file, 'utf8'));
  if (!manifest?.site?.title || !Array.isArray(manifest.topics) || !manifest.sources) {
    throw new Error('sources manifest needs site.title, topics, and sources');
  }
  if (!Object.hasOwn(manifest.sources, source)) throw new Error(`unknown source: ${source}`);
  for (const [id, entry] of Object.entries(manifest.sources)) {
    if (!/^[\w-]+$/.test(id)) throw new Error(`invalid source ID: ${id}`);
    if (typeof entry?.dev?.ref !== 'string' || !entry.dev.ref) throw new Error(`${id}: preview sources need a dev.ref`);
    delete entry.releases;
    delete entry.versions;
    delete entry.archive;
  }
  const entry = manifest.sources[source];
  const subdir = entry.dev.path ?? entry.path;
  if (typeof subdir !== 'string' || !subdir || path.isAbsolute(subdir))
    throw new Error(`${source}: expected a relative docs path`);
  const docs = fs.realpathSync(path.join(checkout, subdir));
  const rel = path.relative(checkout, docs);
  if (rel === '..' || rel.startsWith(`..${path.sep}`) || !fs.statSync(docs).isDirectory()) {
    throw new Error(`${source}: docs path must be a directory in the checkout`);
  }
  return manifest;
}

function previewPrNumber(url, repo) {
  if (url !== undefined) {
    const match = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/([1-9]\d*)\/?$/.exec(url);
    if (!match || typeof repo !== 'string' || match[1].toLowerCase() !== repo.toLowerCase()) {
      throw new Error('--pr-url must point to a GitHub pull request in the selected source repository');
    }
    return match[2];
  }
  const { CONTEXT, REVIEW_ID } = process.env;
  return CONTEXT === 'deploy-preview' && /^[1-9]\d*$/.test(REVIEW_ID ?? '') ? REVIEW_ID : '';
}

function build(values) {
  const { source } = values;
  const checkout = fs.realpathSync(values.checkout);
  const out = path.resolve(values.out);
  const base = values.base;
  if (!/^\/(?:[\w-]+\/)*$/.test(base))
    throw new Error('base must start and end with / and contain only URL path segments');
  if (fs.existsSync(out)) throw new Error(`output already exists: ${out}`);
  const manifest = previewManifest(values.sources ?? path.join(template, 'sources.yml'), source, checkout);
  const entry = manifest.sources[source];
  const prNumber = previewPrNumber(values['pr-url'], entry.dev.repo ?? entry.repo);
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'openshell-docs-'));
  try {
    fs.cpSync(template, workspace, { recursive: true });
    fs.writeFileSync(path.join(workspace, 'package.json'), JSON.stringify({ type: 'module' }));
    fs.writeFileSync(path.join(workspace, 'preview.yml'), YAML.stringify(manifest));
    linkDependencies(workspace);
    const env = {
      ...process.env,
      BASE_PATH: base,
      DOCS_PREVIEW: '1',
      DOCS_PREVIEW_SOURCE: source,
      DOCS_PREVIEW_PR_NUMBER: prNumber,
    };
    delete env.WEBSITE;
    run(
      'assembler/assemble.mjs',
      ['--base', base, '--sources', 'preview.yml', '--local', `${source}=${checkout}`],
      workspace,
      env,
    );
    run('docs/scripts/sync.mjs', [], workspace, env);
    const astro = JSON.parse(fs.readFileSync(path.join(workspace, 'node_modules/astro/package.json'), 'utf8'));
    run(
      path.join('node_modules/astro', typeof astro.bin === 'string' ? astro.bin : astro.bin.astro),
      ['build', '--root', 'docs'],
      workspace,
      env,
    );
    run('scripts/index-docs.mjs', [], workspace, env);
    run('scripts/redirects.mjs', ['docs/dist'], workspace, env);

    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.mkdirSync(out);
    fs.cpSync(path.join(workspace, 'docs/dist'), path.join(out, base), { recursive: true });
    fs.writeFileSync(path.join(out, '_headers'), '/*\n  X-Robots-Tag: noindex, nofollow\n');
    if (base !== '/') {
      fs.writeFileSync(
        path.join(out, 'index.html'),
        `<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><meta http-equiv="refresh" content="0; url=${base}"><a href="${base}">Open docs preview</a>\n`,
      );
    }
    console.log(`Preview ready: ${out} (publish this directory, docs at ${base})`);
  } finally {
    fs.rmSync(workspace, { recursive: true, force: true });
  }
}

try {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      source: { type: 'string' },
      checkout: { type: 'string' },
      out: { type: 'string' },
      sources: { type: 'string' },
      'pr-url': { type: 'string' },
      base: { type: 'string', default: '/docs/' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) console.log(usage);
  else if (positionals.length === 1 && positionals[0] === 'build' && values.source && values.checkout && values.out)
    build(values);
  else throw new Error(usage);
} catch (error) {
  console.error(`openshell-docs: ${error.message}`);
  process.exitCode = 1;
}
