import { Request, Response } from "express";
import { eq, and, inArray, sql } from "drizzle-orm";
import { db } from "../config/database";
import {
  coursesTable,
  courseSchedulesTable,
  enrollmentsTable,
  usersTable,
} from "../db/schema";
import { CourseWithDetails, CourseFilterQuery } from "../types/course";

export class CourseController {
  static async createCourse(req: Request, res: Response) {
    try {
      const teacherId = req.user!.userId;
      const {
        name,
        description,
        categories,
        courseCurriculum,
        totalSessions,
        schedules,
      } = req.body;

      // Check if teacher has schedule conflicts
      const hasConflict = await CourseController.checkScheduleConflicts(
        teacherId,
        schedules
      );
      if (hasConflict.conflict) {
        return res.status(409).json({
          error: "Schedule conflict detected",
          details: hasConflict.message,
        });
      }

      // Create course
      const [newCourse] = await db
        .insert(coursesTable)
        .values({
          name,
          description,

          categories,
          courseCurriculum,
          totalSessions,
          offeredByTeacherId: teacherId,
        })
        .returning();

      // Create schedules
      const scheduleData = schedules.map((schedule: any) => ({
        courseId: newCourse.id,
        dayOfWeek: schedule.dayOfWeek,
        startTime: schedule.startTime,
        endTime: schedule.endTime,
      }));

      const courseSchedules = await db
        .insert(courseSchedulesTable)
        .values(scheduleData)
        .returning();

      // Return course with schedules
      const courseWithDetails = await CourseController.getCourseWithDetails(
        newCourse.id
      );

      res.status(201).json({
        message: "Course created successfully",
        course: courseWithDetails,
      });
    } catch (error) {
      console.error("Create course error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }

  static async getCourses(req: Request, res: Response) {
    try {
      // Convert query parameters to proper types
      const rawFilters = req.query;
      const filters: CourseFilterQuery = {
        category: rawFilters.category as string,
        teacherName: rawFilters.teacherName as string,
        dayOfWeek: rawFilters.dayOfWeek
          ? parseInt(rawFilters.dayOfWeek as string)
          : undefined,
        startTimeAfter: rawFilters.startTimeAfter as string,
        endTimeBefore: rawFilters.endTimeBefore as string,
        search: rawFilters.search as string,
      };

      // Build where conditions array
      const whereConditions = [];

      // Apply filters
      if (filters.category) {
        whereConditions.push(
          sql`${filters.category} = ANY(${coursesTable.categories})`
        );
      }

      if (filters.teacherName) {
        whereConditions.push(
          sql`CONCAT(${usersTable.firstName}, ' ', ${
            usersTable.lastName
          }) ILIKE ${"%" + filters.teacherName + "%"}`
        );
      }

      if (filters.search) {
        whereConditions.push(
          sql`(${coursesTable.name} ILIKE ${"%" + filters.search + "%"} OR ${
            coursesTable.description
          } ILIKE ${"%" + filters.search + "%"})`
        );
      }

      // Build the base query
      let baseQuery = db
        .select({
          id: coursesTable.id,
          name: coursesTable.name,
          description: coursesTable.description,
          categories: coursesTable.categories,
          courseCurriculum: coursesTable.courseCurriculum,
          totalSessions: coursesTable.totalSessions,
          offeredByTeacherId: coursesTable.offeredByTeacherId,
          createdAt: coursesTable.createdAt,
          updatedAt: coursesTable.updatedAt,
          teacherFirstName: usersTable.firstName,
          teacherLastName: usersTable.lastName,
          teacherEmail: usersTable.email,
          enrollmentCount: sql<number>`COUNT(DISTINCT ${enrollmentsTable.id})::int`,
        })
        .from(coursesTable)
        .leftJoin(
          usersTable,
          eq(coursesTable.offeredByTeacherId, usersTable.id)
        )
        .leftJoin(
          enrollmentsTable,
          and(
            eq(enrollmentsTable.courseId, coursesTable.id),
            eq(enrollmentsTable.status, "active")
          )
        );

      // Apply where conditions if any exist, then groupBy
      const query =
        whereConditions.length > 0
          ? baseQuery
              .where(and(...whereConditions))
              .groupBy(
                coursesTable.id,
                usersTable.id,
                usersTable.firstName,
                usersTable.lastName,
                usersTable.email
              )
          : baseQuery.groupBy(
              coursesTable.id,
              usersTable.id,
              usersTable.firstName,
              usersTable.lastName,
              usersTable.email
            );

      const courses = await query;

      // Get schedules for all courses
      const courseIds = courses.map((course) => course.id);
      const schedules =
        courseIds.length > 0
          ? await db
              .select()
              .from(courseSchedulesTable)
              .where(inArray(courseSchedulesTable.courseId, courseIds))
          : [];

      // Apply schedule filters
      let filteredCourses = courses;
      if (
        filters.dayOfWeek ||
        filters.startTimeAfter ||
        filters.endTimeBefore
      ) {
        console.log("Schedule filters:", {
          dayOfWeek: filters.dayOfWeek,
          type: typeof filters.dayOfWeek,
          startTimeAfter: filters.startTimeAfter,
          endTimeBefore: filters.endTimeBefore,
        });
        const validCourseIds = new Set();

        schedules.forEach((schedule) => {
          let matches = true;

          if (filters.dayOfWeek && schedule.dayOfWeek !== filters.dayOfWeek) {
            console.log(
              `Day mismatch: schedule.dayOfWeek=${
                schedule.dayOfWeek
              } (${typeof schedule.dayOfWeek}) !== filters.dayOfWeek=${
                filters.dayOfWeek
              } (${typeof filters.dayOfWeek})`
            );
            matches = false;
          }

          if (
            filters.startTimeAfter &&
            schedule.startTime < filters.startTimeAfter
          ) {
            matches = false;
          }

          if (
            filters.endTimeBefore &&
            schedule.endTime > filters.endTimeBefore
          ) {
            matches = false;
          }

          if (matches) {
            console.log(
              `✅ Schedule match found: Course ${schedule.courseId}, Day ${schedule.dayOfWeek}, Time ${schedule.startTime}-${schedule.endTime}`
            );
            validCourseIds.add(schedule.courseId);
          }
        });

        filteredCourses = courses.filter((course) =>
          validCourseIds.has(course.id)
        );
      }

      // Format response
      const formattedCourses = filteredCourses.map((course) => ({
        id: course.id,
        name: course.name,
        description: course.description,

        categories: course.categories,
        courseCurriculum: course.courseCurriculum,
        totalSessions: course.totalSessions,
        offeredByTeacherId: course.offeredByTeacherId,
        createdAt: course.createdAt,
        updatedAt: course.updatedAt,
        teacher: {
          id: course.offeredByTeacherId,
          firstName: course.teacherFirstName,
          lastName: course.teacherLastName,
          email: course.teacherEmail,
        },
        schedules: schedules
          .filter((s) => s.courseId === course.id)
          .map((s) => ({
            id: s.id,
            dayOfWeek: s.dayOfWeek,
            startTime: s.startTime,
            endTime: s.endTime,
          })),
        enrollmentCount: course.enrollmentCount,
      }));

      res.json({ courses: formattedCourses });
    } catch (error) {
      console.error("Get courses error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }

  static async getCourseById(req: Request, res: Response) {
    try {
      const { courseId } = req.params;

      const course = await CourseController.getCourseWithDetails(courseId);
      if (!course) {
        return res.status(404).json({ error: "Course not found" });
      }

      res.json({ course });
    } catch (error) {
      console.error("Get course error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }

  private static async getCourseWithDetails(
    courseId: string
  ): Promise<CourseWithDetails | null> {
    try {
      const [courseData] = await db
        .select({
          id: coursesTable.id,
          name: coursesTable.name,
          description: coursesTable.description,

          categories: coursesTable.categories,
          courseCurriculum: coursesTable.courseCurriculum,
          totalSessions: coursesTable.totalSessions,
          offeredByTeacherId: coursesTable.offeredByTeacherId,
          createdAt: coursesTable.createdAt,
          updatedAt: coursesTable.updatedAt,
          teacherFirstName: usersTable.firstName,
          teacherLastName: usersTable.lastName,
          teacherEmail: usersTable.email,
        })
        .from(coursesTable)
        .leftJoin(
          usersTable,
          eq(coursesTable.offeredByTeacherId, usersTable.id)
        )
        .where(eq(coursesTable.id, courseId));

      if (!courseData) return null;

      const schedules = await db
        .select()
        .from(courseSchedulesTable)
        .where(eq(courseSchedulesTable.courseId, courseId));

      const [enrollmentCount] = await db
        .select({ count: sql<number>`COUNT(*)::int` })
        .from(enrollmentsTable)
        .where(
          and(
            eq(enrollmentsTable.courseId, courseId),
            eq(enrollmentsTable.status, "active")
          )
        );

      return {
        id: courseData.id,
        name: courseData.name,
        description: courseData.description,

        categories: courseData.categories,
        courseCurriculum: courseData.courseCurriculum,
        totalSessions: courseData.totalSessions,
        offeredByTeacherId: courseData.offeredByTeacherId,
        createdAt: courseData.createdAt,
        updatedAt: courseData.updatedAt,
        teacher: {
          id: courseData.offeredByTeacherId,
          firstName: courseData.teacherFirstName || "",
          lastName: courseData.teacherLastName || "",
          email: courseData.teacherEmail || "",
        },
        schedules: schedules.map((s) => ({
          id: s.id,
          dayOfWeek: s.dayOfWeek,
          startTime: s.startTime,
          endTime: s.endTime,
        })),
        enrollmentCount: enrollmentCount?.count || 0,
      };
    } catch (error) {
      console.error("Get course with details error:", error);
      return null;
    }
  }

  private static async checkScheduleConflicts(
    teacherId: string,
    newSchedules: any[]
  ): Promise<{ conflict: boolean; message?: string }> {
    try {
      const existingSchedules = await db
        .select({
          courseName: coursesTable.name,
          dayOfWeek: courseSchedulesTable.dayOfWeek,
          startTime: courseSchedulesTable.startTime,
          endTime: courseSchedulesTable.endTime,
        })
        .from(courseSchedulesTable)
        .innerJoin(
          coursesTable,
          eq(courseSchedulesTable.courseId, coursesTable.id)
        )
        .where(eq(coursesTable.offeredByTeacherId, teacherId));

      for (const newSchedule of newSchedules) {
        for (const existing of existingSchedules) {
          if (existing.dayOfWeek === newSchedule.dayOfWeek) {
            const existingStart = existing.startTime;
            const existingEnd = existing.endTime;
            const newStart = newSchedule.startTime;
            const newEnd = newSchedule.endTime;

            // Check for time overlap
            if (
              (newStart >= existingStart && newStart < existingEnd) ||
              (newEnd > existingStart && newEnd <= existingEnd) ||
              (newStart <= existingStart && newEnd >= existingEnd)
            ) {
              const dayNames = [
                "",
                "Monday",
                "Tuesday",
                "Wednesday",
                "Thursday",
                "Friday",
              ];
              return {
                conflict: true,
                message: `Schedule conflict on ${
                  dayNames[existing.dayOfWeek]
                } with course "${
                  existing.courseName
                }" (${existingStart}-${existingEnd})`,
              };
            }
          }
        }
      }

      return { conflict: false };
    } catch (error) {
      console.error("Schedule conflict check error:", error);
      return { conflict: true, message: "Error checking schedule conflicts" };
    }
  }

  static async updateCourse(req: Request, res: Response) {
    try {
      const { courseId } = req.params;
      const teacherId = req.user!.userId;
      const updateData = req.body;

      // Check if course exists and belongs to teacher
      const [existingCourse] = await db
        .select()
        .from(coursesTable)
        .where(
          and(
            eq(coursesTable.id, courseId),
            eq(coursesTable.offeredByTeacherId, teacherId)
          )
        );

      if (!existingCourse) {
        return res
          .status(404)
          .json({ error: "Course not found or unauthorized" });
      }

      // Check schedule conflicts if schedules are being updated
      if (updateData.schedules) {
        const hasConflict =
          await CourseController.checkScheduleConflictsForUpdate(
            teacherId,
            updateData.schedules,
            courseId
          );
        if (hasConflict.conflict) {
          return res.status(409).json({
            error: "Schedule conflict detected",
            details: hasConflict.message,
          });
        }
      }

      // Update course
      await db
        .update(coursesTable)
        .set({ ...updateData, updatedAt: new Date() })
        .where(eq(coursesTable.id, courseId));

      // Update schedules if provided
      if (updateData.schedules) {
        await db
          .delete(courseSchedulesTable)
          .where(eq(courseSchedulesTable.courseId, courseId));

        const scheduleData = updateData.schedules.map((schedule: any) => ({
          courseId,
          dayOfWeek: schedule.dayOfWeek,
          startTime: schedule.startTime,
          endTime: schedule.endTime,
        }));

        await db.insert(courseSchedulesTable).values(scheduleData);
      }

      const courseWithDetails = await CourseController.getCourseWithDetails(
        courseId
      );

      res.json({
        message: "Course updated successfully",
        course: courseWithDetails,
      });
    } catch (error) {
      console.error("Update course error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }

  static async deleteCourse(req: Request, res: Response) {
    try {
      const { courseId } = req.params;
      const teacherId = req.user!.userId;

      const [existingCourse] = await db
        .select()
        .from(coursesTable)
        .where(
          and(
            eq(coursesTable.id, courseId),
            eq(coursesTable.offeredByTeacherId, teacherId)
          )
        );

      if (!existingCourse) {
        return res
          .status(404)
          .json({ error: "Course not found or unauthorized" });
      }

      await db.delete(coursesTable).where(eq(coursesTable.id, courseId));

      res.json({ message: "Course deleted successfully" });
    } catch (error) {
      console.error("Delete course error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }

  static async getTeacherCourses(req: Request, res: Response) {
    try {
      const teacherId = req.user!.userId;

      const courses = await db
        .select({
          id: coursesTable.id,
          name: coursesTable.name,
          description: coursesTable.description,
          categories: coursesTable.categories,
          totalSessions: coursesTable.totalSessions,
          createdAt: coursesTable.createdAt,
          enrollmentCount: sql<number>`COUNT(DISTINCT ${enrollmentsTable.id})::int`,
        })
        .from(coursesTable)
        .leftJoin(
          enrollmentsTable,
          and(
            eq(enrollmentsTable.courseId, coursesTable.id),
            eq(enrollmentsTable.status, "active")
          )
        )
        .where(eq(coursesTable.offeredByTeacherId, teacherId))
        .groupBy(coursesTable.id);

      res.json({ courses });
    } catch (error) {
      console.error("Get teacher courses error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }

  static async enrollInCourse(req: Request, res: Response) {
    try {
      const { courseId } = req.params;
      console.log("courseId", courseId);
      const studentId = req.user!.userId;

      // Check if course exists
      const [course] = await db
        .select()
        .from(coursesTable)
        .where(eq(coursesTable.id, courseId));
      console.log("course:--------------------------------", course);
      if (!course) {
        return res.status(404).json({ error: "Course not found" });
      }

      // Check student's current active enrollments (max 5)
      const [currentEnrollments] = await db
        .select({ count: sql<number>`COUNT(*)::int` })
        .from(enrollmentsTable)
        .where(
          and(
            eq(enrollmentsTable.studentId, studentId),
            eq(enrollmentsTable.status, "active")
          )
        );

      if (currentEnrollments.count >= 5) {
        return res.status(400).json({
          error: "Maximum enrollment limit reached",
          details: "You can enroll in maximum 5 courses at a time",
        });
      }

      // Check if already enrolled
      const [existingEnrollment] = await db
        .select()
        .from(enrollmentsTable)
        .where(
          and(
            eq(enrollmentsTable.studentId, studentId),
            eq(enrollmentsTable.courseId, courseId),
            eq(enrollmentsTable.status, "active")
          )
        );

      if (existingEnrollment) {
        return res
          .status(400)
          .json({ error: "Already enrolled in this course" });
      }

      // Create enrollment
      const [enrollment] = await db
        .insert(enrollmentsTable)
        .values({
          studentId,
          courseId,
          status: "active",
        })
        .returning();

      res.status(201).json({
        message: "Successfully enrolled in course",
        enrollment: {
          id: enrollment.id,
          courseId: enrollment.courseId,
          enrolledAt: enrollment.enrolledAt,
          status: enrollment.status,
        },
      });
    } catch (error) {
      console.error("Enroll in course error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }

  static async dropCourse(req: Request, res: Response) {
    try {
      const { courseId } = req.params;
      const studentId = req.user!.userId;

      const [enrollment] = await db
        .select()
        .from(enrollmentsTable)
        .where(
          and(
            eq(enrollmentsTable.studentId, studentId),
            eq(enrollmentsTable.courseId, courseId),
            eq(enrollmentsTable.status, "active")
          )
        );

      if (!enrollment) {
        return res.status(404).json({ error: "Enrollment not found" });
      }

      await db
        .update(enrollmentsTable)
        .set({
          status: "dropped",
          droppedAt: new Date(),
        })
        .where(eq(enrollmentsTable.id, enrollment.id));

      res.json({ message: "Successfully dropped from course" });
    } catch (error) {
      console.error("Drop course error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }

  static async getStudentCourses(req: Request, res: Response) {
    try {
      const studentId = req.user!.userId;

      const courses = await db
        .select({
          id: coursesTable.id,
          name: coursesTable.name,
          description: coursesTable.description,
          categories: coursesTable.categories,
          totalSessions: coursesTable.totalSessions,
          teacherFirstName: usersTable.firstName,
          teacherLastName: usersTable.lastName,
          enrolledAt: enrollmentsTable.enrolledAt,
          status: enrollmentsTable.status,
        })
        .from(enrollmentsTable)
        .innerJoin(coursesTable, eq(enrollmentsTable.courseId, coursesTable.id))
        .innerJoin(
          usersTable,
          eq(coursesTable.offeredByTeacherId, usersTable.id)
        )
        .where(
          and(
            eq(enrollmentsTable.studentId, studentId),
            eq(enrollmentsTable.status, "active")
          )
        );

      res.json({ courses });
    } catch (error) {
      console.error("Get student courses error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }

  static async getCourseEnrollments(req: Request, res: Response) {
    try {
      const { courseId } = req.params;
      const teacherId = req.user!.userId;

      // Verify course belongs to teacher
      const [course] = await db
        .select()
        .from(coursesTable)
        .where(
          and(
            eq(coursesTable.id, courseId),
            eq(coursesTable.offeredByTeacherId, teacherId)
          )
        );

      if (!course) {
        return res
          .status(404)
          .json({ error: "Course not found or unauthorized" });
      }

      const enrollments = await db
        .select({
          id: enrollmentsTable.id,
          studentId: enrollmentsTable.studentId,
          enrolledAt: enrollmentsTable.enrolledAt,
          status: enrollmentsTable.status,
          studentFirstName: usersTable.firstName,
          studentLastName: usersTable.lastName,
          studentEmail: usersTable.email,
          rollNumber: usersTable.rollNumber,
        })
        .from(enrollmentsTable)
        .innerJoin(usersTable, eq(enrollmentsTable.studentId, usersTable.id))
        .where(eq(enrollmentsTable.courseId, courseId));

      res.json({ enrollments });
    } catch (error) {
      console.error("Get course enrollments error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }

  static async addScheduleToCourse(req: Request, res: Response) {
    try {
      const { courseId } = req.params;
      const teacherId = req.user!.userId;
      const { dayOfWeek, startTime, endTime } = req.body;

      // Check if course exists and belongs to teacher
      const [existingCourse] = await db
        .select()
        .from(coursesTable)
        .where(
          and(
            eq(coursesTable.id, courseId),
            eq(coursesTable.offeredByTeacherId, teacherId)
          )
        );

      if (!existingCourse) {
        return res
          .status(404)
          .json({ error: "Course not found or unauthorized" });
      }

      // Check for schedule conflicts (including this course's existing schedules)
      const hasConflict =
        await CourseController.checkScheduleConflictsForAddition(teacherId, {
          dayOfWeek,
          startTime,
          endTime,
        });

      if (hasConflict.conflict) {
        return res.status(409).json({
          error: "Schedule conflict detected",
          details: hasConflict.message,
        });
      }

      // Add the new schedule
      const [newSchedule] = await db
        .insert(courseSchedulesTable)
        .values({
          courseId,
          dayOfWeek,
          startTime,
          endTime,
        })
        .returning();

      res.status(201).json({
        message: "Schedule added successfully",
        schedule: {
          id: newSchedule.id,
          dayOfWeek: newSchedule.dayOfWeek,
          startTime: newSchedule.startTime,
          endTime: newSchedule.endTime,
        },
      });
    } catch (error) {
      console.error("Add schedule error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }

  private static async checkScheduleConflictsForAddition(
    teacherId: string,
    newSchedule: { dayOfWeek: number; startTime: string; endTime: string }
  ): Promise<{ conflict: boolean; message?: string }> {
    try {
      // Get all existing schedules for this teacher (from all courses)
      const existingSchedules = await db
        .select({
          courseName: coursesTable.name,
          dayOfWeek: courseSchedulesTable.dayOfWeek,
          startTime: courseSchedulesTable.startTime,
          endTime: courseSchedulesTable.endTime,
        })
        .from(courseSchedulesTable)
        .innerJoin(
          coursesTable,
          eq(courseSchedulesTable.courseId, coursesTable.id)
        )
        .where(eq(coursesTable.offeredByTeacherId, teacherId));

      for (const existing of existingSchedules) {
        if (existing.dayOfWeek === newSchedule.dayOfWeek) {
          const existingStart = existing.startTime;
          const existingEnd = existing.endTime;
          const newStart = newSchedule.startTime;
          const newEnd = newSchedule.endTime;

          // Check for time overlap
          if (
            (newStart >= existingStart && newStart < existingEnd) ||
            (newEnd > existingStart && newEnd <= existingEnd) ||
            (newStart <= existingStart && newEnd >= existingEnd)
          ) {
            const dayNames = [
              "",
              "Monday",
              "Tuesday",
              "Wednesday",
              "Thursday",
              "Friday",
            ];
            return {
              conflict: true,
              message: `Schedule conflict on ${
                dayNames[existing.dayOfWeek]
              } with course "${
                existing.courseName
              }" (${existingStart}-${existingEnd})`,
            };
          }
        }
      }

      return { conflict: false };
    } catch (error) {
      console.error("Schedule conflict check error:", error);
      return { conflict: true, message: "Error checking schedule conflicts" };
    }
  }

  private static async checkScheduleConflictsForUpdate(
    teacherId: string,
    newSchedules: any[],
    excludeCourseId: string
  ): Promise<{ conflict: boolean; message?: string }> {
    try {
      const existingSchedules = await db
        .select({
          courseName: coursesTable.name,
          dayOfWeek: courseSchedulesTable.dayOfWeek,
          startTime: courseSchedulesTable.startTime,
          endTime: courseSchedulesTable.endTime,
        })
        .from(courseSchedulesTable)
        .innerJoin(
          coursesTable,
          eq(courseSchedulesTable.courseId, coursesTable.id)
        )
        .where(
          and(
            eq(coursesTable.offeredByTeacherId, teacherId),
            sql`${coursesTable.id} != ${excludeCourseId}`
          )
        );

      for (const newSchedule of newSchedules) {
        for (const existing of existingSchedules) {
          if (existing.dayOfWeek === newSchedule.dayOfWeek) {
            const existingStart = existing.startTime;
            const existingEnd = existing.endTime;
            const newStart = newSchedule.startTime;
            const newEnd = newSchedule.endTime;

            // Check for time overlap
            if (
              (newStart >= existingStart && newStart < existingEnd) ||
              (newEnd > existingStart && newEnd <= existingEnd) ||
              (newStart <= existingStart && newEnd >= existingEnd)
            ) {
              const dayNames = [
                "",
                "Monday",
                "Tuesday",
                "Wednesday",
                "Thursday",
                "Friday",
              ];
              return {
                conflict: true,
                message: `Schedule conflict on ${
                  dayNames[existing.dayOfWeek]
                } with course "${
                  existing.courseName
                }" (${existingStart}-${existingEnd})`,
              };
            }
          }
        }
      }

      return { conflict: false };
    } catch (error) {
      console.error("Schedule conflict check error:", error);
      return { conflict: true, message: "Error checking schedule conflicts" };
    }
  }
}
