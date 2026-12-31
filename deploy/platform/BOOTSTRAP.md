<!-- Written by `faber generate` from every faber.yaml (../../faber/CLAUDE.md): don't edit it here. -->

# Bootstrapping OpenBao

Once per environment, on the **docker** target, between the platform's first `pulumi up` (OpenBao running, sealed) and the services' first deployment. Faber runs none of these steps, and no value below ever passes through Faber, the repository, Pulumi's config or a chat.

Every command runs `bao` inside OpenBao's container: `docker exec -it aether-openbao bao …` (with `-e BAO_ADDR=http://127.0.0.1:8200` if it isn't set there).

1. **Initialize** it, and keep the unseal keys and the root token offline, split between people:

   ```bash
   docker exec -it aether-openbao bao operator init
   ```

2. **Unseal** it with the threshold of keys (again after every restart: OpenBao starts sealed):

   ```bash
   docker exec -it aether-openbao bao operator unseal   # once per key
   ```

3. **Enable the KV engine** the services read from, as the root token (`bao login`):

   ```bash
   docker exec -it aether-openbao bao secrets enable -path=secret kv-v2
   ```

4. **Give the person who deploys a token** that reads the platform's secrets (Pulumi reads them with it, from `BAO_TOKEN`, and keeps them encrypted in its state):

   ```bash
   echo 'path "secret/data/platform/*" { capabilities = ["read"] }' | docker exec -i aether-openbao bao policy write deployer -
   docker exec -it aether-openbao bao token create -policy=deployer -period=24h
   ```

   Then **a policy and a token for each service that loads secrets** (Proposal): its policy reads only its own paths, and its token (periodic: the service renews it) goes into OpenBao at `platform/services/<service>/openbao-token`, the one value Pulumi gives the service (`OPENBAO_TOKEN`); it loads the rest itself when it starts (Krepis's `loadOwnSecrets`):

   ```bash
   printf 'path "secret/data/platform/pistis-clients/agora" { capabilities = ["read"] }' | docker exec -i aether-openbao bao policy write agora -
   docker exec -i aether-openbao bao token create -policy=agora -period=768h -field=token | docker exec -i aether-openbao bao kv put secret/platform/services/agora/openbao-token value=-
   printf 'path "secret/data/platform/pistis-clients/archeion" { capabilities = ["read"] }' | docker exec -i aether-openbao bao policy write archeion -
   docker exec -i aether-openbao bao token create -policy=archeion -period=768h -field=token | docker exec -i aether-openbao bao kv put secret/platform/services/archeion/openbao-token value=-
   printf 'path "secret/data/platform/pistis-clients/episteme" { capabilities = ["read"] }' | docker exec -i aether-openbao bao policy write episteme -
   docker exec -i aether-openbao bao token create -policy=episteme -period=768h -field=token | docker exec -i aether-openbao bao kv put secret/platform/services/episteme/openbao-token value=-
   printf 'path "secret/data/platform/pistis-clients/ergon" { capabilities = ["read"] }' | docker exec -i aether-openbao bao policy write ergon -
   docker exec -i aether-openbao bao token create -policy=ergon -period=768h -field=token | docker exec -i aether-openbao bao kv put secret/platform/services/ergon/openbao-token value=-
   printf 'path "secret/data/platform/pistis-clients/hephaestus" { capabilities = ["read"] }' | docker exec -i aether-openbao bao policy write hephaestus -
   docker exec -i aether-openbao bao token create -policy=hephaestus -period=768h -field=token | docker exec -i aether-openbao bao kv put secret/platform/services/hephaestus/openbao-token value=-
   printf 'path "secret/data/platform/pistis-clients/initium" { capabilities = ["read"] }' | docker exec -i aether-openbao bao policy write initium -
   docker exec -i aether-openbao bao token create -policy=initium -period=768h -field=token | docker exec -i aether-openbao bao kv put secret/platform/services/initium/openbao-token value=-
   printf 'path "secret/data/platform/pistis-clients/kairos" { capabilities = ["read"] }' | docker exec -i aether-openbao bao policy write kairos -
   docker exec -i aether-openbao bao token create -policy=kairos -period=768h -field=token | docker exec -i aether-openbao bao kv put secret/platform/services/kairos/openbao-token value=-
   printf 'path "secret/data/platform/pistis-clients/kerykes" { capabilities = ["read"] }\npath "secret/data/platform/services/kerykes/fcm-service-account" { capabilities = ["read"] }\npath "secret/data/platform/services/kerykes/smtp-url" { capabilities = ["read"] }' | docker exec -i aether-openbao bao policy write kerykes -
   docker exec -i aether-openbao bao token create -policy=kerykes -period=768h -field=token | docker exec -i aether-openbao bao kv put secret/platform/services/kerykes/openbao-token value=-
   printf 'path "secret/data/platform/pistis-clients/kriterion" { capabilities = ["read"] }' | docker exec -i aether-openbao bao policy write kriterion -
   docker exec -i aether-openbao bao token create -policy=kriterion -period=768h -field=token | docker exec -i aether-openbao bao kv put secret/platform/services/kriterion/openbao-token value=-
   printf 'path "secret/data/platform/pistis-clients/loculus" { capabilities = ["read"] }\npath "secret/data/platform/services/loculus/s3-secret-access-key" { capabilities = ["read"] }' | docker exec -i aether-openbao bao policy write loculus -
   docker exec -i aether-openbao bao token create -policy=loculus -period=768h -field=token | docker exec -i aether-openbao bao kv put secret/platform/services/loculus/openbao-token value=-
   printf 'path "secret/data/platform/pistis-clients/mnemon" { capabilities = ["read"] }' | docker exec -i aether-openbao bao policy write mnemon -
   docker exec -i aether-openbao bao token create -policy=mnemon -period=768h -field=token | docker exec -i aether-openbao bao kv put secret/platform/services/mnemon/openbao-token value=-
   printf 'path "secret/data/platform/backups/ledger-secret-access-key" { capabilities = ["read"] }\npath "secret/data/platform/pistis-clients/agora" { capabilities = ["read"] }\npath "secret/data/platform/pistis-clients/archeion" { capabilities = ["read"] }\npath "secret/data/platform/pistis-clients/echo" { capabilities = ["read"] }\npath "secret/data/platform/pistis-clients/episteme" { capabilities = ["read"] }\npath "secret/data/platform/pistis-clients/ergon" { capabilities = ["read"] }\npath "secret/data/platform/pistis-clients/hephaestus" { capabilities = ["read"] }\npath "secret/data/platform/pistis-clients/initium" { capabilities = ["read"] }\npath "secret/data/platform/pistis-clients/kairos" { capabilities = ["read"] }\npath "secret/data/platform/pistis-clients/kerykes" { capabilities = ["read"] }\npath "secret/data/platform/pistis-clients/kriterion" { capabilities = ["read"] }\npath "secret/data/platform/pistis-clients/loculus" { capabilities = ["read"] }\npath "secret/data/platform/pistis-clients/mnemon" { capabilities = ["read"] }\npath "secret/data/platform/pistis-clients/opa" { capabilities = ["read"] }\npath "secret/data/platform/pistis-clients/polis" { capabilities = ["read"] }\npath "secret/data/platform/pistis-clients/proxenos" { capabilities = ["read"] }\npath "secret/data/platform/pistis-clients/pylon" { capabilities = ["read"] }\npath "secret/data/platform/pistis-clients/seshat" { capabilities = ["read"] }\npath "secret/data/platform/pistis-clients/synaxis" { capabilities = ["read"] }\npath "secret/data/platform/pistis-clients/themis" { capabilities = ["read"] }\npath "secret/data/platform/services/pistis/mfa-encryption-keys" { capabilities = ["read"] }\npath "secret/data/platform/services/pistis/pistis-cookie-keys" { capabilities = ["read"] }\npath "secret/data/platform/services/pistis/pistis-signing-keys" { capabilities = ["read"] }\npath "secret/data/platform/services/pistis/root-account-password" { capabilities = ["read"] }\npath "secret/data/platform/services/pistis/smtp-url" { capabilities = ["read"] }' | docker exec -i aether-openbao bao policy write pistis -
   docker exec -i aether-openbao bao token create -policy=pistis -period=768h -field=token | docker exec -i aether-openbao bao kv put secret/platform/services/pistis/openbao-token value=-
   printf 'path "secret/data/platform/backups/ledger-secret-access-key" { capabilities = ["read"] }\npath "secret/data/platform/pistis-clients/polis" { capabilities = ["read"] }' | docker exec -i aether-openbao bao policy write polis -
   docker exec -i aether-openbao bao token create -policy=polis -period=768h -field=token | docker exec -i aether-openbao bao kv put secret/platform/services/polis/openbao-token value=-
   printf 'path "secret/data/platform/pistis-clients/proxenos" { capabilities = ["read"] }' | docker exec -i aether-openbao bao policy write proxenos -
   docker exec -i aether-openbao bao token create -policy=proxenos -period=768h -field=token | docker exec -i aether-openbao bao kv put secret/platform/services/proxenos/openbao-token value=-
   printf 'path "secret/data/platform/pistis-clients/pylon" { capabilities = ["read"] }' | docker exec -i aether-openbao bao policy write pylon -
   docker exec -i aether-openbao bao token create -policy=pylon -period=768h -field=token | docker exec -i aether-openbao bao kv put secret/platform/services/pylon/openbao-token value=-
   printf 'path "secret/data/platform/pistis-clients/seshat" { capabilities = ["read"] }' | docker exec -i aether-openbao bao policy write seshat -
   docker exec -i aether-openbao bao token create -policy=seshat -period=768h -field=token | docker exec -i aether-openbao bao kv put secret/platform/services/seshat/openbao-token value=-
   printf 'path "secret/data/platform/livekit/api-secret" { capabilities = ["read"] }\npath "secret/data/platform/pistis-clients/synaxis" { capabilities = ["read"] }' | docker exec -i aether-openbao bao policy write synaxis -
   docker exec -i aether-openbao bao token create -policy=synaxis -period=768h -field=token | docker exec -i aether-openbao bao kv put secret/platform/services/synaxis/openbao-token value=-
   printf 'path "secret/data/platform/pistis-clients/themis" { capabilities = ["read"] }' | docker exec -i aether-openbao bao policy write themis -
   docker exec -i aether-openbao bao token create -policy=themis -period=768h -field=token | docker exec -i aether-openbao bao kv put secret/platform/services/themis/openbao-token value=-
   ```

   hephaestus, proxenos, pylon also read and write tenants' secrets (Krepis's `SecretStore`, with the same token): add those paths to their policies, as their `CLAUDE.md` files name them (open question 1).

   With backups (`aether:backup`, RESTORE.md), **OpenBao's snapshots** sign in with a policy that may take only them:

   ```bash
   echo 'path "sys/storage/raft/snapshot" { capabilities = ["read"] }' | docker exec -i aether-openbao bao policy write openbao-snapshot -
   docker exec -i aether-openbao bao token create -policy=openbao-snapshot -period=768h -field=token | docker exec -i aether-openbao bao kv put secret/platform/backups/openbao-token value=-
   ```

   With backups, **the erasure ledger** (Proposal, `../../docs/backups.md`, Deletions): pistis and polis write each erasure to the bucket's `<prefix>erasures/`, so a restore re-applies them (RESTORE.md, step 2). Make them a key of their own at the storage provider, allowed only to write objects under `<bucket>/<prefix>erasures/` (never to read, list or delete: the backups stay out of their reach), set its id as `aether:backup.ledgerAccessKeyId` and its secret at `platform/backups/ledger-secret-access-key` (step 5; their policies above read it). Without it they keep no ledger.

