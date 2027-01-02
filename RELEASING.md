# Releasing

There are two channels. A push to one of two branches releases all packages together, with the same version, if it brings a new changeset:

| Push to | Channel  | Version        | How users install it          |
| ------- | -------- | -------------- | ----------------------------- |
| `beta`  | `beta`   | `0.3.0-beta.1` | `npm install @lyen/core@beta` |
| `main`  | `latest` | `0.3.0`        | `npm install @lyen/core`      |

You never write a version, edit a changelog or delete a changeset.

## From a change to a beta

1. Start a branch from `beta`. Describe what users will notice with `pnpm changeset`, and commit that file with the change.
2. Open a pull request against `beta`. [`ci.yml`](.github/workflows/ci.yml) runs every check, and puts the packages on `pkg.pr.new` to try them. Its title goes into the notes of the release, grouped by its label: `enhancement`, `bug` or `documentation`.
3. Merge it. [`release.yml`](.github/workflows/release.yml) checks it again, publishes the beta, and moves the tag `beta` about 20 minutes later.

Documentation and tests need no changeset, and release nothing.

## From a beta to a stable version

1. Run [`promote`](.github/workflows/promote.yml) under "Actions", or `gh workflow run promote.yml`. It merges `beta` into `main`, if the release of the newest beta has succeeded.
2. `release.yml` checks it, commits the version and the changelogs to `main`, merges that back into `beta`, and sends the packages to the staging area of npm.
3. Approve all packages on [npm](https://www.npmjs.com/settings/ikrbasak/staged-packages). Everybody gets them then.
4. Approve `finish` in the run on GitHub. It installs and tries the packages from npm, and makes the release on GitHub. After that, [`docs.yml`](.github/workflows/docs.yml) publishes the documentation.

A fix for `latest` that cannot wait is a pull request against `main`, with a changeset. It gets to `beta` by itself.

## Why a beta takes 20 minutes

npm scans each new version before anybody can install it, which takes from a few minutes to more than 15, and is different for each package. So a beta is published under the tag `candidate`, which nobody uses. The job `finish` starts after a timer of the environment `scanned`, and moves the tag `beta` of all packages at once. A stable version is scanned while it waits for the approval.

## What Git keeps

- **`main`** has the version and the changelogs of the newest stable release.
- **`beta`** has the same, and the changesets that are not in a stable release yet. The version of a beta is only a tag, such as `v0.3.0-beta.1`. So the two branches never differ in versions, and merges between them have no conflicts.
- The notes of a release on GitHub are the titles of the merged pull requests. The `CHANGELOG.md` of each package has the details.

## When something goes wrong

| What happened                        | What to do                                                              |
| ------------------------------------ | ----------------------------------------------------------------------- |
| A check failed                       | Fix it with another pull request. Nothing has left GitHub yet.          |
| GitHub or npm answered with an error | Choose "Re-run failed jobs", never "Re-run all jobs".                   |
| `finish` does not find a version     | npm is still scanning, or it is not approved. Re-run failed jobs later. |
| `check:speed` failed                 | Make it fast again, or raise `limit` in `scripts/speed.ts` and say why. |
| You do not want a staged version     | Reject it on npm and cancel the run. Then merge a fix with a changeset. |
| `back` failed, or `beta` has moved   | Open a pull request from `main` against `beta`, and use a merge commit. |
| A bad version reached users          | Move the tag back, as below, and release a fix.                         |

```sh
for dir in packages/*; do npm dist-tag add "@lyen/${dir#packages/}@0.2.0" latest; done
```

## Add a package to npm

No workflow can publish a package that npm does not know. The owner does it once by hand, before the package is merged into `beta`:

```sh
pnpm turbo run build
pnpm --filter @lyen/NAME publish --access public --tag beta --no-git-checks
```

Then open `https://www.npmjs.com/package/@lyen/NAME/access` and add two trusted publishers. Both are for GitHub Actions, user `ikrbasak`, repository `lyen` and the workflow `release.yml`:

| Environment  | `npm publish` | `npm dist-tag` | What it is for                                      |
| ------------ | ------------- | -------------- | --------------------------------------------------- |
| `prerelease` | on            | off            | Publishing a beta                                   |
| none         | off           | on             | Staging a stable version, and moving the tag `beta` |

## Settings this depends on

- **Branches:** `beta` and `main` take changes only through a pull request with a review and green checks. Only the GitHub App may push to them. The owner may merge without a review, because GitHub lets nobody review a pull request of the same person. Merge commits keep what the two branches have in common, so never squash or rebase between them.
- **Environments:** `prerelease` can only be used from `beta`. `scanned` has a timer of 20 minutes. `npm` needs the approval of the owner. `staging` has no rules.
- **GitHub App:** it may write contents and workflows. Its client ID is the variable `APP_CLIENT_ID`, and its key the secret `APP_PRIVATE_KEY`. GitHub signs its commits, and what it pushes starts workflows.
- **Turborepo cache:** the checks share results through Vercel, with the secrets `TURBO_TOKEN` and `TURBO_REMOTE_CACHE_SIGNATURE_KEY` and the variable `TURBO_TEAM`. The jobs that publish do not use it. It works without them, only slower.
