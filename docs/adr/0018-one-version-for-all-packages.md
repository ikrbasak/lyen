# One version for all packages, and a branch for each channel

All packages have the same version and are released together, also those that did not change. Users can then tell which ones belong together, and only that combination has been tested. The price is releases without a change, and a breaking change in a small package counts for all.

`beta` and `main` each release to their own channel, and a change moves from one to the other with a merge commit. Changesets writes the versions. A GitHub App commits a stable one to `main`, and a beta is only a tag: as long as betas were committed too, each merge between the branches had conflicts in versions, changelogs and changesets, and most of the release scripts were there to settle them. A third channel, `alpha`, was removed for the same reason: it doubled the steps, and nobody needed it. Each version waits in the staging area of npm for the owner. npm scans it there, so all packages come out together, and no workflow can publish on its own. A second approval on GitHub makes the tag and the release, once the packages are live. [`RELEASING.md`](../../RELEASING.md) describes the steps.

## Considered options

- **Versions worked out from the number of commits, and not saved in Git.** Then Git does not say what was released. A tag does.
- **Betas without an approval, under a tag that nobody uses until npm has scanned them.** One click less, but a timer has to guess how long npm takes, and tags have to be moved afterwards.
- **Independent versions.** Fewer releases, but nobody can test all combinations.
- **Changelogs from the titles of pull requests.** No extra file, but titles are written for reviewers. They are enough for the notes of a release on GitHub, which GitHub writes itself. The changelogs of the packages come from changesets.
