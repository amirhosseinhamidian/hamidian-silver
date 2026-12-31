import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';

import { configureApiRouting } from '../src/app.setup';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';
import { PrismaService } from '../src/infrastructure/database/prisma.service';
import { AuditTrailInterceptor } from '../src/modules/audit/audit.interceptor';
import { AuditService } from '../src/modules/audit/audit.service';
import { AuthService } from '../src/modules/auth/auth.service';
import { AuthenticationGuard } from '../src/modules/auth/authentication.guard';
import { OtpService } from '../src/modules/auth/otp.service';
import { PermissionsGuard } from '../src/modules/authorization/permissions.guard';
import { ProfileController } from '../src/modules/profile/profile.controller';
import { ProfileService } from '../src/modules/profile/profile.service';
import { UserManagementController } from '../src/modules/user-management/user-management.controller';
import { UserManagementService } from '../src/modules/user-management/user-management.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

it('edits and audits only profile names, including retries, concurrent edits and audit failure', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  const module = await Test.createTestingModule({
    controllers: [UserManagementController, ProfileController],
    providers: [
      { provide: PrismaService, useValue: db },
      { provide: ConfigService, useValue: new ConfigService({ AUTH_SESSION_TTL_DAYS: 1 }) },
      { provide: OtpService, useValue: {} },
      AuthService,
      AuditService,
      ProfileService,
      UserManagementService,
      { provide: APP_GUARD, useClass: AuthenticationGuard },
      { provide: APP_GUARD, useClass: PermissionsGuard },
      { provide: APP_INTERCEPTOR, useClass: AuditTrailInterceptor },
    ],
  }).compile();
  const app = module.createNestApplication();
  try {
    configureApiRouting(app);
    app.useGlobalFilters(new HttpExceptionFilter());
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.listen(0, '127.0.0.1');
    const http = request(await app.getUrl());
    const signIn = async (userId: string) => {
      const token = randomBytes(32).toString('base64url');
      await db.authSession.create({
        data: {
          userId,
          tokenHash: createHash('sha256').update(token).digest('hex'),
          expiresAt: new Date(Date.now() + 60_000),
        },
      });
      return token;
    };
    const userWithRole = async (phone: string, code: 'ADMIN' | 'USER') => {
      const role = await db.role.upsert({
        where: { code },
        update: {},
        create: { code, name: code },
      });
      return db.user.create({
        data: { phone, roles: { create: { roleId: role.id } } },
        include: { roles: true },
      });
    };
    const admin = await userWithRole('+989120000101', 'ADMIN');
    const target = await userWithRole('+989120000102', 'USER');
    const adminToken = await signIn(admin.id);
    const customerToken = await signIn(target.id);
    const path = `/api/v1/admin-users/${target.id}/profile`;
    const edit = (body: object, url = path) =>
      http.patch(url).auth(adminToken, { type: 'bearer' }).send(body);
    const requested = { firstName: '  علی  ', lastName: 'علی‌پور' };
    await http.patch(path).send(requested).expect(401);
    await edit(requested).expect(403);

    for (const code of ['users.read', 'users.write']) {
      const permission = await db.permission.upsert({
        where: { code },
        update: {},
        create: { code, name: code },
      });
      await db.rolePermission.createMany({
        data: { roleId: admin.roles[0]!.roleId, permissionId: permission.id },
        skipDuplicates: true,
      });
    }
    await http.patch(path).auth(customerToken, { type: 'bearer' }).send(requested).expect(403);
    for (const body of [
      {},
      { firstName: null },
      { lastName: '  ' },
      { firstName: 12 },
      { lastName: 'ا'.repeat(101) },
      { firstName: '<علی>' },
      { firstName: 'علی\nرضا' },
      ...Object.entries({
        phone: target.phone,
        roleCodes: ['ADMIN'],
        permissions: ['users.write'],
        phoneVerifiedAt: null,
        isActive: false,
      }).map(([field, value]) => ({ firstName: 'علی', [field]: value })),
    ]) {
      await edit(body).expect(400);
    }
    await edit(requested, '/api/v1/admin-users/invalid/profile').expect(400);
    await edit(requested, `/api/v1/admin-users/${randomUUID()}/profile`).expect(404);
    const deleted = await db.user.create({
      data: { phone: '+989120000103', deletedAt: new Date() },
    });
    await edit(requested, `/api/v1/admin-users/${deleted.id}/profile`).expect(404);

    const recipient = {
      recipientName: 'گیرندهٔ ثبت‌شده',
      phone: target.phone,
      province: 'تهران',
      city: 'تهران',
      addressLine: 'نشانی نمونه',
      postalCode: '1234567890',
    };
    const address = await db.userAddress.create({
      data: { ...recipient, userId: target.id, title: 'خانه' },
    });
    const now = new Date();
    const policy = await db.rewardPolicyVersion.create({
      data: { requestId: randomUUID(), createdById: admin.id, definition: { enabled: true } },
    });
    const order = await db.order.create({
      data: {
        user: { connect: { id: target.id } },
        orderNumber: 'TEST-ADMIN-PROFILE',
        warehouse: { create: { code: 'ADMIN-PROFILE', name: 'Test warehouse' } },
        merchandiseTotalToman: 100_000,
        grandTotalToman: 100_000,
        createdAt: new Date(now.getTime() - 86_400_000),
        reservationExpiresAt: now,
        paidAt: now,
        status: 'PAID',
        shippingAddress: { create: recipient },
        payment: { create: { amountToman: 100_000, paidAt: now, status: 'PAID' } },
        financeSnapshot: {
          create: {
            paidAt: now,
            merchandiseRevenueToman: 100_000,
            platingRevenueToman: 0,
            discountToman: 0,
            shippingChargedToman: 0,
            taxToman: 0,
            customerTotalToman: 100_000,
            supplierCostToman: 80_000,
            grossSalesToman: 100_000,
            netSalesToman: 100_000,
            grossMarginBeforeServiceCostsToman: 20_000,
          },
        },
        purchaseRewardJob: { create: { userId: target.id, paidAt: now, nextAttemptAt: now } },
        walletRewardLots: {
          create: {
            user: { connect: { id: target.id } },
            policy: { connect: { version: policy.version } },
            source: 'PURCHASE',
            sourceKey: 'ADMIN-PROFILE',
            grantedToman: 1_000,
            pendingToman: 1_000,
          },
        },
      },
      include: { walletRewardLots: true },
    });
    const operation = await db.walletOperation.create({
      data: {
        userId: target.id,
        idempotencyKey: 'test-profile:grant',
        fingerprint: 'a'.repeat(64),
        kind: 'GRANT',
        entries: {
          create: { lotId: order.walletRewardLots[0]!.id, amountToman: 1_000, toBucket: 'PENDING' },
        },
      },
      include: { entries: true },
    });
    const readHistory = () =>
      db.order.findUniqueOrThrow({
        where: { id: order.id },
        include: {
          shippingAddress: true,
          payment: true,
          financeSnapshot: true,
          purchaseRewardJob: true,
          walletRewardLots: true,
        },
      });
    const historical = await readHistory();
    const where = {
      resourceId: target.id,
      action: 'PATCH /admin-users/:id/profile',
      outcome: 'SUCCESS',
    } as const;
    expect(await db.auditLog.count({ where })).toBe(0);

    const { body: saved } = await edit(requested).expect(200);
    expect(saved).toMatchObject({
      firstName: 'علی',
      lastName: 'علی‌پور',
      phone: target.phone,
      phoneVerifiedAt: null,
    });
    expect(Date.parse(saved.updatedAt)).toBeGreaterThan(target.updatedAt.getTime());
    const audit = await db.auditLog.findFirstOrThrow({ where });
    expect(audit).toMatchObject({
      actorUserId: admin.id,
      resourceId: target.id,
      operationType: 'UPDATE',
      createdAt: expect.any(Date),
      changes: [
        { field: 'firstName', label: 'نام', before: null, after: 'علی' },
        { field: 'lastName', label: 'نام خانوادگی', before: null, after: 'علی‌پور' },
      ],
    });
    expect(JSON.stringify(audit)).not.toContain(target.phone);
    const { body: unchanged } = await edit(requested, `${path}/`).expect(200);
    expect(unchanged.updatedAt).toBe(saved.updatedAt);
    expect(
      await db.auditLog.count({ where: { resource: 'admin-users', outcome: 'SUCCESS' } }),
    ).toBe(1);

    const firstNameOnly = { firstName: 'علیرضا' };
    await Promise.all([edit(firstNameOnly).expect(200), edit(firstNameOnly).expect(200)]);
    expect(await db.auditLog.count({ where })).toBe(2);
    const { body: lastNameOnly } = await edit({ lastName: 'حمیدیان' }).expect(200);
    expect(lastNameOnly).toMatchObject({ firstName: 'علیرضا', lastName: 'حمیدیان' });
    await Promise.all([
      edit({ firstName: 'رضا' }).expect(200),
      edit({ lastName: 'رضایی' }).expect(200),
    ]);
    expect(await db.auditLog.count({ where })).toBe(5);
    const events = await db.auditLog.findMany({ where });
    expect(events.map(({ changes }) => changes)).toEqual(
      expect.arrayContaining([
        [{ field: 'firstName', label: 'نام', before: 'علی', after: 'علیرضا' }],
        [{ field: 'lastName', label: 'نام خانوادگی', before: 'علی‌پور', after: 'حمیدیان' }],
      ]),
    );

    jest
      .spyOn(module.get(AuditService), 'record')
      .mockRejectedValueOnce(new Error('Test audit write failure'));
    await edit({ firstName: 'نام ثبت‌نشده' }).expect(500);
    expect(await db.auditLog.count({ where })).toBe(5);
    const { body: profile } = await http
      .get('/api/v1/profile')
      .auth(customerToken, { type: 'bearer' })
      .expect(200);
    expect(profile).toMatchObject({
      firstName: 'رضا',
      lastName: 'رضایی',
      phone: target.phone,
      phoneVerifiedAt: null,
    });
    const { body: listed } = await http
      .get('/api/v1/admin-users')
      .auth(adminToken, { type: 'bearer' })
      .expect(200);
    expect(listed.users).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: target.id,
          firstName: 'رضا',
          lastName: 'رضایی',
          updatedAt: profile.updatedAt,
          roles: [expect.objectContaining({ code: 'USER' })],
          activeSessionCount: 1,
        }),
      ]),
    );
    expect(await readHistory()).toEqual(historical);
    expect(
      await db.walletOperation.findUniqueOrThrow({
        where: { id: operation.id },
        include: { entries: true },
      }),
    ).toEqual(operation);
    expect(await db.userAddress.findUniqueOrThrow({ where: { id: address.id } })).toEqual(address);
  } finally {
    await app.close();
    await close();
  }
});
