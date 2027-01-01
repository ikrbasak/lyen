# Core holds the types, and each backend is a package

The types of a store, cache, events, vectors and keywords are in `@lyen/core`, together with a version in memory. Every real backend, vendor and protocol is its own package that depends on core. Core itself has one dependency, which has only types, so it starts in milliseconds and nobody installs a database driver they do not use. The user creates the client and passes it in, so pools, credentials and closing stay in one place.

## Consequences

- A change of an adapter type touches core and all backends at once. The shared cases in `tooling/contract` hold them to the same rules.
- `@lyen/core` is a peer dependency of the others, so an app never has two copies.
- A type that core does not use itself, such as that of a sandbox, lives in the package that does.
