# Storage and Files

DUCC uses Pi Durable in both modes. Select the mode when you start the app.
Each database belongs to one DUCC core. Multiple windows can connect to that core.

| | Local | Production |
|---|---|---|
| Start | `bun run dev` or the desktop app | `./dist/ducc-production` |
| Pi records, messages, settings and drafts | SQLite in `duck.db`, with editable local settings in `settings.json` | PostgreSQL via `DATABASE_URL` |
| Files | Library drafts, plus files and folders you choose on disk | Library files in PostgreSQL |
| Sharing | Explicit mentions and configured watches on disk files | Explicit mentions of linked files |
| Provider keys | System key store or environment | Encrypted PostgreSQL storage or environment |
| Plugins | Bundled and locally installed | Modules compiled into the server |

The modes have separate data. Starting a production server leaves the desktop
database alone. Switching launchers does not copy conversations or drafts.

## Edit and share files

1. Open a channel and choose **Files → New file**. Enter a name such as
   `main.c`. The draft autosaves in the database. A competing save prompts
   you to compare changes, keeping your own edits available.
2. **Channel** shows the files linked here. **Library** lists files across
   channels, including unlinked drafts. Use **Link** to open the same file
   from another channel. Both links edit the same underlying file.
3. To share a file, type `@` and part of its name, select the file and send
   the message. **Ask in chat** also adds a reference for you to send.
   The editor flushes pending database edits first. The core checks channel
   membership and the file version before supplying text to a duck. An edit
   or unlink after posting cannot substitute newer text in a queued turn.
4. On local only, **Save as…** moves a draft to a new path in a linked
   workspace. Add a workspace from the dialog if needed. Existing files are
   protected. Unlink other channels before moving a shared draft. Canceling
   or failing to create the file keeps the draft. Once the move succeeds,
   edits use normal disk saves and the channel's watch settings.
5. **Unlink from channel** leaves the file in the library. **Delete from
   library…** asks before removing the file from every channel. Deleting a
   chat keeps its files by default. To remove files together with a chat,
   check the separate box and confirm. Only unshared files still at the
   reviewed versions qualify. The library remains accessible after the last
   channel is deleted.

Autosave never posts a change card or wakes ducks. Production has no directory
browser, filesystem watcher or file-change routine. File text is fetched for
a linked editor or a mentioned turn. Only metadata travels in the general
document stream. A mention can send text to the chosen model and its
conversation history. Deleting the file does not retract earlier messages.

## Start PostgreSQL and run production

Run these commands from the checkout after `bun install`. The example uses
a new Compose volume. Keep the generated password for future restarts of that
volume, or supply a stored password in `POSTGRES_PASSWORD` before starting.

```sh
export POSTGRES_PASSWORD="${POSTGRES_PASSWORD:-$(openssl rand -hex 24)}"
docker compose up -d --wait postgres
export DATABASE_URL="postgresql://ducc:${POSTGRES_PASSWORD}@127.0.0.1:${DUCC_POSTGRES_PORT:-55439}/ducc"
# To save provider keys in the panel, configure DUCC_SECRETS_KEY as described below.
bun run build:production
bun run production
```

Compose runs PostgreSQL 18 on loopback with a named volume. Set
`DUCC_POSTGRES_PORT` before starting Compose to change the host port. The
generated password is hexadecimal. URL-encode any reserved characters when
building a URL with a different password. Use `docker compose stop postgres`
to stop the service while retaining its volume.

The build embeds the verified web release and the shipped duck definitions. It compiles the plugins
that declare a `production` entry in their manifests. If the web release
has already been rebuilt, `bun run build:production --use-existing-web`
reuses it. Deploy the resulting executable for the target platform.
The server reads its environment and stores application state in PostgreSQL.
It needs no checkout, writable home, local settings, sidecar process or
plugin folders. No desktop lock or SQLite fallback is used.

### Server configuration

