/** Persistent Discord-user blacklist. */
export async function up(knex) {
  await knex.schema.createTable('blacklists', (table) => {
    table.bigIncrements('id').unsigned().primary();
    table.string('discord_id', 32).notNullable();
    table.string('discord_username', 100).nullable();
    table.string('reason', 500).notNullable();
    table.string('added_by', 32).notNullable();
    table.boolean('active').notNullable().defaultTo(true);
    table.dateTime('created_at').notNullable().defaultTo(knex.fn.now());
    table.dateTime('removed_at').nullable();
    table.string('removed_by', 32).nullable();
    table.string('removal_reason', 500).nullable();
    table.unique(['discord_id'], { indexName: 'uniq_blacklists_discord_id' });
    table.index(['active'], 'idx_blacklists_active');
  });
  await knex.raw("ALTER TABLE `blacklists` ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('blacklists');
}
