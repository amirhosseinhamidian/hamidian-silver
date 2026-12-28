import { forwardUserManagementMutation } from '@/lib/user-management/user-management-bff';

export async function POST(request: Request) {
  return forwardUserManagementMutation(request, '/api/v1/admin-users', 'POST');
}
