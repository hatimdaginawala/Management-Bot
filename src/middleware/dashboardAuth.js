import { getAuthenticatedUser } from '../services/dashboardAuth.service.js';

export async function requireDashboardAuth(req, res, next) {
  try {
    const auth = await getAuthenticatedUser(req);
    if (!auth) return res.status(401).json({ success: false, error: { code: 'AUTH_REQUIRED', message: 'Please sign in with Discord.' } });
    req.dashboardAuth = auth;
    return next();
  } catch (error) { return next(error); }
}

function hasPermissions(req, permissions) {
  const effective = req.dashboardAuth?.permissions;
  return Array.isArray(effective) && permissions.every((permission) => effective.includes(permission));
}

function validatePermissionList(permissions, helperName) {
  if (!Array.isArray(permissions) || permissions.length === 0 ||
      permissions.some((permission) => typeof permission !== 'string' || !permission.trim() || permission.includes('*'))) {
    throw new TypeError(helperName + ' requires a non-empty array of concrete permission keys.');
  }
}

/** Require one concrete permission. */
export function requireDashboardPermission(permission) {
  if (typeof permission !== 'string' || !permission.trim() || permission.includes('*')) {
    throw new TypeError('requireDashboardPermission requires a concrete permission key.');
  }
  return (req, res, next) => {
    if (!req.dashboardAuth?.permissions?.includes(permission)) {
      return res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'You do not have permission to perform this action.' } });
    }
    return next();
  };
}

/** Require at least one of the listed concrete permissions. */
export function requireAnyDashboardPermission(permissions) {
  validatePermissionList(permissions, 'requireAnyDashboardPermission');
  return (req, res, next) => {
    const effective = req.dashboardAuth?.permissions;
    if (!Array.isArray(effective) || !permissions.some((permission) => effective.includes(permission))) {
      return res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'You do not have permission to access this resource.' } });
    }
    return next();
  };
}

/** Require every listed concrete permission. */
export function requireAllDashboardPermissions(permissions) {
  validatePermissionList(permissions, 'requireAllDashboardPermissions');
  return (req, res, next) => {
    if (!hasPermissions(req, permissions)) {
      return res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'You do not have all permissions required for this action.' } });
    }
    return next();
  };
}
