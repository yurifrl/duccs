---
title: Token login and shared PostgreSQL for DUCC
date: 2026-12-28
description: Keep the deployment token as the primary login, make secondary sign-ins optional, and move the existing workspace to the home cluster's PostgreSQL service.
tags: [ducc, authentication, postgres, gitops]
---

## Access

- Keep the DUCC_TOKEN deployment secret and use it for the default browser login and CLI. Local desktop access stays unchanged.
- Exchange browser credentials over the existing same-origin HTTP gateway. Store an opaque HttpOnly cookie and issue a separate session-bound socket credential. Revoke active connections on logout and credential changes.
- Allow the token holder to set or remove one password account, or override it with DUCC_USERNAME and DUCC_PASSWORD. Keep a salted Argon2id hash in PostgreSQL for the saved password.
- Keep Google off until explicitly enabled by the operator. Support environment-managed configuration and the verified Google callback in Settings. Never expose saved secrets or grant secondary logins control of the sign-in methods.
- Test failed logins, origin and session checks, concurrent settings changes, persistence, and the actual sign-in and Settings screens. Rebuild and check the running app.

## Shared database and rollout

- Use the home cluster's existing pg primary and its managed role and retained database declarations. Generate a separate DUCC credential with External Secrets. Keep the deployment token and encryption key unchanged.
- Wait for the writable primary when unavailable. Leave control plane and replica recovery to the cluster owner.
- Rehearse the PostgreSQL 18 to 16 transfer into an empty database, quiesce the DUCC writer and copy in a transaction. Compare table counts, row digests and identity sequence state before cutover.
- Deploy the verified image through GitOps, check sign-in, readiness and persistence on the protected address, then retire the dedicated database while retaining a rollback copy.

## Release evidence

