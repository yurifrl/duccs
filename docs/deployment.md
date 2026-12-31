# Deploy DUCCS and configure sign-in

One production process owns a PostgreSQL database. A deployment is **one shared workspace**.
Allow only people you trust to read its channels and files, use the model accounts and
replace provider keys. The deployment token signs in the operator and authenticates the
CLI. A password account and Google sign-in are optional.

## What to provision

- A database for this workspace on an existing PostgreSQL service. Create a dedicated
  login role that owns just that database. It needs permission to create tables
  and indexes in its schema. Connect directly or use session pooling so the database
  ownership lock stays on the same connection.
- An HTTPS origin such as `https://ducc.example.org`. Serve DUCCS at the root. Forward
  the original Host and Origin, cookies, and WebSocket upgrades on `/ws`. Exclude query
  strings, request bodies, cookies and authorization headers from access logs. Keep
  the upstream service private and restrict ingress to your intended audience.
- A secret manager or Kubernetes Secret containing the three values below. Generate each
  random value independently. Save them securely before first boot.

| Setting | Use |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection URI, including the database name |
| `DUCC_SECRETS_KEY` | Encrypts the provider keys and Google client saved in the app. 32 random bytes written as 64 hexadecimal digits, for example from `openssl rand -hex 32`. Retain it separately from database backups. |
| `DUCC_TOKEN` | Operator sign-in and CLI credential. Required with `DUCC_ORIGIN`. Generate at least 32 random characters with no surrounding whitespace, for example with a second `openssl rand -hex 32`. |

Use a private terminal when handling these values. Keep them out of chart values, URLs,
shell history, screenshots, chat and Git. Restrict read access to the Kubernetes Secrets.
A missing deployment key cannot be reconstructed from the database.

## Start the server

