---
'@lyen/core': patch
---

The `time` of a saved run is now always when its status last changed, as documented. A queued run kept its old time when it began, was stopped, was answered, was interrupted by a message or got another try. So `prune` could remove a run that had only just been stopped.
