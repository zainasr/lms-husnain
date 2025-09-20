import { Router } from "express";
import { CourseController } from "../controllers/courseController";
import { authenticateToken, authorizeRole } from "../middleware/auth";
import { validateRequest } from "../middleware/validation";
import {
  createCourseSchema,
  updateCourseSchema,
  courseFilterSchema,
  courseIdSchema,
  addScheduleSchema,
} from "../validations/course";

const router = Router();

// Public routes - Browse courses (no authentication required)
router.get(
  "/getAllCourses",
  validateRequest(courseFilterSchema.partial()),
  CourseController.getCourses
);

router.get(
  "/:courseId",
  validateRequest(courseIdSchema.pick({ courseId: true })),
  CourseController.getCourseById
);

// Teacher-only routes
router.post(
  "/create-course",
  authenticateToken,
  authorizeRole(["teacher"]),
  validateRequest(createCourseSchema),
  CourseController.createCourse
);

router.put(
  "/:courseId",
  authenticateToken,
  authorizeRole(["teacher"]),
  validateRequest(updateCourseSchema),
  CourseController.updateCourse
);

router.delete(
  "/:courseId",
  authenticateToken,
  authorizeRole(["teacher"]),
  CourseController.deleteCourse
);

router.post(
  "/:courseId/add-schedule",
  authenticateToken,
  authorizeRole(["teacher"]),
  validateRequest(addScheduleSchema),
  CourseController.addScheduleToCourse
);

// Teacher course management
router.get(
  "/teacher/my-courses",
  authenticateToken,
  authorizeRole(["teacher"]),
  CourseController.getTeacherCourses
);

// Student enrollment routes
router.post(
  "/:courseId/enroll",
  authenticateToken,
  authorizeRole(["student"]),
  CourseController.enrollInCourse
);

router.delete(
  "/:courseId/enroll",
  authenticateToken,
  authorizeRole(["student"]),
  CourseController.dropCourse
);

router.get(
  "/student/my-courses",
  authenticateToken,
  authorizeRole(["student"]),
  CourseController.getStudentCourses
);

// Course enrollment management (for teachers)
router.get(
  "/:courseId/enrollments",
  authenticateToken,
  authorizeRole(["teacher"]),
  CourseController.getCourseEnrollments
);

export default router;
