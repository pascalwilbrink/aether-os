// Written by `faber generate kairos` (faber/CLAUDE.md) from kairos/faber.yaml:
// don't edit it here. Change the descriptor or Faber's components, then
// run it again; `faber check` fails while it's out of date.
import { deployService } from '@aether-os/faber/components';

export const { url } = await deployService({
  service: 'kairos',
  uses: ['PISTIS_ISSUER'],
});
