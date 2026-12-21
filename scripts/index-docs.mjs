// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs/promises';
import path from 'node:path';
import * as pagefind from 'pagefind';

const dist = 'docs/dist';
const bundle = path.join(dist, 'pagefind');
const pages = JSON.parse(await fs.readFile('build/assembled/pages.json', 'utf8'));
const { docsets } = JSON.parse(await fs.readFile('build/assembled/nav.json', 'utf8'));

const latest = [];
const versions = new Map();
for (const page of pages) {
  if (!page.source || page.latest) {
    latest.push(page);
    continue;
  }
  const id = `${encodeURIComponent(page.source)}/${encodeURIComponent(page.version)}`;
  if (!versions.has(id)) versions.set(id, { id, label: page.dev ? 'Dev' : page.version, dev: !!page.dev, pages: [] });
  versions.get(id).pages.push(page);
}

async function writeIndex(pages, outputPath) {
  const { index, errors } = await pagefind.createIndex();
  if (!index || errors.length) throw new Error(errors.join('\n'));
  for (const { slug } of pages) {
    const content = await fs.readFile(path.join(dist, slug, 'index.html'), 'utf8');
    const result = await index.addHTMLFile({ url: slug ? `/${slug}/` : '/', content });
    if (result.errors.length) throw new Error(result.errors.join('\n'));
  }
  const result = await index.writeFiles({ outputPath });
  if (result.errors.length) throw new Error(result.errors.join('\n'));
  await index.deleteIndex();
}

try {
  await writeIndex(latest, bundle);
  const manifest = [];
  for (const { pages, ...version } of versions.values()) {
    await writeIndex(pages, path.join(bundle, 'versions', version.id));
    if (Object.keys(docsets).length > 1) version.label = `${docsets[pages[0].source].title} · ${version.label}`;
    manifest.push(version);
  }
  await fs.writeFile(path.join(bundle, 'versions.json'), JSON.stringify(manifest));
} finally {
  await pagefind.close();
}
