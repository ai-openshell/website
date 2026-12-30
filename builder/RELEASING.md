<!-- SPDX-License-Identifier: Apache-2.0 -->

# Releasing the docs builder

1. Run [Docs builder package](https://github.com/ai-openshell/website/actions/workflows/release-docs-builder.yml) on `main` with the next stable version. Leave **publish** unchecked to run the package tests and download the tarball without publishing it.
2. When ready to release, run the workflow with the same version and **publish** checked. It tests the tarball and publishes it to npm via trusted publishing without a stored npm token.
3. Check the version and provenance on [npm](https://www.npmjs.com/package/@ai-openshell/docs-build). Install the published version in a clean project and build a preview before bumping the pin in source repositories.
