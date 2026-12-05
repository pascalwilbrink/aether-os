// `@aether-os/krepis/startup`: what a service runs in `main.ts` before Nest
// boots, separate from the main entry point so it loads nothing of Nest.
export * from './load-own-secrets.js';
