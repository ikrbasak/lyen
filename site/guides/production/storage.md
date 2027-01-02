---
title: Storage
description: Keep runs, conversations and queues in SQLite, Postgres or Redis.
words: database, sqlite, postgres, redis, pgvector, vector database, store, persistence
---

Without a `store`, everything is in memory and gone when the process ends. That is fine to begin with, and for scripts.

| Part       | What is in it                          | SQLite | Postgres | Redis |
| ---------- | -------------------------------------- | ------ | -------- | ----- |
| `store`    | Runs, conversations, queues, schedules | yes    | yes      | yes   |
| `cache`    | Results of tools and answers of models | yes    | yes      | yes   |
| `events`   | Live text and stops between processes  | no     | yes      | yes   |
| `vectors`  | Search by meaning                      | yes    | pgvector | no    |
| `keywords` | Search by words                        | yes    | yes      | no    |
| `archive`  | The history of all runs                | yes    | yes      | no    |

**Which one?** SQLite for one machine. Postgres if you have it already, or if several machines work together. Redis if you have it and want it fast. You can mix them, such as the store in Postgres and the cache in Redis.

## SQLite

{{sqlite#@|loose}}

## Postgres

{{postgres#@|loose}}

## Redis

{{redis#@|loose}}

## Write your own

A backend is an object that fits a type: [`Store`](/lyen/reference/core/types/#store), [`Cache`](/lyen/reference/core/types/#cache), [`Events`](/lyen/reference/core/types/#events), [`Vectors`](/lyen/reference/core/types/#vectors) or [`Keywords`](/lyen/reference/core/types/#keywords).
