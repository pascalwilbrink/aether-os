// Written by `faber generate agora` (faber/CLAUDE.md) from agora/faber.yaml:
// don't edit it here. Change the descriptor or Faber's components, then
// run it again; `faber check` fails while it's out of date.
import { deployService } from '@aether-os/faber/components';

export const { url } = await deployService({
  service: 'agora',
  uses: ['PISTIS_ISSUER'],
});
