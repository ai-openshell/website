#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Tell whether a deployed site is behind its sources.
//
// Usage: node scripts/check-deployed.mjs <deployed sources.lock.json URL>
//          [--sources sources.yml]
//
// Resolves what a build would publish now (each source's dev branch, the
// release tags its `releases` rule selects and its listed versions) to commits,
// without fetching any docs, and compares them with the lock the deployed site
// was built from. Prints each difference, and writes `stale` (true or false)
// and `changes` (the differences, one per line) to $GITHUB_OUTPUT when it is
// set. A missing deployed lock
// counts as stale. Exits non-zero only on errors.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { resolveRef } from '../assembler/fetch.mjs';
import { versionsOf } from '../assembler/releases.mjs';

const argv = process.argv.slice(2);
const at = argv.indexOf('--sources');
const sourcesFile = path.resolve(at >= 0 ? argv.splice(at, 2)[1] : 'sources.yml');
const [url] = argv;
if (!url) {
  console.error('usage: check-deployed.mjs <deployed sources.lock.json URL> [--sources sources.yml]');
  process.exit(2);
}

/** `{ "<source>@<version>": sha }` that a build would publish now. */
async function wanted(manifest) {
  const refs = [];
  for (const [id, src] of Object.entries(manifest.sources)) {
    if (src.dev) refs.push({ key: `${id}@dev`, repo: src.dev.repo ?? src.repo, ref: src.dev.ref });
    for (const v of await versionsOf(src))
      refs.push({ key: `${id}@${v.name ?? v.ref.replace(/^v/, '')}`, repo: v.repo ?? src.repo, ref: v.ref });
  }
  const shas = await Promise.all(refs.map((r) => resolveRef(r.repo, r.ref)));
  return Object.fromEntries(refs.map((r, i) => [r.key, shas[i]]));
}

async function deployed() {
  const res = await fetch(url, { headers: { accept: 'application/json' } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const lock = await res.json();
  return Object.fromEntries(Object.entries(lock).map(([k, v]) => [k, v.sha]));
}

const now = await wanted(YAML.parse(fs.readFileSync(sourcesFile, 'utf8')));
const live = await deployed();
const changes = [];
if (!live) changes.push(`${url} not found`);
else {
  for (const [k, sha] of Object.entries(now)) {
    if (!(k in live)) changes.push(`${k}: add ${sha.slice(0, 12)}`);
    else if (live[k] !== sha) changes.push(`${k}: ${live[k].slice(0, 12)} -> ${sha.slice(0, 12)}`);
  }
  for (const k of Object.keys(live)) if (!(k in now)) changes.push(`${k}: remove`);
}
console.log(changes.length ? changes.join('\n') : 'Up to date.');
if (process.env.GITHUB_OUTPUT) {
  const eof = `EOF_${randomUUID()}`;
  fs.appendFileSync(
    process.env.GITHUB_OUTPUT,
    `stale=${changes.length > 0}\nchanges<<${eof}\n${changes.join('\n')}\n${eof}\n`,
  );
}
