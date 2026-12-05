/**
 * `@aether-os/faber`: the command line (`createProgram`) and the descriptor
 * model it works on. The Pulumi components the generated programs import
 * (`AetherService`, `ServiceDatabase`, …; CLAUDE.md, Components and
 * targets) come with the roadmap's step 3.
 */
export { createProgram, FaberError, NotImplementedError } from './program.js';
export type { ProgramOptions } from './program.js';
export type { Prompts } from './prompts.js';
export {
  type Descriptor,
  DESCRIPTOR_FILE,
  readDescriptor,
  renderDescriptor,
  zDescriptor,
} from './descriptor.js';
export { checkDescriptor, type CheckResult } from './check.js';
export { deploymentOrder } from './order.js';
