import { Injectable } from '@nestjs/common';
import { Cron, CronExpression, Timeout } from '@nestjs/schedule';
import { CampaignsService } from './campaigns.service';

@Injectable()
export class CampaignPublisher {
  constructor(private readonly campaigns: CampaignsService) {}

  @Timeout(0)
  async recover(): Promise<void> {
    await this.tick();
  }

  @Cron(CronExpression.EVERY_MINUTE, { waitForCompletion: true })
  async tick(): Promise<void> {
    await this.campaigns.advance();
  }
}
