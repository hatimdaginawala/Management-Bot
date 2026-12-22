import knexFactory from 'knex';
import knexConfig from '../knexfile.js';

const db = knexFactory(knexConfig.development);

function parsePermissions(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

try {
  const [permissions, roles, assignmentCounts, assignmentTotals, activeUsers, activeAssignments] = await Promise.all([
    db('permissions')
      .select('key', 'label', 'description', 'category', 'is_wildcard')
      .orderBy([{ column: 'category' }, { column: 'key' }]),
    db('roles')
      .select('id', 'key', 'name', 'description', 'permissions', 'priority',
        'quota_category', 'kind', 'is_permanent', 'is_editable', 'is_deletable', 'active')
      .orderBy([{ column: 'priority', order: 'desc' }, { column: 'name' }]),
    db('role_assignments')
      .where({ active: true })
      .groupBy('role_id', 'role_key')
      .select('role_id', 'role_key')
      .count({ active_assignments: '*' })
      .orderBy('role_key'),
    db('role_assignments')
      .where({ active: true })
      .count({ active_assignments: '*' })
      .first(),
    db('users').where({ status: 'ACTIVE' }).select('id'),
    db('role_assignments').where({ active: true }).select('user_id', 'role_id', 'role_key'),
  ]);

  const catalogKeys = new Set(permissions.map((permission) => permission.key));
  const roleById = new Map(roles.map((role) => [Number(role.id), role]));
  const roleReport = roles.map((role) => {
    const assigned = assignmentCounts.find((item) => Number(item.role_id) === Number(role.id));
    const configured = parsePermissions(role.permissions);
    return {
      id: Number(role.id),
      key: role.key,
      name: role.name,
      description: role.description,
      priority: Number(role.priority),
      quotaCategory: role.quota_category,
      kind: role.kind,
      permanent: Boolean(role.is_permanent),
      editable: Boolean(role.is_editable),
      deletable: Boolean(role.is_deletable),
      active: Boolean(role.active),
      configuredPermissions: configured,
      unknownPermissionReferences: configured.filter((key) =>
        key !== '*' && !key.endsWith('.*') && !catalogKeys.has(key)
      ),
      unmatchedWildcardReferences: configured.filter((key) =>
        key.endsWith('.*') && !permissions.some((permission) => permission.key.startsWith(key.slice(0, -1)))
      ),
      activeAssignments: Number(assigned?.active_assignments ?? 0),
    };
  });

  const assignmentsByUser = new Map();
  for (const assignment of activeAssignments) {
    const userId = Number(assignment.user_id);
    const role = roleById.get(Number(assignment.role_id));
    if (!assignmentsByUser.has(userId)) assignmentsByUser.set(userId, []);
    if (role) assignmentsByUser.get(userId).push(role);
  }

  const effectivePermissionMatrix = activeUsers.map((user) => {
    const assignedRoles = assignmentsByUser.get(Number(user.id)) ?? [];
    const effective = new Set();
    for (const role of assignedRoles) {
      const configured = parsePermissions(role.permissions);
      if (Boolean(role.is_permanent) || configured.includes('*')) {
        for (const permission of catalogKeys) effective.add(permission);
        continue;
      }
      for (const key of configured) {
        if (key.endsWith('.*')) {
          const prefix = key.slice(0, -1);
          for (const permission of catalogKeys) {
            if (permission.startsWith(prefix)) effective.add(permission);
          }
        } else if (catalogKeys.has(key)) {
          effective.add(key);
        }
      }
    }
    return {
      userId: Number(user.id),
      roleKeys: assignedRoles.map((role) => role.key).sort(),
      effectivePermissions: Array.from(effective).sort(),
    };
  });

  const report = {
    generatedAt: new Date().toISOString(),
    database: 'configured MYSQL_DATABASE (database name intentionally omitted)',
    summary: {
      permissionCount: permissions.length,
      roleCount: roles.length,
      activeRoleAssignmentCount: Number(assignmentTotals?.active_assignments ?? 0),
      activeUsersWithoutRoles: effectivePermissionMatrix.filter((entry) => entry.roleKeys.length === 0).length,
      activeUserPermissionMatrixRows: effectivePermissionMatrix.length,
    },
    permissionCatalog: permissions.map((permission) => ({
      ...permission,
      is_wildcard: Boolean(permission.is_wildcard),
    })),
    roles: roleReport,
    effectivePermissionMatrix,
    activeAssignmentsByRole: assignmentCounts.map((item) => ({
      roleKey: item.role_key,
      activeAssignments: Number(item.active_assignments),
    })),
  };

  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
} catch (error) {
  process.stderr.write('RBAC report failed: ' + error.message + '\n');
  process.exitCode = 1;
} finally {
  await db.destroy();
}
