# Releasing

A push to one of three branches releases all packages together, with the same version:

| Push to | Channel  | Version         | How users install it           |
| ------- | -------- | --------------- | ------------------------------ |
| `alpha` | `alpha`  | `0.2.0-alpha.4` | `npm install @lyen/core@alpha` |
| `beta`  | `beta`   | `0.2.0-beta.5`  | `npm install @lyen/core@beta`  |
| `main`  | `latest` | `0.2.0`         | `npm install @lyen/core`       |

An alpha or a beta goes to npm by itself. The owner approves each stable version once, on [npm](https://www.npmjs.com/settings/ikrbasak/staged-packages). Everything happens in [`release.yml`](.github/workflows/release.yml), except that [`prerelease.yml`](.github/workflows/prerelease.yml) publishes an alpha or a beta.

You never write a version, edit a changelog, or move or delete a changeset. The pipeline does that and commits it to the branch.

## Where to open a pull request

| What it is                                   | Start from | Open it against | Merge it with |
| -------------------------------------------- | ---------- | --------------- | ------------- |
| A feature, a fix or anything else            | `alpha`    | `alpha`         | Any way       |
| A fix for the beta that cannot wait          | `beta`     | `beta`          | Any way       |
| A fix for `latest` that cannot wait (hotfix) | `main`     | `main`          | Any way       |
| `alpha` into `beta`, `beta` into `main`      | -          | No pull request | See below     |

1. Describe what users will notice with `pnpm changeset`, and commit that file with the change.
2. Open the pull request. It runs every check, but releases nothing.
3. Merge it. That is a push to the branch, so its release starts.
4. Pull before you go on, because the new versions were committed to the branch.

Creating one of the three branches releases nothing. Without a new changeset, a push only runs the checks. So documentation and tests release nothing.

## Promote: from alpha to beta to latest

Run the workflow [`promote`](.github/workflows/promote.yml) under "Actions", and choose where to. Or:

```sh
gh workflow run promote.yml -f to=beta
gh workflow run promote.yml -f to=main
```

It makes a merge commit on a branch for that, runs every check on it, and only then moves `beta` or `main` to it. That starts the release. A pull request between these branches would only show conflicts, because each has its own versions and changelogs. GitHub offers the workflow once it is on the default branch. Until then, or when both branches have changed the same lines, do the same by hand:

```sh
git fetch && git switch -c promote-beta origin/beta
pnpm release merge origin/alpha beta
git commit -s -S -m 'chore: merge alpha into beta'
git push -u origin promote-beta
```

Then open a pull request against `beta`, and choose "Create a merge commit". A promotion stops if something has not been released on its own branch yet: a changeset still waits there, or its release has not finished. So everything in a beta was an alpha before, and everything in `latest` was a beta. Two things are not held up by this:

- **A hotfix.** It has a pull request of its own against `beta` or `main`, and is released from there.
- **A merge back**, which brings such a hotfix to the branches before.

Never squash or rebase here, or the branches no longer know what they have in common.

The very first time, `main` does not have these scripts. Open an ordinary pull request from `beta` against `main` then, also with a merge commit.

## The way back

After each push to `beta` or `main`, the release merges it back. Like a promotion, a merge back has to pass every check first:

| Push to | Is merged into     | Why                                                         |
| ------- | ------------------ | ----------------------------------------------------------- |
| `beta`  | `alpha`            | A fix made on `beta` is not lost                            |
| `main`  | `beta` and `alpha` | Hotfixes, the stable version, and the end of old changesets |

Code is merged as Git always does. Versions, changelogs and changesets follow these rules:

- **From `beta` to `alpha`:** each keeps its own versions and changelog. A changeset that `alpha` has not released yet is new there, so `alpha` gets a release with it.
- **From `main`:** the stable version and its changelog replace those of the branch, and it leaves the pre mode. The changesets that are in the stable version are gone. Those that are not stay, and go into the next version.

A merge back that brings nothing new releases nothing. So after a hotfix, `beta` and `alpha` have it in Git at once, and on npm with the next release. Until then, the tags `beta` and `alpha` can be older than `latest`.

## What happens to a changeset

A changeset is a file in `.changeset`. An alpha or beta moves it to `.changeset/pre`, which means "released here, but not yet stable". A stable version writes it into the changelog and deletes it. An example from start to end:

| Step                                        | Released        | `alpha` afterwards           | `beta` afterwards     | `main` afterwards |
| ------------------------------------------- | --------------- | ---------------------------- | --------------------- | ----------------- |
| `one` is merged into `alpha`                | `0.2.0-alpha.0` | `one` in `pre`               |                       |                   |
| Promote to `beta`                           | `0.2.0-beta.0`  | `one` in `pre`               | `one` in `pre`        |                   |
| `fix`, started from `beta`, is merged there | `0.2.0-beta.1`  | `fix` is new                 | `one`, `fix` in `pre` |                   |
| The merge back starts a release             | `0.2.0-alpha.1` | `one`, `fix` in `pre`        |                       |                   |
| `two` is merged into `alpha`                | `0.2.0-alpha.2` | `one`, `fix`, `two` in `pre` |                       |                   |
| Promote to `main`                           | `0.2.0`         | only `two`, as new           | none                  | none              |
| The merge back starts a release             | `0.3.0-alpha.0` | `two` in `pre`               |                       |                   |
| `hot`, started from `main`, is merged there | `0.2.1`         | has the code of `hot`        | has the code of `hot` | none              |

So `0.2.0` lists `one` and `fix`, `0.2.1` lists `hot`, and nothing is listed twice in a stable version. `beta` and `alpha` repeat what is new since the last stable version when they begin a new one, because the users of one have not read the other channel.

## What a push does

1. **Check:** build, types, tests, lint, format and the packed packages, on two versions of Ubuntu. On one of them, also that nothing got much slower than `latest`. A pull request runs the same.
2. **Version:** [Changesets](https://changesets.dev) enters the pre mode of the channel, or leaves it on `main`, and writes the versions and changelogs. The GitHub App commits them to the same branch, signed by GitHub. The number of a pre-release goes on counting from alpha to beta.
3. **Merge back:** the branch is merged back into those before it, as described above.
4. **Publish:** the packages go to npm under the tag `candidate`, with provenance and without any token. Those of a stable version only go to the staging area, where nobody can install them yet.
5. **Live:** for a stable version, the owner approves all packages with a one-time password. The workflow looks once a minute, for five and a half hours.
6. **Promote:** the packages are installed from npm, compiled and run. Only then does the tag of the channel move, for all packages.
7. **Tag:** a Git tag and a GitHub release that lists what is new in all packages.

## Several merges in a row

There is no need to wait for a release before the next merge. Nothing is lost or released twice:

- **The next merge comes before the version of the last one.** One version has both. The older run ends with the notice that the branch has moved. If the checks of the newer one fail, nothing is released until a fix is pushed.
- **It comes after that version.** It gets the next version. If the older one is not live yet, its run is canceled, and only the newer one gets the tag of the channel and a GitHub release.
- **A stable version still waits for its approval.** The newer one has everything that is in it. Approve only the newer one, and reject the older one on npm.
- **A merge back is being checked.** If its branch moves, it is made and checked again, up to three times.

## When something goes wrong

| What happened                      | What to do                                                                                |
| ---------------------------------- | ----------------------------------------------------------------------------------------- |
| A check failed                     | Fix it and push. Nothing has left GitHub yet.                                             |
| GitHub or npm answered with errors | Most steps try four times in about a minute. After that, choose "Re-run failed jobs".     |
| `check:speed` failed               | Make it fast again. If it has to be slower, raise `limit` in `scripts/speed.ts`, and why. |
| The approval came too late         | Choose "Re-run failed jobs" in the run, never "Re-run all jobs".                          |
| You do not want a staged version   | Reject it on npm and cancel the run. Then push a fix with a changeset.                    |
| A bad version reached users        | Go back, as described below.                                                              |
| A bug in `latest` cannot wait      | Put the fix and a changeset on `main`. It becomes a patch, and comes back to the others.  |
| A merge back found a conflict      | Merge by hand as above, such as `origin/main` on `beta`. Settle the files it names first. |
| A merge back came too late 3 times | Choose "Re-run all jobs" in the run.                                                      |
| "Not on npm yet"                   | Add the new package, as described below.                                                  |

To move a channel back to a version that is on npm:

```sh
gh workflow run release.yml --ref main -f channel=latest -f back=0.1.0
```

## Add a package to npm

The workflow cannot publish a package that has no trusted publisher yet. The owner does it once by hand, before the package is pushed to `alpha`. Give it the version that the other packages have:

```sh
pnpm turbo run build
pnpm --filter @lyen/NAME publish --access public --tag alpha --no-git-checks
```

Then open `https://www.npmjs.com/package/@lyen/NAME/access` and add two trusted publishers. Both are for GitHub Actions, user `ikrbasak` and repository `lyen`:

| Workflow         | Environment  | `npm publish` | `npm dist-tag` | What it is for                                       |
| ---------------- | ------------ | ------------- | -------------- | ---------------------------------------------------- |
| `release.yml`    | none         | off           | on             | Staging stable versions, and moving the channel tags |
| `prerelease.yml` | `prerelease` | on            | off            | Publishing an alpha or a beta                        |

## Settings this depends on

- **Branches:** `alpha`, `beta` and `main` take changes only through a pull request with a review and green checks. Only the GitHub App may push to them, for the versions and the merges. The owner may merge without a review, because GitHub lets nobody review a pull request of the same person.
- **npm:** each package has the two trusted publishers above.
- **Environment `prerelease`:** only `alpha` and `beta` may use it, so `main` cannot publish without an approval.
- **Turborepo cache:** the checks share results through Vercel, with the secrets `TURBO_TOKEN` and `TURBO_REMOTE_CACHE_SIGNATURE_KEY` and the variable `TURBO_TEAM`. The jobs that publish do not use it. Without these, everything works, only slower.
- **GitHub App:** it may write contents and workflows of this repository. Its client ID is the variable `APP_CLIENT_ID`, and its key the secret `APP_PRIVATE_KEY`. With the token of GitHub Actions itself, a merge back would start no release.
