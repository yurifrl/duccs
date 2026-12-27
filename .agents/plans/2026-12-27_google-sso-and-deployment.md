---
title: Production authentication and local Kubernetes deployment
date: 2026-12-27
description: Ship an installable DUCC image and chart, configure Google sign-in safely, and deploy on the private home cluster gateway.
tags: [ducc, deployment, authentication, kubernetes]
---

## Installation

- Keep the desktop and explicitly requested bearer-token deployments compatible. Default new keyed production installs to a setup screen. Require the installation token to stage changes and keep the workspace closed to the browser until a verified, allowed Google account completes sign-in.
- Accept a preconfigured OAuth web client and exact email allowlist via a Secret. Encrypt first-run configuration with the deployment key, separate from provider keys. Deny invalid or incomplete configurations. Document setup, recovery, and the trust boundary of a shared workspace.
- Reuse the existing embedded production host and wire handshake. Bind browser sockets to one HttpOnly cookie and a separate in-memory challenge, close live sockets on expiry or logout, and keep the operator CLI on its existing access token.

## Delivery and checks

- Publish the compiled production server and bundled ducks for Linux amd64 and arm64 via GitHub Actions. Supply a single-writer Helm chart with optional Istio routing and private image pulls.
- Follow the local Budget, Pitch and syscd-app GitOps patterns. Use a private gateway, persistent PostgreSQL, independently generated credentials and a pinned image. Keep credentials outside source control.
- Exercise setup failure, concurrent setup, successful verification, restart, socket isolation and revocation, and a closed workspace on the cluster. Confirm Argo CD health and capture real browser screenshots. Record any outstanding action that requires access to the OAuth project.
