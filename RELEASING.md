# Releasing

There are two channels. A push to one of two branches releases all packages together, with the same version, if it brings a new changeset:

| Push to | Channel  | Version         | How users install it          |
| ------- | -------- | --------------- | ----------------------------- |
| `beta`  | `beta`   | `0.3.0-beta.42` | `npm install @lyen/core@beta` |
| `main`  | `latest` | `0.3.0`         | `npm install @lyen/core`      |

You never write a version, edit a changelog or delete a changeset.

## From a change to a beta

1. Start a branch from `beta`. Describe what users will notice with `pnpm changeset`, and commit that file with the change.
2. Open a pull request against `beta`. [`integration.yml`](.github/workflows/integration.yml) runs every check, and puts the packages on `pkg.pr.new` to try them. Its title goes into the notes of the release, grouped by its label: `enhancement`, `bug` or `documentation`. With the label `skip-changelog` it is left out, for example for an update of a dependency or a fix of CI.
3. Merge it. The release starts.
4. Approve the packages on [npm](https://www.npmjs.com/settings/ikrbasak/staged-packages).

Documentation and tests need no changeset, and release nothing.

## From a beta to a stable version

1. Open a pull request from `beta` to `main`, with the label `skip-changelog`. Merge it with a merge commit once the beta works.
2. Approve the packages on npm.
3. Then approve `Build the documentation` in the run on GitHub. The site describes what `npm install` gives, so it has to wait for the packages.

A fix for `latest` that cannot wait is a pull request against `main`, with a changeset. It gets to `beta` by itself.

## What happens in a release

The tag comes first, and everything else is made from it. [`release.yml`](.github/workflows/release.yml) does all of it, and starts by itself:

1. A push to `beta` or `main` makes the tag. It writes the version and the changelogs in a commit, and makes the tag and the release on GitHub from it. The commit of a stable version goes to `main`. That of a beta is on no branch, only its tag has it.
2. The tag starts a second run. It builds the packages from the tag and sends them to the staging area of npm. For a stable version it also publishes the documentation.
3. After a stable version, the first run also merges `main` back into `beta`, once the checks have passed.

The checks do not run again before a release, because GitHub only merges what has passed them and is up to date.

Nobody can install the packages before they are approved, so a tag can be there a while before them. npm scans each new version, which can take more than 15 minutes and is different for each package. It does that in the staging area, so all packages come out together.

Each channel makes one tag at a time. Releases of different tags do not wait for each other.

## What Git keeps

- **`main`** has the version and the changelogs of the newest stable release.
- **`beta`** has the same, and the changesets that are not in a stable release yet. So the two branches never differ in versions, and merges between them have no conflicts.
- **The tag** of a version has exactly what its packages were made from, also for a beta such as `v0.3.0-beta.42`. The last number is that of the run of `release.yml`. It always goes up, and may skip some.
- The notes of a release on GitHub are the titles of the merged pull requests. The `CHANGELOG.md` of each package has the details.

## When something goes wrong

| What happened                             | What to do                                                                                                                     |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| A check failed                            | Fix it in the pull request. Nothing has left GitHub yet.                                                                       |
| GitHub or npm answered with an error      | Choose "Re-run failed jobs", never "Re-run all jobs".                                                                          |
| You do not want a staged version          | Reject it on npm, and say so in its release on GitHub. The tag stays, and its number is used up. Merge a fix with a changeset. |
| A tag has no packages                     | `gh workflow run release.yml -f tag=v0.3.0`. With `-f part=packages` or `-f part=documentation` it does only that.             |
| A push made no tag                        | `gh workflow run release.yml --ref beta`, or `main`.                                                                           |
| `Check the merge` or `Update beta` failed | Open a pull request from `main` against `beta`, and use a merge commit.                                                        |
| A bad version reached users               | Move the tag back, as below, and release a fix.                                                                                |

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
- **Environments:** `npm` needs the approval of the owner, and `github-pages` gets the site. Both can be used from `main` and from tags that begin with `v`.
- **GitHub App:** it may write contents and workflows. Its client ID is the variable `APP_CLIENT_ID`, and its key the secret `APP_PRIVATE_KEY`. GitHub signs its commits, and what it pushes starts workflows.
- **Turborepo cache:** the checks share results through Vercel, with the secrets `TURBO_TOKEN` and `TURBO_REMOTE_CACHE_SIGNATURE_KEY` and the variable `TURBO_TEAM`. The jobs that publish do not use it. It works without them, only slower.
