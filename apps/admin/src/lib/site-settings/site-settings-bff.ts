import 'server-only';

import { cookies } from 'next/headers';

import { getAdminCurrentUser } from '@/lib/auth/session';
import { SESSION_COOKIE_NAME } from '@/lib/auth/session-cookie';
import { requestAdminCatalog, readJsonResponse } from '@/lib/catalog/catalog-api';
import { validateMediaUploadRequest } from '@/lib/security/media-upload';

async function token(): Promise<string | null> {
  return (await cookies()).get(SESSION_COOKIE_NAME)?.value ?? null;
}

type SettingsPermission = 'settings.read' | 'settings.write';
const privateHeaders = { 'Cache-Control': 'private, no-store' };

async function siteSettingsAccess(
  permission?: SettingsPermission,
  managerOnly = false,
): Promise<string | Response> {
  const accessToken = await token();
  const headers = permission ? privateHeaders : undefined;
  if (!accessToken)
    return Response.json({ message: 'Authentication required.' }, { status: 401, headers });
  if (permission) {
    const user = await getAdminCurrentUser();
    if (!user)
      return Response.json({ message: 'Authentication required.' }, { status: 401, headers });
    if (
      !user.permissions.includes(permission) ||
      (managerOnly &&
        (!user.roles.includes('MANAGER') || !user.permissions.includes('settings.read')))
    )
      return Response.json(
        { message: 'Required permission is missing.' },
        { status: 403, headers },
      );
  }
  return accessToken;
}

async function upstreamResponse(
  response: Response,
  permission?: SettingsPermission,
): Promise<Response> {
  return Response.json((await readJsonResponse(response)) ?? null, {
    status: response.status,
    headers: permission ? privateHeaders : undefined,
  });
}

export async function forwardSiteSettingsJson(
  request: Request,
  path: string,
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  permission?: SettingsPermission,
  managerOnly = false,
): Promise<Response> {
  try {
    const accessToken = await siteSettingsAccess(permission, managerOnly);
    if (typeof accessToken !== 'string') return accessToken;
    const response = await requestAdminCatalog(path, accessToken, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: await request.text(),
    });
    return upstreamResponse(response, permission);
  } catch {
    return Response.json(
      { message: 'Site settings service is unavailable.' },
      {
        status: 502,
        headers: permission ? privateHeaders : undefined,
      },
    );
  }
}

export async function readSiteSettingsJson(
  path: string,
  permission?: SettingsPermission,
  managerOnly = false,
): Promise<Response> {
  try {
    const accessToken = await siteSettingsAccess(permission, managerOnly);
    if (typeof accessToken !== 'string') return accessToken;
    return upstreamResponse(await requestAdminCatalog(path, accessToken), permission);
  } catch {
    return Response.json(
      { message: 'Site settings service is unavailable.' },
      {
        status: 502,
        headers: permission ? privateHeaders : undefined,
      },
    );
  }
}

export async function forwardSiteMediaUpload(
  request: Request,
  campaignMedia = false,
): Promise<Response> {
  const accessToken = await token();
  if (!accessToken) return Response.json({ message: 'Authentication required.' }, { status: 401 });
  try {
    const upload = await validateMediaUploadRequest(request, campaignMedia);
    if (!upload.ok) return upload.response;
    const response = await requestAdminCatalog(
      campaignMedia ? '/api/v1/site-settings/campaign-media' : '/api/v1/site-settings/media',
      accessToken,
      {
        method: 'POST',
        body: upload.formData,
      },
    );
    return upstreamResponse(response);
  } catch {
    return Response.json({ message: 'Site media upload is unavailable.' }, { status: 502 });
  }
}
