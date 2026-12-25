/**
 * Durable delivery intents for notifications coupled to business transitions.
 * Delivery is retried independently from the transaction that created the intent.
 */
export async function up(knex) {
  await knex.schema.createTable('notification_outbox', (table) => {
    table.bigIncrements('id').unsigned().primary();
    table.string('dedupe_key', 190).notNullable();
    table.string('recipient_discord_id', 32).nullable();
    table.string('notification_type', 16).notNullable();
    table.text('payload_json').notNullable();
    table.enu('status', ['PENDING', 'PROCESSING', 'SENT', 'FAILED']).notNullable().defaultTo('PENDING');
    table.integer('attempts').unsigned().notNullable().defaultTo(0);
    table.dateTime('next_attempt_at').notNullable().defaultTo(knex.fn.now());
    table.text('last_error').nullable();
    table.dateTime('sent_at').nullable();
    table.dateTime('created_at').notNullable().defaultTo(knex.fn.now());
    table.dateTime('updated_at').notNullable().defaultTo(knex.raw('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP'));
    table.unique(['dedupe_key'], { indexName: 'uniq_notification_outbox_dedupe' });
    table.index(['status', 'next_attempt_at'], 'idx_notification_outbox_due');
  });
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('notification_outbox');
}
