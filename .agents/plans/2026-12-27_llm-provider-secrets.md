---
title: LLM provider secrets
date: 2026-12-27
description: Save provider API keys through the existing Providers screen in local and production modes.
tags: [providers, secrets, postgres, pi-durable]
---

# LLM provider secrets

Use the existing SecretStore contract and Pi credential resolver. Keep one saved API key per provider for the workspace. A saved key takes precedence over a provider environment variable. Removal restores the environment fallback.

1. Keep local storage in the OS keychain. In production, encrypt each saved key with AES-256-GCM and bind it to the provider ID. Keep the independent deployment key outside PostgreSQL.
2. Give key edits a browser-only operation. Keep credentials out of settings, snapshots, logs and agent tools. Return only the provider's key status to the UI. Preserve production's environment-only mode for installations without saved keys.
3. Use the existing Settings and Providers views for adding, replacing and removing API keys. Explain storage, scope and fallback there. Ask before removal.
4. Verify both modes using generated test values. Check Pi credential resolution without external requests, restart recovery, incorrect deployment keys, isolation between providers, validation, failure handling and browser behavior.
5. Rebuild and verify the production server and desktop web bundle. Record operating instructions and capture screenshots from the running app.

## Bundled and personal ducks

- Verify the eight installed IDs against the shipped YAML definitions. Package those defaults independently of local install folders. Install on both new and existing databases and preserve local edits.
- Protect bundled duck definitions. Allow channel membership changes and customization through personal copies. Keep private memory separate.
- Use one validated import format across the panel and CLI. Let an authenticated CLI target a production origin with `DUCC_URL` and `DUCC_TOKEN` and inspect, describe and apply definitions with version checks.
- Test clean and upgraded databases, missing credentials, CLI round trips and browser imports against temporary workspaces. Verify the final live build.

## Verification record

- Read the installed SQLite definitions in read-only mode and applied the reconciliation function in memory. All eight IDs matched the shipped definitions. No alternate IDs were needed, and a second pass was empty.
- Used a clean PostgreSQL workspace and Chrome for create, YAML import, a protected copy, CLI apply and a CLI JSON export imported through the panel. The example in `examples/ducks/reviewer.yaml` is the tested definition.
- Used generated provider keys to verify browser upload, masked input, invalid file rejection, replacement, removal, provider selection, restart, error sanitization and isolation from settings, snapshots and browser storage.
- Verified the packaged desktop build and production executable, including a fresh empty server home. Rerun `bun run check:production` with the dedicated test database described in `docs/storage.md`.
- Keep live provider integration tests separate from local regression runs. They can use an inherited AIHub key to reach a live gateway. Unset provider variables and disable automatic environment-file loading for offline verification.
- Run the root test script with per-file isolation. Browser tests install separate DOMs and Tamagui holds its generated stylesheet for the life of the module. An unisolated mixed run can leave a new document using a previous test's stylesheet. Confirmed the same 37 targeted tests and the full workspace pass in isolation, and verified sidebar collapse and reopen in Chrome.
