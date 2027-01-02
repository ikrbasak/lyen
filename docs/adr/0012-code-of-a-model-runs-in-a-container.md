# Code of a model runs only in a container

`@lyen/sandbox` runs programs in Docker, without a network and without the environment of the app unless the user opens them. `node:vm` and worker threads are not used for this, not even as a fast option, because both share the process or its rights, and a name such as "sandbox" would promise what they do not hold. The folder on the same machine exists for trusted work, and is called `unsandboxed`, so nobody picks it by mistake.

The price is that Docker, or another backend that passes the cases of the package, is needed even for one line of Python.
