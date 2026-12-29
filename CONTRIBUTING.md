<!-- SPDX-License-Identifier: Apache-2.0 -->

# Contributing to the OpenShell website

This repository holds the site build, theme, and navigation, and the pages
outside the docs. Docs content lives in each source repository; change it
there. See the [README](README.md) for an overview.

## Setup

The site needs Node.js, pinned in [`mise.toml`](mise.toml), and git. Install
[mise](https://mise.jdx.dev/), then:

```shell
mise install
mise run install
```

| Task                     | What it does                                                       |
| ------------------------ | ------------------------------------------------------------------ |
| `mise run website`       | Build the docs and the website pages into `build/website`          |
| `mise run serve-website` | Serve the website at <http://127.0.0.1:4410/>                      |
| `mise run build`         | Fetch every source and build only the docs into `docs/dist`        |
| `mise run serve`         | Serve the docs build at <http://127.0.0.1:4410/docs/>              |
| `mise run assemble`      | Fetch and assemble the sources without building the site           |
| `mise run test`          | Run the assembler's unit tests                                     |
| `mise run lint`          | Check formatting and lint with [Biome](https://biomejs.dev/)       |
| `mise run format`        | Format the code and apply safe lint fixes                          |
| `mise run typecheck`     | Assemble the sources and type-check the site with `astro check`    |

## How the docs build works

[`sources.yml`](sources.yml) lists each source repository, where it's mounted,
and which tags to publish. `releases` selects them on every build: the
repository's stable `vX.Y.Z` tags from `since` on, newest first
([`assembler/releases.mjs`](assembler/releases.mjs)). Pre-releases and the tags
in `skip` are left out, and `keep: N` publishes only the N newest. `versions`
lists more refs by hand. `dev` is a branch built as an extra, unreleased
version, and `archive` is a URL where versions no longer published here are
still hosted, which the version picker and `llms.txt` link to. The assembler ([`assembler/`](assembler/)) fetches only the docs
directory at each ref, reads it in its own format (Fern `index.yml`, mdBook
`SUMMARY.md`, or `docset.yml`), and writes the Starlight content, navigation,
and Markdown copies. The commits it used are recorded in
`build/assembled/sources.lock.json`, which the site also publishes at
`/docs/sources.lock.json`.

Releases are selected at build time, not listed by hand, so publishing a
release needs no pull request here. The site builds from several source
repositories, each with its own release cadence, and a pull request per release
would add a merge for every one of them. It would also review docs that were
already reviewed and built in their own repository before the tag. A release
that breaks this build fails the scheduled Site run and never reaches the live
sites; hold it back with `skip`.

Broken links in fetched versions are warnings, so one repository can't block
the site. To check a change to a repository's docs, build against a local
checkout, where broken links are errors:

```shell
node assembler/assemble.mjs --base /docs/ --local core=../OpenShell
BASE_PATH=/docs/ npm run site
```

## Source repository previews

The [docs builder](builder/README.md) packages the assembler, site shell, and theme for source repository previews. Pack and test it without publishing:

```shell
mise exec -- npm run docs:pack
mise exec -- node test/docs-builder-smoke.mjs build/package/ai-openshell-docs-build-0.1.0.tgz
```

The [Docs builder package workflow](.github/workflows/release-docs-builder.yml) uploads the tested tarball on pull requests. Install that tarball in a separate project to try the CLI against another source checkout before a release. Netlify rollout for source repositories is tracked in [#2](https://github.com/ai-openshell/website/issues/2).

To release from `main`, first set up the main-only `npm` GitHub environment through the infra repository. In the npm package settings, authorize `ai-openshell/website`, `release-docs-builder.yml`, and the `npm` environment as a trusted publisher. If npm requires an existing package, an org maintainer can bootstrap it with a reviewed prerelease on the `next` dist-tag using npm login and 2FA. Configure the trust relationship when ready for the first GitHub publish; npm expires unused configurations after two days.

Dispatch **Docs builder package** on `main` with the next stable version. Leave **publish** unchecked to test and download the artifact. When ready, dispatch with **publish** checked to publish the tested tarball via OIDC, without an npm token. Check the package's npm provenance and install that version in a clean consumer before updating source repositories.

## Website pages

[`website/`](website/) holds the website's own pages, the ones outside the docs;
the docs come from the sources and are built in `docs/`.
[`scripts/website.mjs`](scripts/website.mjs) puts the files in `website/` at `/`
and the docs build at `/docs/`, into `build/website/`. The landing page,
[`website/index.html`](website/index.html), is hand-written HTML. Other pages,
such as `/community/`, are Markdown files in `website/` with a `title` and
`description` in their front matter; each `website/<name>.md` is rendered into
the landing page's shell at `/<name>/`.

To add a page, add a Markdown file and its link to
[`theme/nav.json`](theme/nav.json). `:name:` in a page, such as `:github:`,
inserts the icon `website/icons/<name>.svg`.

## Site bar and search

Every page, docs included, renders the same site bar from
[`theme/site-bar.mjs`](theme/site-bar.mjs): wordmark, site links, search,
GitHub, and theme toggle. The docs header
([`Header.astro`](docs/src/components/overrides/Header.astro)) and
`scripts/website.mjs` both call it, and both use the same styles
(`theme/site-bar.css`) and scripts (`theme/search.js`,
`theme/theme-toggle.js`), so change the bar only in `theme/`.

The shared search dialog uses [Pagefind](https://pagefind.app/). After Astro renders the docs, `scripts/index-docs.mjs` builds one index for Latest and a separate index for each published Dev or older version. Recommended search includes Latest and Dev. When a reader opens search from Dev or an older release, Pagefind gives that version more weight. Readers can use the Version selector to search one version. Search results name the destination version when it differs from the page the reader is on.

When `WEBSITE=1`, as on Netlify and in `mise run website`, Recommended search also includes the index of website pages. The website index has half the weight of the Latest docs index.

## Markdown for agents

Every page has a Markdown copy at its URL plus `.md`, such as
`/docs/about/overview.md` or `/community.md`. The docs list theirs in
`/docs/llms.txt`; `/llms.txt` links to it and lists the website pages.
Each docs page links to its copy in the page actions menu
(Copy page, View as Markdown, Open in Claude or ChatGPT). On Netlify, an
[edge function](netlify/edge-functions/markdown.js) serves the copy at the
page's own URL to clients that send `Accept: text/markdown`;
`mise run serve-website` does the same locally.

The assembler writes the docs copies from each page's source, so they keep the
source's text rather than the rendered HTML. Source repositories can mark
content for one output only: `<llms-only>` blocks appear only in the Markdown
copy, and `<llms-ignore>` blocks only on the site.

## Hosting

The website is hosted on [Netlify](https://www.netlify.com/) under the CNCF's
account. [`netlify.toml`](netlify.toml) holds the build settings, which
override the Netlify UI: Netlify runs `npm run build && npm run website` with
`BASE_PATH=/docs/` and `WEBSITE=1`, and publishes `build/website`. Netlify also
builds a deploy preview for each pull request.

The [Site workflow](.github/workflows/site.yml) builds the same website on
every pull request and publishes it to GitHub Pages from `main`, under
`/<repository>/`: the website pages at `/<repository>/` and the docs at
`/<repository>/docs/`. It builds the docs with `BASE_PATH=/<repository>/docs/`;
`scripts/website.mjs` takes the site root from that base and prefixes the
website pages' root-relative links with it, so write those links from `/`, such
as `/docs/about/overview/`.

Hourly, the Site workflow follows the sources: new release tags and each dev
branch. [`scripts/check-deployed.mjs`](scripts/check-deployed.mjs) resolves
what a build would publish now, without fetching any docs, and compares it with
the `/docs/sources.lock.json` of GitHub Pages and of Netlify. When either
differs, the workflow builds the site. After a green build it deploys to Pages
and, as Netlify builds only when this repository changes, posts to a Netlify
build hook. The hook's URL is the secret `NETLIFY_BUILD_HOOK` of the
`netlify` environment, whose deployment branches are limited to `main` (a build
hook for `main`, from Project configuration > Build & deploy > Continuous
deployment > Build hooks); without it, the workflow only warns. A failing scheduled build never
reaches either site: the run fails, and the live sites stay on their last good
build until a run passes.

## Commits and pull requests

- Use [Conventional Commits](https://www.conventionalcommits.org/):
  `<type>(<scope>): <description>`.
- Sign off every commit (`git commit --signoff`) for the [Developer Certificate
  of Origin](https://developercertificate.org/).
- Every change goes through a pull request. Pull requests are squash-merged.
- Every file needs the license line `SPDX-License-Identifier: Apache-2.0` in
  a comment in its first 10 lines; the `SPDX` workflow checks it. In `.mdx`
  and `.astro` files, put it in the front matter. A file that can't hold a
  comment, such as JSON or an image, gets a `<file>.license` file containing
  the line instead. Third-party artwork, such as the CNCF logos and
  `website/icons/`, is excluded.
