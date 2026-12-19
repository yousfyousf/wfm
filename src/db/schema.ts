import { relations } from 'drizzle-orm';
import { pgTable, serial, text, timestamp, integer, jsonb, bigint } from 'drizzle-orm/pg-core';

// Users table authenticated via Firebase Auth
export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

// Balaghat reports storage
export const reports = pgTable('reports', {
  id: serial('id').primaryKey(),
  reportNumber: text('report_number'),
  workOrderNumber: text('work_order_number'),
  contractor: text('contractor'),
  subcontractor: text('subcontractor'),
  status: text('status'),
  description: text('description'),
  amount: text('amount'),
  date: text('date'),
  createdAt: timestamp('created_at').defaultNow(),
});

// Telemetry events store for device movements and operations
export const telemetryEvents = pgTable('telemetry_events', {
  id: serial('id').primaryKey(),
  deviceId: text('device_id').notNull(),
  operatorName: text('operator_name').notNull(),
  operatorPhone: text('operator_phone'),
  actionSummary: text('action_summary').notNull(),
  actionType: text('action_type').notNull(),
  version: text('version'),
  timestamp: timestamp('timestamp').defaultNow(),
  ip: text('ip'),
});

// Comments for Balaghat reports
export const comments = pgTable('comments', {
  id: serial('id').primaryKey(),
  reportId: integer('report_id').references(() => reports.id),
  userId: integer('user_id').references(() => users.id),
  comment: text('comment').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

export const commentsRelations = relations(comments, ({ one }) => ({
  report: one(reports, {
    fields: [comments.reportId],
    references: [reports.id],
  }),
  user: one(users, {
    fields: [comments.userId],
    references: [users.id],
  }),
}));

// Durable JSONB key-value store for community, approvals, bans, templates, and workspaces
export const wfmSocialStore = pgTable('wfm_social_store', {
  collection: text('collection').primaryKey(),
  payload: jsonb('payload').notNull(),
  version: bigint('version', { mode: 'number' }).notNull().default(1),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
