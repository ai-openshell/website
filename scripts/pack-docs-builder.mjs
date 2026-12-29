// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import website from '../package.json' with { type: 'json' };
import lock from '../package-lock.json' with { type: 'json' };

const { values } = parseArgs({
  options: { out: { type: 'string', default: 'build/package' }, version: { type: 'string', default: '0.1.0' } },
});
const root = fileURLToPath(new URL('../', import.meta.url));
const out = path.resolve(values.out);
const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'openshell-docs-pack-'));
try {
  const manifest = {
    name: '@ai-openshell/docs-build',
    version: values.version,
    description: 'Build OpenShell documentation previews from a local source checkout',
    license: 'Apache-2.0',
    repository: { type: 'git', url: 'git+https://github.com/ai-openshell/website.git' },
    type: 'module',
    engines: { node: '>=24' },
    bin: { 'openshell-docs': 'bin/openshell-docs.mjs' },
    files: ['bin/', 'template/', 'npm-shrinkwrap.json'],
    publishConfig: { access: 'public', registry: 'https://registry.npmjs.org/' },
    // The preview prerenderer leaves Starlight's native Markdown renderer external.
    dependencies: { ...website.dependencies, satteri: lock.packages['node_modules/satteri'].version },
  };
  fs.writeFileSync(path.join(stage, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  const { name, version, bin, dependencies, engines, license } = manifest;
  const packages = Object.fromEntries(Object.entries(lock.packages).filter(([key, entry]) => key && !entry.dev));
  const shrinkwrap = {
    ...lock,
    name,
    version,
    packages: { '': { name, version, bin, dependencies, engines, license }, ...packages },
  };
  fs.writeFileSync(path.join(stage, 'npm-shrinkwrap.json'), `${JSON.stringify(shrinkwrap, null, 2)}\n`);
  fs.copyFileSync(path.join(root, 'LICENSE'), path.join(stage, 'LICENSE'));
  fs.copyFileSync(path.join(root, 'builder/README.md'), path.join(stage, 'README.md'));
  fs.mkdirSync(path.join(stage, 'bin'));
  fs.copyFileSync(path.join(root, 'builder/openshell-docs.mjs'), path.join(stage, manifest.bin['openshell-docs']));

  const inputs = ['assembler', 'docs', 'theme', 'scripts/index-docs.mjs', 'scripts/redirects.mjs', 'sources.yml'];
  const files = execFileSync('git', ['ls-files', '-z', '--', ...inputs], { cwd: root, encoding: 'utf8' });
  for (const file of files.split('\0').filter(Boolean)) {
    const staged = path.join(stage, 'template', file);
    fs.mkdirSync(path.dirname(staged), { recursive: true });
    fs.copyFileSync(path.join(root, file), staged);
  }
  fs.mkdirSync(out, { recursive: true });
  execFileSync('npm', ['pack', '--ignore-scripts', '--pack-destination', out], { cwd: stage, stdio: 'inherit' });
} finally {
  fs.rmSync(stage, { recursive: true, force: true });
}