- The local desktop and production apps served the authentication bundle. The production process on port 3000 was rebuilt again for the first-connection fix. Local production retained its original workspace, operator token and encryption key. The upgrade check opens a version-1 workspace twice and verifies an existing draft.
- The isolated release starts from published main. It includes the login, first-connection, chart, verification and guide edits. The local main checkout has an additional fix for the delivery-decision schema introduced by a separate unpublished channel change.
- The full release suite passed 1,615 tests on v0.2.0 and 1,616 on v0.2.1. The 4 opt-in tests for the OS keychain and external model services were skipped. Package type checks, 27 Helm render tests and the compiled production smoke test passed.
- Version `v0.2.0` was built by [GitHub Actions](https://github.com/yurifrl/duccs/actions/runs/52310907516). The pinned chart is `charts/duccs/0.2.0`. The published Linux image restored the password login after a lost database session. Chrome verified token-first access, credential management, sign-out, a password login and the environment overrides.
- The rehearsal restored and compared all eight original tables and the delivery sequence in a transaction. It rolled back and confirmed that the new database was empty.

## Cutover checks

1. Check that the shared primary is writable, the read-write service points to that primary, and the application role can sign in from the release namespace. Leave failover and replica recovery to the cluster owner.
2. Use the Helm suspension setting. Check the deployed replica count and the original application connection count before the final export.
3. Require a fresh, empty target with the correct owner. Transfer the complete schema using the source version of pg_dump. Omit owner and grant statements. PostgreSQL 16 lacks the version 18 dump header's transaction_timeout setting, so remove only that header statement before the first COPY.
4. Verify counts, order-independent row digests and the sequence within the restore transaction. Commit only a verified copy. If the connection is interrupted at commit, inspect the target before retrying. Never write a second copy over existing rows.
5. After changing the writer, use the shared database as the source of truth. Preserve the original volume offline. Avoid switching back to it after new writes. Restore a current backup or transfer verified changes back before any reversal.
6. Verify the protected HTTPS route, browser sign-in and logout, the CLI and the database session. Retire the dedicated PostgreSQL instance through declarative hibernation.

## Completed cutover on 2026-12-28

- Provisioned a retained `duccs` database on the existing `pg` service. Its dedicated owner `duccs_app` has a five-connection limit. The app reads its URI from the `duccs-shared-db` Secret.
- Paused the old writer in home-systems commit `e43f39da`. With no clients left, copied and verified the eight original tables and the delivery sequence in a transaction. A second check after commit confirmed the same digests and sequence state. The source contained 23 records and 22 revisions.
- Resumed the application against shared PostgreSQL in `c1eae9c8`. The protected address opened in Chrome. Token sign-in, Settings, sign-out and CLI access worked. The new primary reported one DUCC session and one workspace advisory lock.
- Retired the original PostgreSQL service in `d29787e0`. CloudNativePG confirmed hibernation and the old server pod disappeared. Its 4 GiB volume remains bound. Argo CD reports the bootstrap resources as synced and suspended because this database is deliberately offline. The DUCC application is separate.
- A Chrome capture during connection exposed a local SQLite label before the first snapshot. Version [v0.2.1](https://github.com/yurifrl/duccs/actions/runs/52319656938) uses the verified session until the snapshot arrives and defers provider and settings reads until connected. The new regression test opens Settings before the socket and checks for a single pair of reads on connection, then another pair on re-entry.
- With temporary credentials on the isolated build, the token remained first on a phone-sized display. Password login and logout worked. Chrome showed both optional methods under environment control. The Google redirect used the configured callback. No real Google identity was used.

## Final verification

- Home-systems revision `2790b796` pins the [v0.2.1 image](https://github.com/yurifrl/duccs/actions/runs/52319656938) at `sha256:b02d88fc11aa7bfd6d568fb62fad640fead94e93a1b812ed69aef494c54f3230`. Source commit `482ea309ba1412767c373c57c3abc6a6f7bdb6bf` contains only the verified web patch above v0.2.0. The DUCC remote main remained at its previous revision to keep separate, unpublished work local.
- Both published Linux architectures were run with a read-only container filesystem and an isolated PostgreSQL test database. Each exited on loss of the database connection and accepted a UI-created password after restart. The password session had no controls for managing sign-in.
- The single-writer rollout had a service interruption while Kubernetes pulled the new image. Its final status was one ready replica, with the Argo CD application synced and healthy. The protected endpoint returned OK. Chrome on desktop and at 390 pixels verified token login, PostgreSQL on the first screen, both alternative logins unconfigured, and logout at [DUCC](https://duccs.syscd.space).
- The CLI listed eight ducks. The shared primary had a single active DUCC owner session and matching workspace lock, 23 records and 22 revisions. Two of three database instances were ready at handoff. The shared cluster’s replication and control plane remain with the cluster owner.
- For future upgrades, allow for image transfer time before declaring a readiness failure. Confirm the endpoint and deployment separately. A deployment status update lagged the ready pod during this release.

## 1Password web login

- Use the Login item `duccs` in the personal `Kubernetes` vault for [DUCC](https://duccs.syscd.space). The username and password stay in the built-in fields for browser autofill. Keep this secondary account separate from the operator token and database credentials.
- The DUCC bootstrap application reuses the home support chart and the existing `onepassword` ClusterSecretStore. Project only `username` and `password` to `DUCC_USERNAME` and `DUCC_PASSWORD` in `duccs-auth`. The Secret is managed by External Secrets.
- Before enabling the account, compare the projected fields to the Login in memory. Check the shared primary and the read-write endpoint. Leave shared infrastructure recovery to the owner.
- Reference `duccs-auth` through the chart's `auth.existingSecret`. Confirm Argo CD sync, one active writer, browser sign-in, session persistence after reload and logout. Verify the operator token remains primary and Google stays off.
- To rotate the password, edit the same Login, allow External Secrets to refresh the Secret, then restart DUCC through the GitOps deployment. The process reads environment variables at startup. Do not copy either value into chart values or a deployment plan.
- Completed on 2026-12-28. The home-systems commits are `d0cdb3c0` for the field mappings and `123b44af` for the deployment. Verified both synchronized fields in memory. The rendered application changed only by adding the Secret reference. Deployment generation 5 completed with one ready replica and Argo CD reported synced and healthy.
- A PostgreSQL outage and a delayed EndpointSlice update temporarily interrupted the website. The shared controller recovered independently. At 16:03 UTC the live HTTPS form accepted the 1Password credentials at phone width. The account opened the PostgreSQL workspace, had no sign-in administration controls, stayed connected after reload, and returned to the token login after sign-out. Google remained off.
