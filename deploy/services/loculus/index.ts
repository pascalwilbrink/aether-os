// Written by `faber generate loculus` (faber/CLAUDE.md) from loculus/faber.yaml:
// don't edit it here. Change the descriptor or Faber's components, then
// run it again; `faber check` fails while it's out of date.
import { deployService } from '@aether-os/faber/components';

export const { url } = await deployService({
  service: 'loculus',
  uses: ['PISTIS_ISSUER', 'S3_ENDPOINT', 'S3_PUBLIC_ENDPOINT'],
});
