import {
  pgTable,
  uuid,
  varchar,
  text,
  boolean,
  timestamp,
  pgEnum,
  real,
  integer,
  time,
} from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";

export const userRoleEnum = pgEnum("user_role", ["student", "teacher"]);

export const usersTable = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  email: varchar("email", { length: 255 }).notNull().unique(),
  password: varchar("password", { length: 255 }).notNull(),
  role: userRoleEnum("role").notNull(),
  firstName: varchar("first_name", { length: 100 }).notNull(),
  lastName: varchar("last_name", { length: 100 }).notNull(),
  rollNumber: varchar("roll_number", { length: 50 }).unique(),
  profilePicture: text("profile_picture"),
  faceEmbedding: real("face_embedding").array(),
  isActive: boolean("is_active").default(false).notNull(),
  emailVerificationToken: varchar("email_verification_token", { length: 255 }),
  emailVerificationExpires: timestamp("email_verification_expires"),
  passwordResetToken: varchar("password_reset_token", { length: 255 }),
  passwordResetExpires: timestamp("password_reset_expires"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const userSessionsTable = pgTable("user_sessions", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .references(() => usersTable.id, { onDelete: "cascade" })
    .notNull(),
  refreshToken: text("refresh_token").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const userRelations = relations(usersTable, ({ many }) => ({
  sessions: many(userSessionsTable),
}));

export const sessionRelations = relations(userSessionsTable, ({ one }) => ({
  user: one(usersTable, {
    fields: [userSessionsTable.userId],
    references: [usersTable.id],
  }),
}));

// Course Management Tables
export const coursesTable = pgTable("courses", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  description: text("description"),
  creditHours: integer("credit_hours").notNull(),
  categories: text("categories").array().notNull(),
  courseCurriculum: text("course_curriculum"),
  totalSessions: integer("total_sessions").notNull(),
  offeredByTeacherId: uuid("offered_by_teacher_id")
    .references(() => usersTable.id)
    .notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const courseSchedulesTable = pgTable("course_schedules", {
  id: uuid("id").defaultRandom().primaryKey(),
  courseId: uuid("course_id")
    .references(() => coursesTable.id, { onDelete: "cascade" })
    .notNull(),
  dayOfWeek: integer("day_of_week").notNull(), // 1=Monday, 2=Tuesday, ..., 5=Friday
  startTime: time("start_time").notNull(),
  endTime: time("end_time").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const enrollmentsTable = pgTable("enrollments", {
  id: uuid("id").defaultRandom().primaryKey(),
  studentId: uuid("student_id")
    .references(() => usersTable.id)
    .notNull(),
  courseId: uuid("course_id")
    .references(() => coursesTable.id)
    .notNull(),
  enrolledAt: timestamp("enrolled_at").defaultNow().notNull(),
  status: varchar("status", { length: 20 }).default("active").notNull(), // 'active', 'dropped', 'completed'
  droppedAt: timestamp("dropped_at"),
});

// Relations
export const courseRelations = relations(coursesTable, ({ one, many }) => ({
  teacher: one(usersTable, {
    fields: [coursesTable.offeredByTeacherId],
    references: [usersTable.id],
  }),
  schedules: many(courseSchedulesTable),
  enrollments: many(enrollmentsTable),
}));

export const courseScheduleRelations = relations(
  courseSchedulesTable,
  ({ one }) => ({
    course: one(coursesTable, {
      fields: [courseSchedulesTable.courseId],
      references: [coursesTable.id],
    }),
  })
);

export const enrollmentRelations = relations(enrollmentsTable, ({ one }) => ({
  student: one(usersTable, {
    fields: [enrollmentsTable.studentId],
    references: [usersTable.id],
  }),
  course: one(coursesTable, {
    fields: [enrollmentsTable.courseId],
    references: [coursesTable.id],
  }),
}));

// Type exports
export type User = typeof usersTable.$inferSelect;
export type NewUser = typeof usersTable.$inferInsert;
export type UserSession = typeof userSessionsTable.$inferSelect;
export type NewUserSession = typeof userSessionsTable.$inferInsert;

export type Course = typeof coursesTable.$inferSelect;
export type NewCourse = typeof coursesTable.$inferInsert;
export type CourseSchedule = typeof courseSchedulesTable.$inferSelect;
export type NewCourseSchedule = typeof courseSchedulesTable.$inferInsert;
export type Enrollment = typeof enrollmentsTable.$inferSelect;
export type NewEnrollment = typeof enrollmentsTable.$inferInsert;
