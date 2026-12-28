import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import { configureApiRouting } from '../src/app.setup';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';
import { PrismaService } from '../src/infrastructure/database/prisma.service';
import { AuditTrailInterceptor } from '../src/modules/audit/audit.interceptor';
import { AuditService } from '../src/modules/audit/audit.service';
import { AuthController } from '../src/modules/auth/auth.controller';
import { AuthService } from '../src/modules/auth/auth.service';
import { AuthenticationGuard } from '../src/modules/auth/authentication.guard';
import { OtpCodeGenerator } from '../src/modules/auth/otp-code-generator';
import { OtpService } from '../src/modules/auth/otp.service';
import { SMS_SENDER } from '../src/modules/auth/sms-sender.port';
import { PermissionsGuard } from '../src/modules/authorization/permissions.guard';
import { UserManagementController } from '../src/modules/user-management/user-management.controller';
import { UserManagementService } from '../src/modules/user-management/user-management.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

it('creates accounts only for managers, protects roles and reuses verified OTP login', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  const sendOtp = jest.fn().mockResolvedValue(undefined);
  const code = '41827';
  const module = await Test.createTestingModule({
    controllers: [AuthController, UserManagementController],
    providers: [
      { provide: PrismaService, useValue: db },
      {
        provide: ConfigService,
        useValue: new ConfigService({
          AUTH_SESSION_TTL_DAYS: 1,
          OTP_PEPPER: 'local-admin-user-test-pepper',
        }),
      },
      { provide: SMS_SENDER, useValue: { sendOtp } },
      { provide: OtpCodeGenerator, useValue: { generate: () => code } },
      OtpService,
      AuthService,
      UserManagementService,
      AuditService,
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
    const usersPath = '/api/v1/admin-users';
    const usersWrite = await db.permission.upsert({
      where: { code: 'users.write' },
      update: {},
      create: { code: 'users.write', name: 'Write users' },
    });
    const usersRead = await db.permission.upsert({
      where: { code: 'users.read' },
      update: {},
      create: { code: 'users.read', name: 'Read users' },
    });
    for (const roleCode of ['MANAGER', 'ADMIN', 'USER']) {
      const role = await db.role.upsert({
        where: { code: roleCode },
        update: {},
        create: { code: roleCode, name: roleCode, isSystem: true },
      });
      if (roleCode !== 'USER') {
        await db.rolePermission.createMany({
          data: [usersWrite, usersRead].map(({ id }) => ({ roleId: role.id, permissionId: id })),
          skipDuplicates: true,
        });
      }
    }
    const signIn = async (phone: string) => {
      await http.post('/api/v1/auth/otp/request').send({ phone }).expect(202);
      const { body } = await http.post('/api/v1/auth/otp/verify').send({ phone, code }).expect(200);
      return body.accessToken as string;
    };
    const manager = await db.user.create({
      data: {
        phone: '+989120000091',
        roles: { create: { role: { connect: { code: 'MANAGER' } } } },
      },
    });
    const operator = await db.user.create({
      data: { phone: '+989120000092', roles: { create: { role: { connect: { code: 'ADMIN' } } } } },
    });
    const managerToken = await signIn(manager.phone);
    const operatorToken = await signIn(operator.phone);
    sendOtp.mockClear();

    const draft = {
      phone: '۰۹۱۲۰۰۰۰۰۹۳',
      firstName: '  کاربر  ',
      roleCodes: ['USER', 'ADMIN', 'MANAGER'],
    };
    const create = (payload: object) =>
      http.post(usersPath).auth(managerToken, { type: 'bearer' }).send(payload);
    await http.post(usersPath).send(draft).expect(401);
    await http.post(usersPath).auth(operatorToken, { type: 'bearer' }).send(draft).expect(403);
    await create({ ...draft, phone: '1234567890' }).expect(400);
    await create({ ...draft, roleCodes: ['UNKNOWN'] }).expect(400);
    await create({ ...draft, isActive: false }).expect(400);
    const { body: user } = await create(draft).expect(201);
    expect(user).toMatchObject({
      phone: '+989120000093',
      firstName: 'کاربر',
      lastName: null,
      isActive: true,
      phoneVerifiedAt: null,
      lastLoginAt: null,
      activeSessionCount: 0,
    });
    expect(user.roles.map(({ code }: { code: string }) => code).sort()).toEqual([
      'ADMIN',
      'MANAGER',
      'USER',
    ]);
    expect(await db.authSession.count({ where: { userId: user.id } })).toBe(0);
    expect(sendOtp).not.toHaveBeenCalled();

    await create({ ...draft, phone: user.phone, roleCodes: ['USER'] }).expect(409);
    await http
      .put(`${usersPath}/${user.id}/roles`)
      .auth(operatorToken, { type: 'bearer' })
      .send({ roleCodes: ['USER'] })
      .expect(403);
    const { body: listed } = await http
      .get(usersPath)
      .auth(managerToken, { type: 'bearer' })
      .expect(200);
    expect(listed.users.find(({ id }: { id: string }) => id === user.id)).toEqual(user);
    const audit = await db.auditLog.findFirstOrThrow({
      where: { action: 'POST /admin-users', outcome: 'SUCCESS', entityName: user.id },
    });
    expect(audit).toMatchObject({
      actorUserId: manager.id,
      operationType: 'CREATE',
      statusCode: 201,
    });
    expect(JSON.stringify(audit)).not.toContain(user.phone);

    const results = await Promise.all([
      create({ phone: '09120000094', roleCodes: ['ADMIN'] }),
      create({ phone: '+989120000094', roleCodes: ['ADMIN'] }),
    ]);
    expect(results.map(({ status }) => status).sort()).toEqual([201, 409]);
    const created = results.find(({ status }) => status === 201)!.body;
    await http
      .put(`${usersPath}/${created.id}/roles`)
      .auth(operatorToken, { type: 'bearer' })
      .send({ roleCodes: ['MANAGER'] })
      .expect(403);
    expect(await db.user.count({ where: { phone: created.phone } })).toBe(1);

    const createdToken = await signIn(created.phone);
    const { body: identity } = await http
      .get('/api/v1/auth/me')
      .auth(createdToken, { type: 'bearer' })
      .expect(200);
    expect(identity).toMatchObject({
      id: created.id,
      roles: expect.arrayContaining(['ADMIN', 'USER']),
      permissions: expect.arrayContaining(['users.write']),
    });
    expect(identity.roles).not.toContain('MANAGER');
    const verified = await db.user.findUniqueOrThrow({
      where: { id: created.id },
      include: { sessions: true },
    });
    expect(verified.phoneVerifiedAt).not.toBeNull();
    expect(verified.lastLoginAt).not.toBeNull();
    expect(verified.sessions).toHaveLength(1);
  } finally {
    await app.close();
    await close();
  }
});
