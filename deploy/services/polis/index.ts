// Written by `faber generate polis` (faber/CLAUDE.md) from polis/faber.yaml:
// don't edit it here. Change the descriptor or Faber's components, then
// run it again; `faber check` fails while it's out of date.
import { deployService } from '@aether-os/faber/components';

export const { url } = await deployService({
  service: 'polis',
  uses: [
    'ERASURE_LEDGER_ACCESS_KEY_ID',
    'ERASURE_LEDGER_BUCKET',
    'ERASURE_LEDGER_ENDPOINT',
    'ERASURE_LEDGER_PREFIX',
    'ERASURE_LEDGER_REGION',
    'ERASURE_LEDGER_SECRET_ACCESS_KEY',
    'PISTIS_ISSUER',
  ],
});
