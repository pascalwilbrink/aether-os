# Environment files

Every package's local `.env` is filled from one file at the root of the repository, `.env`, copied from `.env.example`:

```bash
cp .env.example .env          # once
pnpm env:sync                 # write every package's .env from it
pnpm env:sync --only polis,iris
```

## The root `.env`

- `NAME=value` is shared: every package whose schema declares `NAME` gets it (`RABBITMQ_URL`, `PISTIS_ISSUER`, the services' URLs, …).
- `POLIS__NAME=value` is for one package only, and wins over a shared `NAME`. The prefix is the package directory's name in capitals (`ui/iris` → `IRIS`), as in the all-in-one image (`KAIROS__PISTIS_CLIENT_SECRET`).
- A variable that's set nowhere is left out of the package's `.env`, so the service's own default applies.

## Schemas

What each package reads comes from a JSON schema:

| Package | Schema | Written |
|---|---|---|
| NestJS services | `libs/core/src/config/env.schema.json` | by `pnpm env:schemas`, from the built `zEnv` (`libs/core/src/config/env.ts`) and Krepis's runtime variables (`krepis/src/config/runtime-env.schema.json`: OpenTelemetry, logging, OpenBao). Never edit by hand: change `env.ts`, then `pnpm build && pnpm env:schemas`. |
| Iris, Atlas, Echo | `config/env.schema.json` | by hand: keep it in step with `lib/config.ts` (`config.py` for Echo) |

`env:sync` checks every value against its schema (types, enums, bounds, URLs), and that required variables are set. It refuses unknown `PREFIX__NAME` variables and variables no package reads (typos), and writes nothing while there's a problem.

## Safety

`env:sync` only replaces a `.env` it wrote itself (the first line says so). It skips one you wrote by hand. `--force` replaces it, keeping yours as `.env.bak`.

## Checks

`pnpm env:check` (also run in CI) runs the scripts' tests, checks that the generated schemas match the built services (`schemas.mjs --check`; services that aren't built are skipped), and checks that `.env.example` fills every package without a problem (`sync.mjs --check`).
