# DUCCS on Kubernetes

This chart runs one DUCCS workspace against an existing PostgreSQL database. A single
server owns the database session. Upgrades use `Recreate`, so expect a short interruption
while the old process releases the connection. Keep each release on its own database.

## Prepare the workspace

1. Create the release namespace and a database on your existing PostgreSQL service. Its owner needs
   permission to create tables and indexes. Back up the database before upgrading.
2. Use your secret manager to provision the Secret named by `existingSecret` in that
   namespace. The chart accepts Secret references only.
3. Choose the HTTPS origin that browsers will use. Terminate TLS at a trusted proxy
   that preserves the host, origin and WebSocket upgrade. By default the Service is
   internal to the cluster and listens on port 3000.
4. Set `DUCCS_TAG` to a published full Git commit SHA or release tag. For a digest,
   replace the tag flag below with `--set-string image.digest="$DUCCS_DIGEST"`.

| Workspace Secret key | Value |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection URL. Omit this key when using a separate database Secret. |
| `DUCC_SECRETS_KEY` | 32 random bytes encoded as 64 hexadecimal characters. Preserve the key with your backups so stored credentials remain readable. |
| `DUCC_TOKEN` | Independent random access token of at least 32 characters. The operator uses it for browser sign-in and CLI access. |

Run from the repository root after provisioning the namespace and Secrets. Replace
the example origin with your own.

```sh
helm upgrade --install duccs ./charts/duccs \
  --namespace duccs \
  --set-string origin=https://duccs.example.org \
  --set-string image.tag="$DUCCS_TAG" \
  --wait
```

## Use a separate database Secret

Place the URI for the workspace database in a Secret in the release namespace.
The database can live on a shared PostgreSQL cluster. Use a separate login and
database for DUCC. The chart only reads the specified key. It does not create
a database server.

```yaml
database:
  existingSecret: duccs-shared-db
  key: uri
```

If `database.existingSecret` is empty, DUCC reads `DATABASE_URL` from the workspace
Secret. To move an existing workspace, set `suspended: true` and wait until the
old pod exits. Copy and verify the database, including its identity sequences.
Preserve both DUCC keys. Update the database Secret reference and set
`suspended: false` to resume the single writer.

## Configure access

Sign in with `DUCC_TOKEN`. The operator can add a username and password or
enable Google under **Settings → Account**. Google starts disabled. To manage
additional methods through the environment, reference a dedicated Secret in
the release namespace. Kubernetes imports each key as an environment variable.

```yaml
auth:
  existingSecret: duccs-login
```

| Secret key | Purpose |
| --- | --- |
| `DUCC_USERNAME`, `DUCC_PASSWORD` | Optional account. Provide both. The password must contain 15–256 characters. |
| `DUCC_GOOGLE_ENABLED` | Set to `true` to enable the Google client below, `false` to force Google off. Omit to allow in-app configuration. |
| `DUCC_GOOGLE_CLIENT_ID`, `DUCC_GOOGLE_CLIENT_SECRET` | Matching OAuth web client and secret. |
| `DUCC_ALLOWED_EMAILS` | Comma-separated list of exact Google accounts. |
| `DUCC_AUTH_MODE` | Set to `token` to disable both alternatives. Defaults to `auto`. |

Register the exact redirect URI `<origin>/auth/callback` with Google.
Restart the Deployment after changing Secret values. See the
[deployment guide](https://github.com/yurifrl/duccs/blob/main/docs/deployment.md)
for environment precedence, email verification and credential rotation.

## Route through a private Istio gateway

Use a cluster that serves `networking.istio.io/v1` VirtualServices. Select the gateway
that already terminates HTTPS for this hostname. The gateway and its network policy
determine who can reach the login page. Verify that the gateway is private before
enabling the route.

```yaml
origin: https://duccs.example.org
virtualService:
  enabled: true
  gateways:
    - ingress/private
```

Pass this file with `--values` and keep the image flag. The route uses the origin's
hostname and only the named gateways. It disables retries and retains Istio's
[default disabled request timeout](https://istio.io/latest/docs/tasks/traffic-management/request-timeouts/)
for long-lived WebSocket connections. Check any upstream proxy's idle timeout too.

## Values

| Setting | Default | Purpose |
| --- | --- | --- |
| `origin` | Required | Exact external HTTPS origin with no path or query. Optional port. |
| `suspended` | `false` | Stop the writer during a database transfer. |
| `image.repository` | `ghcr.io/yurifrl/duccs` | Production image repository. |
| `image.tag`, `image.digest` | Choose one | Published tag or full `sha256:` digest. |
| `image.pullPolicy` | `IfNotPresent` | Kubernetes pull policy. |
| `imagePullSecrets` | `[]` | List of pull Secret references, for example `[{name: registry}]`. |
| `existingSecret` | `duccs` | Workspace Secret with the DUCC keys and, by default, the database URL. |
| `database.existingSecret` | Empty | Optional Secret containing the PostgreSQL URL. |
| `database.key` | `uri` | Connection URL key in the separate database Secret. |
| `auth.existingSecret` | Empty | Optional password and Google login Secret. |
| `virtualService.enabled` | `false` | Create an Istio route. |
| `virtualService.gateways` | `[]` | One or more explicit `namespace/name` entries when routing is enabled. |
| `clusterDomain` | `cluster.local` | Kubernetes DNS suffix for the Istio destination. |
| `resources` | 100m CPU and 256Mi memory requested, 1Gi memory limit | Container resources. |

## Verify locally

The pod runs as UID and GID 65532 with a read-only root filesystem. It needs no
persistent volume or Kubernetes API token. Startup and liveness probe `/healthz`.
Readiness probes `/readyz`. Both HTTP endpoints accept unauthenticated probes.

```sh
helm lint --strict charts/duccs --set origin=https://duccs.example.org --set image.tag=test
bun test charts/duccs/tests/render.test.ts
```

The render tests use Helm without connecting to a cluster. When `istioctl` is
installed they also validate the generated VirtualService.
