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
  const [permissions, roles, assignmentCounts, assignmentTotals, unassigned] = await Promise.all([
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
    db('users as u')
      .where('u.status', 'ACTIVE')
      .whereNotExists(function () {
        this.select(db.raw('1'))
          .from('role_assignments as ra')
          .whereRaw('ra.user_id = u.id')
          .andWhere('ra.active', true);
      })
      .count({ active_users_without_roles: '*' })
      .first(),
  ]);

  const catalogKeys = new Set(permissions.map((permission) => permission.key));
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
      activeAssignments: Number(assigned?.active_assignments ?? 0),
    };
  });

  const report = {
    generatedAt: new Date().toISOString(),
    database: 'configured MYSQL_DATABASE (database name intentionally omitted)',
    summary: {
      permissionCount: permissions.length,
      roleCount: roles.length,
      activeRoleAssignmentCount: Number(assignmentTotals?.active_assignments ?? 0),
      activeUsersWithoutRoles: Number(unassigned?.active_users_without_roles ?? 0),
    },
    permissionCatalog: permissions.map((permission) => ({
      ...permission,
      is_wildcard: Boolean(permission.is_wildcard),
    })),
    roles: roleReport,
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
