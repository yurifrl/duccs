# Deploy DUCC and set up Google sign-in

One production process owns a PostgreSQL database. A deployment is **one shared workspace**.
Allow only people you trust to read its channels and files, use the model accounts and
replace provider keys. Google authenticates the browser. The operator's CLI uses a separate
access token. The desktop app keeps its local launch flow.

## What to provision

- A dedicated PostgreSQL database. Give the application role permission to create tables
  and indexes in its schema. Connect directly or use session pooling so the database
  ownership lock stays on the same connection.
- An HTTPS origin such as `https://ducc.example.org`. Serve DUCC at the root. Forward
  the original Host and Origin, cookies, and WebSocket upgrades on `/ws`. Exclude query
  strings, request bodies, cookies and authorization headers from access logs. Keep
  the upstream service private and restrict ingress to your intended audience.
- A secret manager or Kubernetes Secret containing the three values below. Generate each
  random value independently. Save both securely before first boot.

| Setting | Use |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection URI, including the database name |
| `DUCC_SECRETS_KEY` | 32 random bytes written as 64 hexadecimal digits, for example from `openssl rand -hex 32`. Retain it separately from database backups. |
| `DUCC_TOKEN` | Installation and CLI credential, at least 32 random characters. A separate `openssl rand -hex 32` works. Anyone who holds this can access the workspace through the CLI. |

Use a private terminal when handling these values. Keep them out of chart values, URLs,
shell history, screenshots, chat and Git. Restrict read access to the Kubernetes Secrets.
A missing deployment key cannot be reconstructed from the database.

## Start the server

For a local trial, start [PostgreSQL with Compose](storage.md#start-postgresql-and-run-production)
and provide a persistent `DUCC_SECRETS_KEY` before launching the binary. An unproxied
loopback listener can use HTTP. Fix the port before registering a Google redirect.
A loopback launch without a configured `DUCC_TOKEN` prints a private setup URL. Open it
on the same machine. A server with a configured token prints only the origin.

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
to its GHCR address. The [chart](../charts/duccs/README.md) supports a second Secret for a
CloudNativePG-provided database URI.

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
workspace with a responding database. Both return plain status text. Neither checks
whether Google sign-in has been set up. If PostgreSQL drops the session holding the
workspace lock, DUCC exits with a failure status. Kubernetes can then restart it and
reopen the workspace from committed data. Use a process supervisor with restart on
failure when running the binary outside Kubernetes.

## Configure Google

1. In [Google Cloud](https://console.cloud.google.com/auth/clients), select the project
   for your installation. Configure the consent screen and audience. For an external
   app in testing, add everyone who should test it as a test user.
2. Create an OAuth client of type **Web application**. Open the DUCC origin and copy
   the **Authorized redirect URI** from the setup screen. Register that exact value,
   for example `https://ducc.example.org/auth/callback`. Match scheme, host, port and
   path exactly. Use no trailing slash. DUCC requests only `openid email`.
3. In DUCC, enter `DUCC_TOKEN` as the **Setup code**, the Google client ID and client
   secret, and the exact allowed email addresses separated by commas or newlines.
   Include your own Google account. Domains and wildcards are rejected.
4. Choose **Continue to Google** and sign in with an allowed account. The workspace
   opens only after DUCC verifies the signed Google identity. A denied account,
   cancellation or failed callback leaves setup available. Reopen the root URL to retry.
5. Open **Settings → Google account** to check the account. **Sign out** closes its
   active browser sockets. Reloading the page should show **Sign in with Google**.
   Configure LLM credentials separately under [Providers and API keys](storage.md#provider-api-keys).

The initial form is available before sign-in. The server checks the operator code before
staging credentials and keeps the workspace closed to unauthenticated browsers.
A setup attempt expires in ten minutes. Only the first successful allowed callback can
save the encrypted configuration in `ducc_sign_in`. The database protects this rule even
if two browsers submit at once. Google access and refresh tokens are discarded.
Browser sessions last up to 12 hours and end on sign-out or process restart. A session
uses an HttpOnly, SameSite=Lax cookie, Secure on HTTPS, paired with an in-memory socket
token. The callback verifies state, PKCE, nonce, issuer, audience, signature, expiration
and verified email. See Google's [web server flow](https://developers.google.com/identity/protocols/oauth2/web-server)
and [OpenID Connect documentation](https://developers.google.com/identity/openid-connect/openid-connect).

### Configure sign-in before boot or change access

Provide **all three** variables via the server environment or a separate Kubernetes Secret
referenced by `auth.existingSecret`. Keep this Secret limited to these names.

| Variable | Value |
| --- | --- |
| `DUCC_GOOGLE_CLIENT_ID` | Google web client ID ending in `.apps.googleusercontent.com` |
| `DUCC_GOOGLE_CLIENT_SECRET` | Matching web client secret |
| `DUCC_ALLOWED_EMAILS` | Comma-separated list of exact Google addresses |

Restart the server after changing the Secret. A complete environment configuration takes
precedence over the saved one and disables the installer. An incomplete configuration
stops startup. Removing the override restores the encrypted setup configuration if it
exists. Keep the override in place when it revokes an old login, or that login may become
eligible again. Replace a compromised Google secret at Google as well.

To reset an installation managed through the setup screen, restrict ingress, stop the
server, back up the database and deployment key, and have the database administrator
remove **only** the `google` row from `ducc_sign_in`. Remove any Google environment
override, start the server, repeat setup and verify the allowlist before restoring access.
This leaves provider credentials and workspace content intact. To replace the deployment
key, first remove saved provider keys through Settings and reset stored Google configuration
while the old key still works. Retain old keys for old backups.

### CLI and explicit token access

For administrative use, set `DUCC_URL` to the origin, inject `DUCC_TOKEN` separately and
run `bun run cli get ducks`. Never distribute the operator token to ordinary Google users.
Rotating `DUCC_TOKEN` requires restarting the server and updating CLI clients.

`DUCC_AUTH_MODE` defaults to `auto`. A server with a deployment key and no configured
Google client opens first-run setup. An unconfigured loopback binary without a key can
still use an ephemeral launch token. An external origin without a key must have Google
preconfigured or explicitly opt into `DUCC_AUTH_MODE=token`. That opt-in enables the
legacy browser token screen. It cannot override saved Google login. Use HTTPS for all
remote modes. See [Storage and Files](storage.md) for desktop differences and smoke tests.
