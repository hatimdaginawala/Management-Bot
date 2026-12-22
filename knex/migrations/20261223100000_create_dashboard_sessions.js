export async function up(knex) {
  await knex.schema.createTable('dashboard_sessions', (table) => {
    table.bigIncrements('id').primary();
    table.string('token_hash', 64).notNullable().unique();
    table.string('discord_id', 32).notNullable().index();
    table.text('identity_json').notNullable();
    table.timestamp('expires_at', { useTz: false }).notNullable().index();
    table.timestamp('created_at', { useTz: false }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('last_seen_at', { useTz: false }).notNullable().defaultTo(knex.fn.now());
  });
}
export async function down(knex) {
  await knex.schema.dropTableIfExists('dashboard_sessions');
}
