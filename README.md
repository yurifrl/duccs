# DUCCS on Kubernetes

This chart runs one DUCCS workspace against an existing PostgreSQL database. A single
server owns the database session. Upgrades use `Recreate`, so expect a short interruption
while the old process releases the connection. Keep each release on its own database.

## Prepare the workspace

1. Create the release namespace and a dedicated PostgreSQL database. Its owner needs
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
| `DUCC_TOKEN` | Independent random access token of at least 32 characters. Keep it private. It authorizes initial setup. |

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

To source `DATABASE_URL` from a database operator, reference its Secret in the release
namespace. For example, [CloudNativePG](https://cloudnative-pg.io/docs/1.28/applications/)
generates `duccs-pg-app` for a cluster named `duccs-pg` when it manages the application
credentials. Supply these values with `--values` and keep the two DUCC keys in
`existingSecret`.

```yaml
database:
  existingSecret: duccs-pg-app
  key: uri
```

The chart imports only the specified connection URL. If `database.existingSecret`
is empty, it reads `DATABASE_URL` from the workspace Secret.

## Configure Google login

Create a Google OAuth web client and register the exact redirect URI
`<origin>/auth/callback`, for example `https://duccs.example.org/auth/callback`.

Leave `auth.existingSecret` empty to configure Google login in the browser on first
run. Open the configured origin and use the setup token from the workspace Secret.
Store Google application credentials only through the protected setup screen or
your cluster's secret manager. Sign in with an allowed Google account to verify access.

For managed login settings, set `auth.existingSecret` to an existing Secret containing
all three keys below. Kubernetes imports this Secret as environment variables, so
use a dedicated Secret with only the intended settings.

| Key | Value |
| --- | --- |
| `DUCC_GOOGLE_CLIENT_ID` | OAuth client ID for a web application. |
| `DUCC_GOOGLE_CLIENT_SECRET` | Matching OAuth client secret. |
| `DUCC_ALLOWED_EMAILS` | Comma-separated list of Google account email addresses allowed into this workspace. |

Restart the Deployment after changing Secret values. Kubernetes loads the environment
when each pod starts.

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
| `image.repository` | `ghcr.io/yurifrl/duccs` | Production image repository. |
| `image.tag`, `image.digest` | Choose one | Published tag or full `sha256:` digest. |
| `image.pullPolicy` | `IfNotPresent` | Kubernetes pull policy. |
| `imagePullSecrets` | `[]` | List of pull Secret references, for example `[{name: registry}]`. |
| `existingSecret` | `duccs` | Workspace Secret with the DUCC keys and, by default, the database URL. |
| `database.existingSecret` | Empty | Optional Secret containing the PostgreSQL URL. |
| `database.key` | `uri` | Connection URL key in the separate database Secret. |
| `auth.existingSecret` | Empty | Optional Google login Secret. |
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
