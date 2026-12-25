export async function up(knex) {
  // MySQL DDL implicitly commits. Make this migration safe to resume when
  // columns were created by an earlier/manual partial migration attempt.
  const columns = [
    ['cohost_user_id', (table) => table.bigInteger('cohost_user_id').unsigned().nullable()],
    ['cohost_discord_id', (table) => table.string('cohost_discord_id', 32).nullable()],
    ['cohost_discord_username', (table) => table.string('cohost_discord_username', 100).nullable()],
  ];

  for (const [name, addColumn] of columns) {
    if (!(await knex.schema.hasColumn('events', name))) {
      await knex.schema.alterTable('events', addColumn);
    }
  }

  // Do not silently accept a foreign key pointing somewhere unexpected.
  const [foreignKeys] = await knex.raw(
    `SELECT CONSTRAINT_NAME, REFERENCED_TABLE_NAME, REFERENCED_COLUMN_NAME
       FROM information_schema.KEY_COLUMN_USAGE
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'events'
        AND COLUMN_NAME = 'cohost_user_id'
        AND REFERENCED_TABLE_NAME IS NOT NULL`
  );

  if (foreignKeys.length === 0) {
    await knex.schema.alterTable('events', (table) => {
      table.foreign('cohost_user_id', 'events_cohost_user_id_foreign')
        .references('id').inTable('users')
        .onDelete('SET NULL');
    });
  } else if (!foreignKeys.some((key) =>
    key.REFERENCED_TABLE_NAME === 'users' &&
    key.REFERENCED_COLUMN_NAME === 'id'
  )) {
    throw new Error('events.cohost_user_id already has a foreign key to an unexpected table or column; inspect it before continuing.');
  }

  // An index on the column under any name satisfies this migration.
  const [indexes] = await knex.raw(
    `SELECT INDEX_NAME
       FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'events'
        AND COLUMN_NAME = 'cohost_discord_id'`
  );

  if (indexes.length === 0) {
    await knex.schema.alterTable('events', (table) => {
      table.index('cohost_discord_id', 'events_cohost_discord_id_index');
    });
  }
}

export async function down(knex) {
  const [foreignKeys] = await knex.raw(
    `SELECT CONSTRAINT_NAME
       FROM information_schema.KEY_COLUMN_USAGE
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'events'
        AND COLUMN_NAME = 'cohost_user_id'
        AND REFERENCED_TABLE_NAME = 'users'`
  );

  for (const key of foreignKeys) {
    await knex.schema.alterTable('events', (table) => {
      table.dropForeign('cohost_user_id', key.CONSTRAINT_NAME);
    });
  }

  const [indexes] = await knex.raw(
    `SELECT DISTINCT INDEX_NAME
       FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'events'
        AND COLUMN_NAME = 'cohost_discord_id'
        AND INDEX_NAME <> 'PRIMARY'`
  );

  for (const index of indexes) {
    await knex.schema.alterTable('events', (table) => {
      table.dropIndex('cohost_discord_id', index.INDEX_NAME);
    });
  }

  await knex.schema.alterTable('events', (table) => {
    table.dropColumn('cohost_user_id');
    table.dropColumn('cohost_discord_id');
    table.dropColumn('cohost_discord_username');
  });
}