| Variable | Behavior |
|---|---|
| `DATABASE_URL` | Required PostgreSQL URL. Use a dedicated database whose owner can create the schema's tables and indexes. |
| `DUCC_MODE` | Optional consistency check. The server accepts `production`. Local commands use `local`. |
| `DUCC_HOST` | Listener host, default `127.0.0.1`. |
| `DUCC_PORT` | HTTP and WebSocket port, default `3000`. Use `0` to allocate a free port. |
| `DUCC_ORIGIN` | Exact browser origin such as `https://ducc.example.org` when proxied. Required for a non-loopback listener. |
| `DUCC_TOKEN` | Default browser login and operator CLI credential. Required with `DUCC_ORIGIN`. Use at least 32 random characters. |
| `DUCC_SECRETS_KEY` | Server-only encryption key. Required to save or reopen provider keys and Google settings saved in the app. Supply 32 random bytes as 64 hex characters. |

Sign in with the server token. For a loopback launch without a configured token,
open the private URL printed by DUCC. A configured token keeps the printed URL
free of credentials. Use **Settings → Account** to add a username and password
or opt in to Google sign-in. The password account stores a salted Argon2id hash.
For environment overrides, use `DUCC_USERNAME` and `DUCC_PASSWORD` together, or
set `DUCC_GOOGLE_ENABLED=true` and the Google client and email allowlist described
in the [deployment and authentication guide](deployment.md).

For remote access, terminate TLS at a trusted proxy, preserve the Host and Origin
headers and forward WebSocket upgrades. Keep the operator token private. A single
database on a shared PostgreSQL service is enough for one DUCC installation.

Local shell tools, folder publication, marketplace installs, local agent
discovery and host credential stores are unavailable. The browser's coding
tools can still compile, run and test supported source files.

## Provider API keys

1. Open **Settings → Providers and API keys** and select the provider.
2. Paste one key or choose **Load file** and select a text file containing only that key.
   The browser reads the file locally. Only **Save key** or **Replace key** sends the value.
3. **Key saved** confirms storage. The next turn for that provider uses the saved value.
   Saving does not contact the model service to check the account or balance.
4. **Remove key** asks for confirmation. The provider falls back to its environment
   variable if one is configured.

Local mode uses macOS Keychain, Windows Credential Manager or Linux Secret Service.
The key stays out of settings and the SQLite database. If the system key store is
unavailable, use the provider's environment variable.

Production shares one key per provider across the workspace. Anyone with workspace
access can use the configured providers and manage keys through the app. The UI and
API expose key status only. Use HTTPS for remote access. A standalone server can
omit `DUCC_SECRETS_KEY` when the database has no saved Google client or provider
keys. A token or password login does not require storing a Google client.

To enable saving, generate one independent encryption key for this database, for
example with `openssl rand -hex 32`. Store it in the deployment's secret manager
and inject the same value as `DUCC_SECRETS_KEY` on every server start. Keep it
out of client environments, duck files, access tokens, source control and database
backups. The server stores each key in `ducc_provider_secrets` as an AES-256-GCM
ciphertext with a fresh nonce and the provider ID as authenticated data.

Back up the encryption key separately. With saved keys present, the server refuses
to start with a missing or incorrect key or unreadable rows. Restore the matching
key and database together. Before rotating it, follow the [sign-in recovery
instructions](deployment.md#recover-or-rotate-credentials) for
both provider keys and the stored Google client. Retain old keys for old backups.

## Verify

Use a dedicated test database with permission to create and drop temporary
schemas. Run the checks sequentially because one core owns the database lock.
The first command exercises Pi durability, recovery, concurrent saves, chat
delivery and file lifetimes. The second launches the built server twice with
an empty home, checks the embedded release and bundled ducks, then disconnects
its uniquely named test session. It expects the process to exit and reopens a
draft and an encrypted test key after restart. It makes no paid provider calls.

```sh
docker compose exec -T postgres createdb -U ducc ducc_test  # once
export DUCC_TEST_POSTGRES_URL="${DATABASE_URL%/*}/ducc_test"
bun test packages/engine-pi/src/postgres.test.ts packages/app/src/production-core.test.ts packages/app/src/production.test.ts packages/app/src/postgres-secrets.test.ts packages/app/src/google-identity.test.ts packages/app/src/web-access.test.ts packages/app/src/password-login.test.ts
bun run check:production
```

This example assumes the Compose URL above. The test fixtures remove their own
schemas and leave the test database available for the next run.
