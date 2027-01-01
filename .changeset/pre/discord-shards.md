---
'@lyen/chat': minor
---

Bots on Discord can be in more than 2500 servers. By default there are as many connections as Discord says, and `shards` spreads them over processes. A bot that has few new connections left for the day waits, because Discord would take its token away.
