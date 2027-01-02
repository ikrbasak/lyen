# Releasing

There are two channels. A push to one of two branches releases all packages together, with the same version, if it brings a new changeset:

| Push to | Channel  | Version         | How users install it          |
| ------- | -------- | --------------- | ----------------------------- |
| `beta`  | `beta`   | `0.3.0-beta.42` | `npm install @lyen/core@beta` |
| `main`  | `latest` | `0.3.0`         | `npm install @lyen/core`      |

You never write a version, edit a changelog or delete a changeset.

## From a change to a beta

1. Start a branch from `beta`. Describe what users will notice with `pnpm changeset`, and commit that file with the change.
2. Open a pull request against `beta`. [`ci.yml`](.github/workflows/ci.yml) runs every check, and puts the packages on `pkg.pr.new` to try them. Its title goes into the notes of the release, grouped by its label: `enhancement`, `bug` or `documentation`.
3. Merge it. [`release.yml`](.github/workflows/release.yml) sends the packages to the staging area of npm. The checks do not run again, because GitHub only merges what has passed them and is up to date.
4. Approve it, as below.

Documentation and tests need no changeset, and release nothing.

## From a beta to a stable version

1. Run [`promote`](.github/workflows/promote.yml) under "Actions", or `gh workflow run promote.yml`. It merges `beta` into `main`, if the release of the newest beta has succeeded.
2. `release.yml` commits the version and the changelogs to `main`, merges that back into `beta` after the checks have passed, and sends the packages to the staging area of npm.
3. Approve it, as below. After that, [`docs.yml`](.github/workflows/docs.yml) publishes the documentation.

A fix for `latest` that cannot wait is a pull request against `main`, with a changeset. It gets to `beta` by itself.

## Approve a release

Nothing gets to users without the owner, on either channel:

1. Approve all packages on [npm](https://www.npmjs.com/settings/ikrbasak/staged-packages). Everybody can install them then, under the tag `beta` or `latest`.
2. Right after that, approve `finish` in the run on GitHub. It installs and tries the packages from npm, and then makes the tag and the release on GitHub.

npm scans each new version, which can take more than 15 minutes and is different for each package. It does that in the staging area, so all packages come out together.

Only one release of a channel runs at a time. What is merged while one waits for its approval is released after it, as one version. So approve or reject each release soon.

The last number of a beta is the number of the workflow run. It always goes up, and may skip some.

## What Git keeps

- **`main`** has the version and the changelogs of the newest stable release.
- **`beta`** has the same, and the changesets that are not in a stable release yet. The version of a beta is only a tag, such as `v0.3.0-beta.42`. So the two branches never differ in versions, and merges between them have no conflicts.
- The notes of a release on GitHub are the titles of the merged pull requests. The `CHANGELOG.md` of each package has the details.

## When something goes wrong

| What happened                        | What to do                                                                          |
| ------------------------------------ | ----------------------------------------------------------------------------------- |
| A check failed                       | Fix it in the pull request. Nothing has left GitHub yet.                            |
| GitHub or npm answered with an error | Choose "Re-run failed jobs", never "Re-run all jobs".                               |
| `finish` does not find a version     | Approve the packages on npm, then choose "Re-run failed jobs".                      |
| `check:speed` failed                 | Make it fast again, or raise `limit` in `scripts/speed.ts` and say why.             |
| You do not want a staged version     | Reject it on npm, and reject `finish` on GitHub. Then merge a fix with a changeset. |
| `back` failed, or `beta` has moved   | Open a pull request from `main` against `beta`, and use a merge commit.             |
| A bad version reached users          | Move the tag back, as below, and release a fix.                                     |

```sh
for dir in packages/*; do npm dist-tag add "@lyen/${dir#packages/}@0.2.0" latest; done
```

## Add a package to npm

No workflow can publish a package that npm does not know. The owner does it once by hand, before the package is merged into `beta`:

```sh
pnpm turbo run build
pnpm --filter @lyen/NAME publish --access public --tag beta --no-git-checks
```

Then open `https://www.npmjs.com/package/@lyen/NAME/access` and add a trusted publisher for GitHub Actions: user `ikrbasak`, repository `lyen`, workflow `release.yml`, no environment. Allow only `npm stage publish`, so that no workflow can skip the approval.

## Settings this depends on

- **Branches:** `beta` and `main` take changes only through a pull request with a review and green checks. Only the GitHub App may push to them. The owner may merge without a review, because GitHub lets nobody review a pull request of the same person. Merge commits keep what the two branches have in common, so never squash or rebase between them.
- **Environment:** `npm` needs the approval of the owner, and can only be used from `beta` and `main`.
- **GitHub App:** it may write contents and workflows. Its client ID is the variable `APP_CLIENT_ID`, and its key the secret `APP_PRIVATE_KEY`. GitHub signs its commits, and what it pushes starts workflows.
- **Turborepo cache:** the checks share results through Vercel, with the secrets `TURBO_TOKEN` and `TURBO_REMOTE_CACHE_SIGNATURE_KEY` and the variable `TURBO_TEAM`. The jobs that publish do not use it. It works without them, only slower.
