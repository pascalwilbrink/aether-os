// Written by `faber generate episteme` (faber/CLAUDE.md) from episteme/faber.yaml:
// don't edit it here. Change the descriptor or Faber's components, then
// run it again; `faber check` fails while it's out of date.
import { deployService } from '@aether-os/faber/components';

export const { url } = await deployService({
  service: 'episteme',
  uses: ['PISTIS_ISSUER'],
});
