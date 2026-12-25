import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';

import { Created, PlatformAccess, ZodSerializerDto } from '@loculus/core';

import {
  CreatedFileResponse,
  CreateFileRequest,
  FileDownload,
  FileResponse,
  FileUpload,
  OrganizationFileParams,
  OrganizationFilesParams,
} from './dto/file.dto.js';
import { FilesService } from './files.service.js';

/**
 * The organization's own files, outside any project (docs/files.md): only
 * platform services with `files:manage` keep them (Episteme's attachments),
 * and check who may read them themselves. Same lifecycle as a project's.
 */
@Controller('organizations/:organizationId/files')
export class OrganizationFilesController {
  constructor(private readonly files: FilesService) {}

  @Post()
  @Created(({ file }, path) => `${path}/${String((file as { id: string }).id)}`)
  @PlatformAccess('files:manage')
  @ZodSerializerDto(CreatedFileResponse)
  create(
    @Param() { organizationId }: OrganizationFilesParams,
    @Body() body: CreateFileRequest,
  ) {
    return this.files.create(organizationId, null, body);
  }

  @Get(':fileId')
  @PlatformAccess('files:manage')
  @ZodSerializerDto(FileResponse)
  get(@Param() { organizationId, fileId }: OrganizationFileParams) {
    return this.files.get(organizationId, null, fileId);
  }

  @Get(':fileId/upload')
  @PlatformAccess('files:manage')
  @ZodSerializerDto(FileUpload)
  upload(@Param() { organizationId, fileId }: OrganizationFileParams) {
    return this.files.upload(organizationId, null, fileId);
  }

  @Post(':fileId/complete')
  @HttpCode(HttpStatus.OK)
  @PlatformAccess('files:manage')
  @ZodSerializerDto(FileResponse)
  complete(@Param() { organizationId, fileId }: OrganizationFileParams) {
    return this.files.complete(organizationId, null, fileId);
  }

  @Get(':fileId/download')
  @PlatformAccess('files:manage')
  @ZodSerializerDto(FileDownload)
  download(@Param() { organizationId, fileId }: OrganizationFileParams) {
    return this.files.download(organizationId, null, fileId);
  }

  @Delete(':fileId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @PlatformAccess('files:manage')
  async delete(@Param() { organizationId, fileId }: OrganizationFileParams) {
    await this.files.delete(organizationId, null, fileId);
  }
}
