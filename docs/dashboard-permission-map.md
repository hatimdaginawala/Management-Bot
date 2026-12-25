# Dashboard module and action permission map

This map is based on the live RBAC report generated on 2026-12-22. Permission keys below are exact keys from the MySQL `permissions` catalogue. Do not introduce new keys in dashboard code without a reviewed database migration and catalogue update.

## Access rules

- Discord OAuth2 establishes the dashboard session. The linked user record must be active.
- The database permission catalogue and active role assignments are the source of truth.
- The backend resolves effective permissions, including permanent-role and wildcard expansion.
- No active role assignments means an empty effective permission set. The authenticated user may access only their own personal dashboard endpoints.
- Frontend navigation and controls are presentation only. Every protected API route and every mutation must enforce its permission server-side.
- For role assignment/edit operations, retain the existing role-priority and permanent-role management rules in addition to the relevant `roles.*` permission.
- Never accept an actor identity from the browser. Derive the actor from `req.dashboardAuth`.

## Page and action map

| Dashboard area | Page/view permission | Action permissions |
|---|---|---|
| Personal dashboard and own profile | Authenticated active linked user; `/me` is self-scoped | No general `users.view` required for the signed-in user's own record |
| Overview and statistics | `statistics.view` | Read-only |
| Member directory and member profiles | `users.view` | `users.manage` for status, identity and quota-flag edits |
| Attendance | `attendance.view` | `attendance.manage` for manual add/remove |
| Events | `events.view` | `events.create`, `events.edit`, `events.approve`, `events.reject`, `events.cancel`, `events.delete` for their corresponding actions |
| Leave requests | `leave.view` | `leave.create` for self-submission; `leave.approve` and `leave.reject` for decisions; `leave.manage` for full management |
| Notices | `notice.view` | `notice.create` to publish; `notice.manage` to expire/cancel |
| Quota | `quota.view` | `quota.manage` for policies/evaluation; `quota.exempt` for individual exemptions |
| Strikes and discipline | `strikes.view` | `strikes.issue`, `strikes.remove`; `strikes.manage` for full strike management |
| Removal requests | `removal.view` | `removal.approve`, `removal.dismiss` |
| Reports archive | `reports.view` | `reports.generate` |
| Audit log | `audit.view` | No write permission is defined in the current catalogue |
| Roblox sync and rank data | `roblox.view` | `roblox.sync`; manual Discord/Roblox account linking requires `verification.manualLink` |
| Role administration | `roles.view` | `roles.create`, `roles.edit`, `roles.delete`, `roles.assign` |
| Settings | `settings.view` | `settings.manage` |
| System-wide statistics | `statistics.view` | Read-only |

## Catalogue coverage

The current database contains 43 concrete permissions in these categories:

- `attendance`: `attendance.view`, `attendance.manage`
- `audit`: `audit.view`
- `events`: `events.view`, `events.create`, `events.edit`, `events.approve`, `events.reject`, `events.cancel`, `events.delete`
- `leave`: `leave.view`, `leave.create`, `leave.approve`, `leave.reject`, `leave.manage`
- `notice`: `notice.view`, `notice.create`, `notice.manage`
- `quota`: `quota.view`, `quota.manage`, `quota.exempt`
- `removal`: `removal.view`, `removal.approve`, `removal.dismiss`
- `reports`: `reports.view`, `reports.generate`
- `roblox`: `roblox.view`, `roblox.sync`
- `verification`: `verification.manualLink`
- `roles`: `roles.view`, `roles.create`, `roles.edit`, `roles.delete`, `roles.assign`
- `settings`: `settings.view`, `settings.manage`
- `statistics`: `statistics.view`
- `strikes`: `strikes.view`, `strikes.issue`, `strikes.remove`, `strikes.manage`
- `users`: `users.view`, `users.manage`

## Not currently represented by a permission

The catalogue has no dedicated permission keys for notifications, integration configuration, webhook management, system-health administration, or dashboard-wide preferences. Do not expose privileged write actions for these areas until their permission model is explicitly designed and added to the database catalogue. Existing health/status information may remain read-only where it is already publicly or safely exposed.

## Current role observations from the report

- `super_admin` is permanent and configured with `*`, which resolves to all 43 catalogue permissions.
- `staff` currently has eight permissions: `events.view`, `events.create`, `attendance.view`, `quota.view`, `strikes.view`, `statistics.view`, `leave.create`, `notice.view`.
- `supreme_command`, `high_command`, `temporary`, and `low_rank` currently have no active assignments in the report.
- Two active users have no active roles and therefore resolve to no permissions.
- The report includes a duplicate active `super_admin` assignment for one user. This is an operational data-quality item to review; the dashboard implementation must not change assignments automatically.

## Implementation constraints

1. Use these exact keys in route guards.
2. Use `requireDashboardPermission` for one key, `requireAnyDashboardPermission` only where the product explicitly allows alternative capabilities, and `requireAllDashboardPermissions` when an action genuinely requires all listed capabilities.
3. Never use `statistics.view` as a substitute for `users.view` or as a broad access gate for unrelated pages.
4. A page may be visible if its view permission is present, while each action control is independently gated by its action permission.
5. All mutation routes must validate payloads, derive actor identity from the authenticated session, write an audit record where supported, and return a consistent error response.
6. This document describes intended dashboard access boundaries. It does not claim that all listed modules or API routes have already been implemented.
