<!-- SPDX-License-Identifier: Apache-2.0 -->

# OpenShell docs builder

Build a static OpenShell docs preview from a local source checkout. Requires Node.js 24 or later and Git.

```shell
npm install --save-dev --save-exact @ai-openshell/docs-build
npx openshell-docs build --source core --checkout . --out build/docs-preview
```

Publish `build/docs-preview` as the site root. It redirects to `/docs/`, where the preview pages and assets live. `--base /` serves the docs at the root, and `--base /other/path/` sets a different URL prefix. Choose a new output directory for each build. The build does not modify the source checkout or the installed package.

The build uses the checkout's working files for the selected source, and fetches one `dev.ref` for each companion source. Broken links in the selected checkout fail the build. Problems in fetched sources warn. The builder does not need a running website or download release history. Use `--sources /path/to/sources.yml` to supply a manifest with different sources or pinned companion refs. The manifest is a trusted build input.

Keep preview builds separate from production. Docs can contain executable MDX, so do not expose secrets or write credentials to a build from an untrusted checkout. Preview pages display a banner and carry `noindex`. Companion pages identify their repository snapshot and say they are not part of the change under review. The `_headers` file adds the `noindex` directive to other files on Netlify.
