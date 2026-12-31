import { Module } from '@nestjs/common';

import { DatabaseModule } from '../../infrastructure/database/database.module';
import { AuditModule } from '../audit/audit.module';
import { AdminRoleManagementController } from './admin-role-management.controller';
import { UserManagementController } from './user-management.controller';
import { UserManagementService } from './user-management.service';

@Module({
  imports: [DatabaseModule, AuditModule],
  controllers: [UserManagementController, AdminRoleManagementController],
  providers: [UserManagementService],
})
export class UserManagementModule {}
