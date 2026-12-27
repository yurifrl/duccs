---
title: Local and production storage
date: 2026-12-27
description: Preserve local SQLite and move production persistence and file editing to PostgreSQL.
tags: [storage, pi-durable, files, postgres]
---

# Local and production storage

DUCC currently uses Pi Durable 1.8.0 with SQLite. Pi records, chat and versioned documents share duck.db with DUCC tables. Workspace edits use disk. Local stays the default. Production uses PostgreSQL for Pi, DUCC, and editor data. A new file lives in the database until the user explicitly saves it to disk locally. In production it stays in the database.

1. **Storage.** Add a PostgreSQL adapter in `packages/engine-pi`, preserve shared transactions and database ownership, and make core migrations portable. Start PostgreSQL with Compose.
2. **Production startup.** Select the backend in `packages/app`. Keep settings and user data off the host filesystem. Disable disk browsing, local tools, path watches, and file-backed extensions at the server boundary. Require a database URL and fail closed.
3. **Files.** Reuse the document store and editor. Give each database file a stable ID, a version, and channel links. Show Channel and Library tabs. Autosave with conflict checks. Local Save As asks for a path and keeps the draft if the write fails or is cancelled.
4. **Chat.** Keep existing local watches. Production adds file content only for explicit mentions of linked files. Autosaves never post cards or wake ducks.
5. **Deletion.** Keep files by default when deleting a channel. Offer a separate confirmation for files linked only there. Let users delete files directly from the library. Shared files survive channel deletion.
6. **Verification.** Test both databases, restart recovery, competing writes, stale or unauthorized mentions, and deletion. Rebuild the web app and capture real screens from both modes.

Keep live SQLite data separate from the PostgreSQL test database.

## Verification

- Ran PostgreSQL through Compose and exercised the Pi Durable adapter with recovery, transaction rollback, concurrent saves and database ownership checks.
- Launched the embedded production build against a temporary schema, checked the served release, restarted it and reopened a draft with an empty server home.
- Used Chrome with the local and production builds to verify draft creation, disk path selection, autosave, explicit mentions, editor tools and file retention on channel deletion.
- Recorded the operating instructions and boundaries in [Storage and Files](../../docs/storage.md).
