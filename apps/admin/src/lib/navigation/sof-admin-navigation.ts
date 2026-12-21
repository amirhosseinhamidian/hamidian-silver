import 'server-only';

export function isSofAdminNavigationEnabled() {
  return process.env.HAMIDIAN_SOF_ADMIN_NAVIGATION === 'true';
}
