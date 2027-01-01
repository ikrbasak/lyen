# One version for all packages, and a branch for each channel

All packages have the same version and are released together, also those that did not change. Users can then tell which ones belong together, and only that combination has been tested. The price is releases without a change, and a breaking change in a small package counts for all.

`alpha`, `beta` and `main` each release to their own channel, and a change moves through them in this order with merge commits. Changesets writes the versions, and a GitHub App commits them. Alpha and beta are published without an approval. A stable version has to wait in the staging area of npm for the owner, because it reaches everybody who runs an ordinary install. [`RELEASING.md`](../../RELEASING.md) describes the steps.

## Considered options

- **Versions worked out from the number of commits, and not saved in Git.** There are no conflicts between the channels, but Git does not say what was released.
- **Independent versions.** Fewer releases, but nobody can test all combinations.
- **Notes from the titles of pull requests.** No extra file, but titles are written for reviewers, and a change that moves through three branches would be listed three times.
