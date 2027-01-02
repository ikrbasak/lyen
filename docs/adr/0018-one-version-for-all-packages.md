# One version for all packages, and a branch for each channel

All packages have the same version and are released together, also those that did not change. Users can then tell which ones belong together, and only that combination has been tested. The price is releases without a change, and a breaking change in a small package counts for all.

`beta` and `main` each release to their own channel, and a change moves from one to the other with a merge commit. Changesets writes the versions. A GitHub App commits a stable one to `main`, and a beta is only a tag: as long as betas were committed too, each merge between the branches had conflicts in versions, changelogs and changesets, and most of the release scripts were there to settle them. A third channel, `alpha`, was removed for the same reason: it doubled the steps, and nobody needed it. A beta is published without an approval. A stable version has to wait in the staging area of npm for the owner, because it reaches everybody who runs an ordinary install. [`RELEASING.md`](../../RELEASING.md) describes the steps.

## Considered options

- **Versions worked out from the number of commits, and not saved in Git.** Then Git does not say what was released. A tag does.
- **Independent versions.** Fewer releases, but nobody can test all combinations.
- **Notes from the titles of pull requests.** No extra file, but titles are written for reviewers, and a change that moves through three branches would be listed three times.
