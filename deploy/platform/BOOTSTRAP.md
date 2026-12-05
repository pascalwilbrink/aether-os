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
   echo 'path "secret/data/platform/*" { capabilities = ["read"] }' | docker exec -it aether-openbao bao policy write deployer -
   docker exec -it aether-openbao bao token create -policy=deployer -period=24h
   ```

5. **Load the secrets** the descriptors name, each under `value`:

   ```bash
   docker exec -it aether-openbao bao kv put secret/<path> value=-   # reads the value from stdin
   ```

   | Path | Service | Variable |
   |---|---|---|
   | `platform/pistis-clients/agora` | agora | `PISTIS_CLIENT_SECRET` |
   | `platform/pistis-clients/episteme` | episteme | `PISTIS_CLIENT_SECRET` |
   | `platform/pistis-clients/ergon` | ergon | `PISTIS_CLIENT_SECRET` |
   | `platform/pistis-clients/hephaestus` | hephaestus | `PISTIS_CLIENT_SECRET` |
   | `platform/pistis-clients/kairos` | kairos | `PISTIS_CLIENT_SECRET` |
   | `platform/pistis-clients/kerykes` | kerykes | `PISTIS_CLIENT_SECRET` |
   | `platform/pistis-clients/loculus` | loculus | `PISTIS_CLIENT_SECRET` |
   | `platform/pistis-clients/opa` | platform (OPA) | `its Pistis client, `opa`` |
   | `platform/pistis-clients/proxenos` | proxenos | `PISTIS_CLIENT_SECRET` |
   | `platform/pistis-clients/pylon` | pylon | `PISTIS_CLIENT_SECRET` |
   | `platform/pistis-clients/seshat` | seshat | `PISTIS_CLIENT_SECRET` |
   | `platform/pistis-clients/themis` | themis | `PISTIS_CLIENT_SECRET` |
   | `platform/services/atlas/atlas-session-secret` | atlas | `ATLAS_SESSION_SECRET` |
   | `platform/services/hephaestus/openbao-token` | hephaestus | `OPENBAO_TOKEN` |
   | `platform/services/iris/iris-session-secret` | iris | `IRIS_SESSION_SECRET` |
   | `platform/services/kerykes/smtp-url` | kerykes | `SMTP_URL` |
   | `platform/services/loculus/s3-secret-access-key` | loculus | `S3_SECRET_ACCESS_KEY` |
   | `platform/services/loculus/s3-secret-access-key` | platform (RustFS) | `its secret key` |
   | `platform/services/pistis/pistis-cookie-keys` | pistis | `PISTIS_COOKIE_KEYS` |
   | `platform/services/pistis/pistis-signing-keys` | pistis | `PISTIS_SIGNING_KEYS` |
   | `platform/services/pistis/root-account-password` | pistis | `ROOT_ACCOUNT_PASSWORD` |
   | `platform/services/proxenos/openbao-token` | proxenos | `OPENBAO_TOKEN` |
   | `platform/services/pylon/openbao-token` | pylon | `OPENBAO_TOKEN` |

   Pistis reads every Pistis client’s secret too (`platform/pistis-clients/…`, in `PISTIS_CLIENTS`): make each at least 16 characters that are safe inside a JSON string, such as `openssl rand -hex 32`.

   A service that reads `OPENBAO_TOKEN` gets a token for its own policy, made with `bao token create -policy=<service> -period=768h` (open question 1 in `faber/CLAUDE.md`).

6. **Tell the platform**, and deploy it again: that also starts RustFS, for Loculus’s files and the shared OPA, with TLS (`aether:tlsEmail`: its token URL must be https) (with `BAO_TOKEN` set to the token of step 4):

   ```bash
   pulumi config set aether:openbaoBootstrapped true && pulumi up   # in deploy/platform
   ```

7. **Revoke the root token** (`bao token revoke <root token>`) and keep an admin path for people, through their own sign-in.

8. **Deploy the services** in the order `faber list --order` prints, with `BAO_TOKEN` set to the token of step 4.

9. **Sign in with the root account** at `https://auth.<domain>/setup` (Pistis; login `root`, the password at `platform/services/pistis/root-account-password`), create your own account there, then **disable the root account** on the same page. Sign in with your own account and create your organization (`../../pistis/CLAUDE.md`, Root account). To get back in later, put a new password at that path and deploy Pistis again: that updates the root account and enables it.
