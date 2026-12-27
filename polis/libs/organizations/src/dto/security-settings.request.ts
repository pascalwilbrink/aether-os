import { createZodDto, zSecuritySettings } from '@polis/core';

export class SecuritySettingsRequest extends createZodDto(zSecuritySettings) {}
