// Written by `faber generate atlas` (faber/CLAUDE.md) from atlas/faber.yaml:
// don't edit it here. Change the descriptor or Faber's components, then
// run it again; `faber check` fails while it's out of date.
import { deployService } from '@aether-os/faber/components';

export const { url } = await deployService({
  service: 'atlas',
  uses: ['PISTIS_ISSUER'],
});