5. **Load the secrets** the descriptors name, each under `value`:

   ```bash
   docker exec -it aether-openbao bao kv put secret/<path> value=-   # reads the value from stdin
   ```

   | Path | Service | Variable |
   |---|---|---|
   | `platform/backups/ledger-secret-access-key` | pistis, polis (the erasure ledger, with `aether:backup.ledgerAccessKeyId`) | `ERASURE_LEDGER_SECRET_ACCESS_KEY` |
   | `platform/backups/secret-access-key` | platform (backups, with aether:backup; a copy offline with the unseal keys) | `its secret key` |
   | `platform/livekit/api-secret` | platform (LiveKit) | `its API secret` |
   | `platform/livekit/api-secret` | synaxis | `LIVEKIT_API_SECRET` |
   | `platform/pistis-clients/agora` | agora | `PISTIS_CLIENT_SECRET` |
   | `platform/pistis-clients/archeion` | archeion | `PISTIS_CLIENT_SECRET` |
   | `platform/pistis-clients/echo` | echo | `PISTIS_CLIENT_SECRET` |
   | `platform/pistis-clients/episteme` | episteme | `PISTIS_CLIENT_SECRET` |
   | `platform/pistis-clients/ergon` | ergon | `PISTIS_CLIENT_SECRET` |
   | `platform/pistis-clients/hephaestus` | hephaestus | `PISTIS_CLIENT_SECRET` |
   | `platform/pistis-clients/initium` | initium | `PISTIS_CLIENT_SECRET` |
   | `platform/pistis-clients/kairos` | kairos | `PISTIS_CLIENT_SECRET` |
   | `platform/pistis-clients/kerykes` | kerykes | `PISTIS_CLIENT_SECRET` |
   | `platform/pistis-clients/kriterion` | kriterion | `PISTIS_CLIENT_SECRET` |
   | `platform/pistis-clients/loculus` | loculus | `PISTIS_CLIENT_SECRET` |
   | `platform/pistis-clients/mnemon` | mnemon | `PISTIS_CLIENT_SECRET` |
   | `platform/pistis-clients/opa` | platform (OPA) | `its Pistis client, `opa`` |
   | `platform/pistis-clients/polis` | polis | `PISTIS_CLIENT_SECRET` |
   | `platform/pistis-clients/proxenos` | proxenos | `PISTIS_CLIENT_SECRET` |
   | `platform/pistis-clients/pylon` | pylon | `PISTIS_CLIENT_SECRET` |
   | `platform/pistis-clients/seshat` | seshat | `PISTIS_CLIENT_SECRET` |
   | `platform/pistis-clients/synaxis` | synaxis | `PISTIS_CLIENT_SECRET` |
   | `platform/pistis-clients/themis` | themis | `PISTIS_CLIENT_SECRET` |
   | `platform/services/atlas/atlas-session-secret` | atlas | `ATLAS_SESSION_SECRET` |
   | `platform/services/echo/stt-api-key` | echo | `STT_API_KEY` |
   | `platform/services/iris/iris-session-secret` | iris | `IRIS_SESSION_SECRET` |
   | `platform/services/kerykes/fcm-service-account` | kerykes | `FCM_SERVICE_ACCOUNT` |
   | `platform/services/kerykes/smtp-url` | kerykes | `SMTP_URL` |
   | `platform/services/loculus/s3-secret-access-key` | loculus | `S3_SECRET_ACCESS_KEY` |
   | `platform/services/loculus/s3-secret-access-key` | platform (RustFS) | `its secret key` |
   | `platform/services/pistis/mfa-encryption-keys` | pistis | `MFA_ENCRYPTION_KEYS` |
   | `platform/services/pistis/pistis-cookie-keys` | pistis | `PISTIS_COOKIE_KEYS` |
   | `platform/services/pistis/pistis-signing-keys` | pistis | `PISTIS_SIGNING_KEYS` |
   | `platform/services/pistis/root-account-password` | pistis | `ROOT_ACCOUNT_PASSWORD` |
   | `platform/services/pistis/smtp-url` | pistis | `SMTP_URL` |

   Pistis reads every Pistis client’s secret too (`platform/pistis-clients/…`, in `PISTIS_CLIENTS`): make each at least 16 characters that are safe inside a JSON string, such as `openssl rand -hex 32`.

6. **Tell the platform**, and deploy it again: that also starts RustFS, for Loculus’s files and LiveKit, for Synaxis’s rooms (its media on the host’s ports 7881/tcp and 7882/udp: open them in the firewall) and the shared OPA, with TLS (`aether:tlsEmail`: its token URL must be https) and the backups, with `aether:backup` (RESTORE.md) (with `BAO_TOKEN` set to the token of step 4):

   ```bash
   pulumi config set aether:openbaoBootstrapped true && pulumi up   # in deploy/platform
   ```

7. **Revoke the root token** (`bao token revoke <root token>`) and keep an admin path for people, through their own sign-in.

8. **Deploy the services** in the order `faber list --order` prints, with `BAO_TOKEN` set to the token of step 4.

9. **Sign in with the root account** at `https://auth.<domain>/setup` (Pistis; login `root`, the password at `platform/services/pistis/root-account-password`), create your own account there, then **disable the root account** on the same page. Sign in with your own account and create your organization (`../../pistis/CLAUDE.md`, Root account). To get back in later, put a new password at that path and deploy Pistis again: that updates the root account and enables it.
