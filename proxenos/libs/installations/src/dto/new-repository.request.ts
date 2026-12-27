import { createZodDto, zNewRepositoryRequest } from '@proxenos/core';

export class NewRepositoryRequest extends createZodDto(zNewRepositoryRequest) {}
