// Written by `faber generate proxenos` (faber/CLAUDE.md) from proxenos/faber.yaml:
// don't edit it here. Change the descriptor or Faber's components, then
// run it again; `faber check` fails while it's out of date.
import { deployService } from '@aether-os/faber/components';

export const { url } = await deployService({
  service: 'proxenos',
  uses: ['OPENBAO_ADDR', 'OPENBAO_TOKEN', 'PISTIS_ISSUER'],
});
