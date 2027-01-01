# Test against local servers that speak the real formats

No test calls a real provider. `tooling/providers` has local servers that speak the wire formats of the providers and refuse what the real ones refuse, and `tooling/scenarios` runs whole apps against them in processes that are killed and started again. So everybody can run all tests without keys or cost, and failures can be caused on purpose. Databases are the exception: the tests use real ones in Docker.

Such a server is only as right as the docs it was written from. Anything not yet tried against the real provider has to be called that.