For a local trial, start [PostgreSQL with Compose](storage.md#start-postgresql-and-run-production)
and provide a persistent `DUCC_SECRETS_KEY` before launching the binary. An unproxied
loopback listener can use HTTP. Fix the port before registering a Google redirect.
A loopback launch without a configured `DUCC_TOKEN` prints a private launch URL. Open it
on the same machine. A server with a configured token prints only the origin.

These variables set the listener. The container image and the Helm chart set host, port and mode.

| Variable | Behavior |
| --- | --- |
| `DUCC_ORIGIN` | Exact browser origin such as `https://ducc.example.org` when proxied. Required for a non-loopback listener. |
| `DUCC_HOST` | Listener host, default `127.0.0.1`. |
| `DUCC_PORT` | HTTP and WebSocket port, default `3000`. Use `0` to allocate a free port. |
| `DUCC_MODE` | Optional consistency check. The server accepts only `production`. |

For a container, inject the three secret variables through your runtime. Set
`DUCC_ORIGIN` to the exact public origin. The image listens on port 3000 as UID 65532.
No workspace mount is necessary. To build from a checkout and run behind a local TLS proxy,
export the variables in a private shell and run the following commands.

```sh
docker build --tag duccs:local .
docker run --rm --read-only --publish 127.0.0.1:3000:3000 \
  --env DUCC_ORIGIN --env DATABASE_URL --env DUCC_TOKEN --env DUCC_SECRETS_KEY duccs:local
```

Use a database host reachable from the container. The host machine's loopback address
inside the container points back to the container itself.

### Helm

The [image workflow](../.github/workflows/image.yml) publishes Linux amd64 and arm64
images to GHCR on main, version tags and manual runs. It uses the repository's
`GITHUB_TOKEN` with package write access. Pick a published commit tag or digest and
supply pull credentials for private packages. To deploy a fork, set `image.repository`
to its GHCR address. The chart never installs PostgreSQL. Its [README](../charts/duccs/README.md)
lists the values, including separate Secrets for the database URI and the sign-in variables.
Never include a password, client secret or database URI directly in chart values.

Create the namespace and provision the existing Secret there first. For example, with
a Secret named `duccs` and an existing private Istio gateway, use the following values.

```yaml
origin: https://ducc.example.org
existingSecret: duccs
image:
  repository: ghcr.io/yurifrl/duccs
  tag: "<published-commit>"
virtualService:
  enabled: true
  gateways:
    - istio-system/private
```

```sh
helm upgrade --install duccs ./charts/duccs --namespace duccs --values values.yaml --wait
```

Routing is off by default. Restrict the gateway's hosts, network and audience. If you use
another reverse proxy, route it to the ClusterIP service. Keep the single replica and
Recreate strategy. Check `/healthz` for HTTP liveness and `/readyz` for an attached
workspace with a responding database. Both return plain status text. If PostgreSQL drops the session holding the
workspace lock, DUCCS exits with a failure status. Kubernetes can then restart it and
reopen the workspace from committed data. Use a process supervisor with restart on
failure when running the binary outside Kubernetes.

## Sign in as the operator

Open the HTTPS origin and enter **Server access token** from `DUCC_TOKEN`. This is
the default even if an encryption key is present. A new workspace offers only this
method. Setup runs inside **Settings → Account** after token verification.

The token always works alongside secondary logins. Only the token holder can
change sign-in methods. Password and Google users share the same channels, files,
ducks and model accounts. They can manage provider keys. Give access accordingly.

The browser exchanges the credential for an HttpOnly cookie and a separate,
session-bound WebSocket credential. A session ends on sign-out, after 12 hours or
when the process restarts. Signing out closes sockets for that session. Replacing
or removing a password ends all password sessions. Removing Google ends all
Google sessions. The operator can stay signed in while making these changes.

For the CLI, set `DUCC_URL` to the origin and inject `DUCC_TOKEN` separately.
Try `bun run cli get ducks`. Never give the operator token to ordinary users.

## Add a username and password

For one shared password account, choose either of the following.

- In **Settings → Account**, choose **Set password**. Enter a username of 1–80
  characters and a password of 15–256 characters. Choose **Save password**. Use
  **Change password** or **Remove password** on the same screen. DUCCS stores a
  salted Argon2id hash in PostgreSQL. The password cannot be viewed again.
- Set both `DUCC_USERNAME` and `DUCC_PASSWORD` in the server environment and
  restart. An incomplete or invalid pair prevents startup. Choose a unique
  password different from the username, token and encryption key. The environment
  account takes precedence and makes these controls read-only. Removing both
  variables and restarting restores any previously saved account.

Sign out to test **Password**. **Token** remains the first choice. DUCCS limits
simultaneous password checks and failed attempts across the workspace. The token
still works if password attempts are throttled.

## Configure Google

Google is off on a new installation. To add it as a secondary sign-in method,
create an OAuth client of type **Web application** in
[Google Cloud](https://console.cloud.google.com/auth/clients). Configure the audience
and consent screen. Add your test users if the app is in testing. Register exactly
`<origin>/auth/callback`, for example `https://ducc.example.org/auth/callback`.

### Enable Google in Settings

With a persistent `DUCC_SECRETS_KEY`, sign in using the token and open
**Settings → Account → Set up Google**. Enter the client ID, client secret and
the exact allowed email addresses, including your own. Wildcards and domains are
rejected. Continue to Google and verify one allowed account in the same browser.

The setup attempt expires in ten minutes. DUCCS saves the encrypted client only
after a successful signed callback. Cancellation, a denied address or a failed
verification leaves sign-in unchanged. The first successful setup wins. Sign out
to test **Sign in with Google**. To replace the saved client or allowlist, use
**Remove Google** and complete setup again.

### Configure sign-in before boot or change access

Set the following four variables in the server environment to enable Google
without browser setup. Use a dedicated Secret referenced by `auth.existingSecret`
when deploying with Helm. Restart the server after changing its environment.

| Variable | Value |
| --- | --- |
| `DUCC_GOOGLE_ENABLED` | `true` for environment-managed Google login. |
| `DUCC_GOOGLE_CLIENT_ID` | OAuth web client ID ending in `.apps.googleusercontent.com`. |
| `DUCC_GOOGLE_CLIENT_SECRET` | Matching Google OAuth client secret. |
| `DUCC_ALLOWED_EMAILS` | Comma-separated list of exact Google addresses. |

With `DUCC_GOOGLE_ENABLED=true`, incomplete or invalid settings prevent startup.
With `false`, Google stays disabled even if the database contains an earlier setup.
Omit the flag to use Settings and any saved, verified client. Providing client
values without the flag never enables environment-managed login.

For a token-only deployment, set `DUCC_AUTH_MODE=token` and remove any environment
password pair or explicit Google enablement. This disables both secondary methods
without deleting saved credentials. The default `auto` allows optional methods.

## Recover or rotate credentials

- To replace the token, update `DUCC_TOKEN`, restart DUCCS and update CLI clients.
  A restart invalidates browser sessions. Never put a persistent token in a URL.
- For a forgotten password, sign in with the token and set a replacement or
  update the environment pair. Remove lost access from the Google allowlist too.
- Back up the database and keep its encryption key separately. Before rotating
  `DUCC_SECRETS_KEY`, remove saved provider keys and the saved Google client in
  Settings. Clear any overrides first so that the original saved entries are
  visible. Set the new key, restart and re-enter the credentials. Retain old
  keys for old backups. A saved password hash is independent of this key.
- To move an existing installation, stop its only writer before the final copy.
  The Helm chart supports `suspended: true` for this purpose. Copy the complete
  workspace database, including identity sequences. Verify row contents and
  sequence state before changing the connection URL. Preserve both DUCCS keys.
  Resume the writer and verify readiness, login and saved files before retiring
  the old database. Keep the source offline to prevent divergent writes.
