import { describe, test, expect, jest } from '@jest/globals';
import {
  requireDashboardPermission,
  requireAnyDashboardPermission,
  requireAllDashboardPermissions,
} from '../src/middleware/dashboardAuth.js';

function response() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

describe('dashboard permission middleware', () => {
  test('single permission allows an authorised request', () => {
    const req = { dashboardAuth: { permissions: ['members.view', 'members.edit'] } };
    const res = response();
    const next = jest.fn();
    requireDashboardPermission('members.view')(req, res, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(res.statusCode).toBe(200);
  });

  test('single permission rejects an unauthorised request', () => {
    const req = { dashboardAuth: { permissions: ['members.view'] } };
    const res = response();
    const next = jest.fn();
    requireDashboardPermission('members.edit')(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  test('any-permission guard allows one matching permission', () => {
    const req = { dashboardAuth: { permissions: ['events.view'] } };
    const res = response();
    const next = jest.fn();
    requireAnyDashboardPermission(['events.approve', 'events.view'])(req, res, next);
    expect(next).toHaveBeenCalledTimes(1);
  });

  test('any-permission guard rejects when none match', () => {
    const req = { dashboardAuth: { permissions: ['events.view'] } };
    const res = response();
    const next = jest.fn();
    requireAnyDashboardPermission(['events.approve', 'events.reject'])(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
  });

  test('all-permission guard requires every permission', () => {
    const req = { dashboardAuth: { permissions: ['reports.view', 'reports.export'] } };
    const res = response();
    const next = jest.fn();
    requireAllDashboardPermissions(['reports.view', 'reports.export'])(req, res, next);
    expect(next).toHaveBeenCalledTimes(1);
  });

  test('all-permission guard rejects a partial match', () => {
    const req = { dashboardAuth: { permissions: ['reports.view'] } };
    const res = response();
    const next = jest.fn();
    requireAllDashboardPermissions(['reports.view', 'reports.export'])(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
  });

  test('guards fail closed when authentication context is missing', () => {
    const res = response();
    const next = jest.fn();
    requireDashboardPermission('members.view')({}, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
  });

  test('permission guards reject wildcard requirements at route definition time', () => {
    expect(() => requireDashboardPermission('members.*')).toThrow(TypeError);
    expect(() => requireAnyDashboardPermission(['*'])).toThrow(TypeError);
    expect(() => requireAllDashboardPermissions([])).toThrow(TypeError);
  });
});
