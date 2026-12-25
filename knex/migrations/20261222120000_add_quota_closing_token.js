/**
 * Add an ownership token to quota evaluation locks.
 * A stale worker must not be able to finalize or release a newer worker's lock.
 */
export async function up(knex) {
  await knex.schema.alterTable('quota_periods', (table) => {
    table.string('closing_token', 36).nullable();
  });
}

export async function down(knex) {
  await knex.schema.alterTable('quota_periods', (table) => {
    table.dropColumn('closing_token');
  });
}
