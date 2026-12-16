import { BadRequestException, ConflictException } from '@nestjs/common';
import type {
  FestivalPublicationIssueDto,
  FestivalPublicationStep,
} from './dto/campaign-publication.dto';

export async function checkFestivalPublication(
  step: FestivalPublicationStep,
  operation: () => Promise<unknown> | unknown,
  issues?: FestivalPublicationIssueDto[],
) {
  try {
    await operation();
  } catch (error) {
    if (!issues || !(error instanceof BadRequestException || error instanceof ConflictException))
      throw error;
    const message = error.message;
    if (!issues.some((issue) => issue.step === step && issue.message === message))
      issues.push({ step, severity: 'BLOCKER', message });
  }
}
