import { getAuthenticatedUser } from '../services/dashboardAuth.service.js';
export async function requireDashboardAuth(req, res, next) {
  try {
    const auth = await getAuthenticatedUser(req);
    if (!auth) return res.status(401).json({ success: false, error: { code: 'AUTH_REQUIRED', message: 'Please sign in with Discord.' } });
    req.dashboardAuth = auth;
    return next();
  } catch (error) { return next(error); }
}
export function requireDashboardPermission(permission) {
  return (req, res, next) => {
    if (!req.dashboardAuth?.permissions?.includes(permission)) {
      return res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'You do not have permission to view this section.' } });
    }
    return next();
  };
}
