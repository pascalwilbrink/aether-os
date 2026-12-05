import { startTelemetry } from '@aether-os/krepis/otel';
import { loadOwnSecrets } from '@aether-os/krepis/startup';

// First, and awaited: OpenTelemetry patches only what's imported after it
// (../../CLAUDE.md, Observability). Without OTEL_EXPORTER_OTLP_ENDPOINT it
// starts nothing.
await startTelemetry({ serviceName: 'hephaestus' });
// Then its own secrets from OpenBao (OPENBAO_SECRETS; none set locally),
// before its configuration is validated (docs/engineering.md).
await loadOwnSecrets();
await import('./server.js');
