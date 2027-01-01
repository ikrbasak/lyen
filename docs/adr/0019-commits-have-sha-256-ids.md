# The repository uses SHA-256

The repository was created with the SHA-256 format of Git, because SHA-1 is no longer safe against collisions, and the format cannot be changed once a repository exists. Commit ids are 64 characters long. Tools that expect 40, or that bring an old version of Git, fail in ways that are hard to read, so no script may assume a length.
