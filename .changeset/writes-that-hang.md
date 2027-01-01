---
'@lyen/sandbox': patch
---

Writing a file in a Docker sandbox no longer hangs now and then until its time limit. Docker sometimes loses the end of the input, so a write is now done once all bytes have come.
