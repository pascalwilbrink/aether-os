import {
  createZodDto,
  zGetMyTaskFeedbackPath,
  zListTaskFeedbackPath,
  zListTaskFeedbackQuery,
  zTaskFeedback,
  zTaskFeedbackPage,
  zTaskFeedbackRequest,
} from '@hephaestus/core';

/** `:organizationId`, `:projectId` and `:taskId`. */
export class TaskFeedbackParams extends createZodDto(zGetMyTaskFeedbackPath) {}
export class ListTaskFeedbackParams extends createZodDto(
  zListTaskFeedbackPath,
) {}
export class ListTaskFeedbackQuery extends createZodDto(
  zListTaskFeedbackQuery,
) {}
export class TaskFeedbackRequest extends createZodDto(zTaskFeedbackRequest) {}
export class TaskFeedbackResponse extends createZodDto(zTaskFeedback) {}
export class TaskFeedbackPage extends createZodDto(zTaskFeedbackPage) {}
