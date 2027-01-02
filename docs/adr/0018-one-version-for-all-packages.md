# One version for all packages, and a branch for each channel

All packages have the same version and are released together, also those that did not change. Users can then tell which ones belong together, and only that combination has been tested. The price is releases without a change, and a breaking change in a small package counts for all.

`beta` and `main` each release to their own channel, and a change moves from one to the other with a merge commit. Changesets writes the versions. A GitHub App commits a stable one to `main`. The commit of a beta is on no branch, and only its tag keeps it: as long as betas were committed to `beta`, each merge between the branches had conflicts in versions, changelogs and changesets, and most of the release scripts were there to settle them. A third channel, `alpha`, was removed for the same reason: it doubled the steps, and nobody needed it.

The tag comes first, and the packages are made from it, so that it shows exactly what is in them. The price is a tag without packages if the owner rejects a version. Each version waits in the staging area of npm for the owner. npm scans it there, so all packages come out together, and no workflow can publish on its own. [`RELEASING.md`](../../RELEASING.md) describes the steps.

## Considered options

- **Versions worked out from the number of commits, and not saved in Git.** Then Git does not say what was released. A tag does.
- **Betas without an approval, under a tag that nobody uses until npm has scanned them.** One click less, but a timer has to guess how long npm takes, and tags have to be moved afterwards.
- **Independent versions.** Fewer releases, but nobody can test all combinations.
- **Changelogs from the titles of pull requests.** No extra file, but titles are written for reviewers. They are enough for the notes of a release on GitHub, which GitHub writes itself. The changelogs of the packages come from changesets.
