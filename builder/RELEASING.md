<!-- SPDX-License-Identifier: Apache-2.0 -->

# Releasing the docs builder

## First release only

If `@ai-openshell/docs-build` does not exist on npm yet, an npm organization maintainer with publish access must initialize it before configuring trusted publishing. From the reviewed `main` checkout, pack and test a prerelease, then use your npm login and 2FA to publish it to `next`, not `latest`:

```shell
mise exec -- npm run docs:pack -- --version 0.1.0-rc.0
mise exec -- node test/docs-builder-smoke.mjs build/package/ai-openshell-docs-build-0.1.0-rc.0.tgz
mise exec -- npm login
mise exec -- npm publish ./build/package/ai-openshell-docs-build-0.1.0-rc.0.tgz --tag next --access public --ignore-scripts
```

In the package’s npm settings, add a [GitHub Actions trusted publisher](https://docs.npmjs.com/trusted-publishers/#step-1-add-a-first-trusted-publisher-on-npmjscom) with organization `ai-openshell`, repository `website`, workflow `release-docs-builder.yml`, and environment `npm`. Allow `npm publish`. Do this when the first workflow publish is ready: new trust settings expire if they are not used within two days. Do not store an npm token in GitHub.

## Each stable release

1. Run [Docs builder package](https://github.com/ai-openshell/website/actions/workflows/release-docs-builder.yml) on `main` with the next stable version. Leave **publish** unchecked to run the package tests and download the tarball without publishing it.
2. When ready to release, run the workflow with the same version and **publish** checked. It tests the tarball and publishes it to npm via trusted publishing without a stored npm token.
3. Check the version and provenance on [npm](https://www.npmjs.com/package/@ai-openshell/docs-build). Install the published version in a clean project and build a preview before bumping the pin in source repositories.
