// Written by `faber generate hephaestus` (faber/CLAUDE.md) from hephaestus/faber.yaml:
// don't edit it here. Change the descriptor or Faber's components, then
// run it again; `faber check` fails while it's out of date.
import { deployService } from '@aether-os/faber/components';

export const { url } = await deployService({
  service: 'hephaestus',
  uses: ['OPA_URL', 'OPENBAO_ADDR', 'OPENBAO_TOKEN', 'PISTIS_ISSUER'],
});
