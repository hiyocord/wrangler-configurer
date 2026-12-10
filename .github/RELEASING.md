# Publishing wrangler-configurer

The Changesets release job publishes to GitHub Packages using `GITHUB_TOKEN` and to
npmjs using [Trusted Publishing](https://docs.npmjs.com/trusted-publishers/).
This document supersedes the npmjs token instructions in the package README for
the 1.1.0 recovery; the existing 1.1.0 package contents are unchanged.

On npmjs, open the package Settings → Trusted publishing, choose GitHub Actions,
and register these values:

- Organization or user: `hiyocord`
- Repository: `wrangler-configurer`
- Workflow filename: `ci.yml`
- Environment: leave blank
- Allowed actions: allow `npm publish`

Register before merging the workflow change. Following a successful release to
both registries, the workflow creates the Git tag. A retry skips any registry
that already has the version.
