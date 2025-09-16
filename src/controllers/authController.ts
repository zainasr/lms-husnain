import { Request, Response } from "express";
import jwt from "jsonwebtoken";
import { eq, and } from "drizzle-orm";
import { db } from "../config/database";
import { usersTable, userSessionsTable } from "../db/schema";
import { hashPassword, comparePassword } from "../utils/password";
import { generateUniqueRollNumber } from "../utils/rollNumber";
import { FaceService } from "../services/faceService";
import { authConfig } from "../config/auth";
import { AuthResponse, JWTPayload } from "../types/auth";

export class AuthController {
  static async register(req: Request, res: Response) {
    try {
      const { email, password, role, firstName, lastName } = req.body;
      const faceImage = req.file;

      const existingUser = await db
        .select()
        .from(usersTable)
        .where(eq(usersTable.email, email));
      if (existingUser.length > 0) {
        return res.status(409).json({ error: "Email already registered" });
      }

      let generatedRollNumber: string | null = null;
      if (role === "student") {
        generatedRollNumber = await generateUniqueRollNumber();
      }

      let faceEmbedding: number[] | null = null;
      if (faceImage) {
        const faceResult = await FaceService.detectFace(faceImage.buffer);
        if (!faceResult.success) {
          return res.status(400).json({
            error: "Face detection failed",
            details: faceResult.message,
          });
        }
        faceEmbedding = faceResult.embedding!;
      }

      const hashedPassword = await hashPassword(password);

      const [newUser] = await db
        .insert(usersTable)
        .values({
          email,
          password: hashedPassword,
          role,
          firstName,
          lastName,
          rollNumber: generatedRollNumber,
          faceEmbedding,
        })
        .returning();

      const tokens = await AuthController.generateTokens(newUser);

      const response: AuthResponse = {
        user: {
          id: newUser.id,
          email: newUser.email,
          role: newUser.role,
          firstName: newUser.firstName,
          lastName: newUser.lastName,
          rollNumber: newUser.rollNumber,
          profilePicture: newUser.profilePicture,
          isActive: newUser.isActive,
          createdAt: newUser.createdAt,
          updatedAt: newUser.updatedAt,
        },
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
      };

      res.status(201).json(response);
    } catch (error) {
      console.error("Registration error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }

  static async login(req: Request, res: Response) {
    try {
      const { email, password } = req.body;
      const faceImage = req.file;

      const [user] = await db
        .select()
        .from(usersTable)
        .where(eq(usersTable.email, email));
      if (!user || !user.isActive) {
        return res.status(401).json({ error: "User not found or inactive" });
      }

      const isPasswordValid = await comparePassword(password, user.password);
      if (!isPasswordValid) {
        return res.status(401).json({ error: "Invalid credentials" });
      }

      if (faceImage && user.faceEmbedding) {
        const faceResult = await FaceService.verifyFace(
          faceImage.buffer,
          user.faceEmbedding
        );
        if (!faceResult.success) {
          return res.status(401).json({ error: "Face verification failed" });
        }
      }

      const tokens = await AuthController.generateTokens(user);

      const response: AuthResponse = {
        user: {
          id: user.id,
          email: user.email,
          role: user.role,
          firstName: user.firstName,
          lastName: user.lastName,
          rollNumber: user.rollNumber,
          profilePicture: user.profilePicture,
          isActive: user.isActive,
          createdAt: user.createdAt,
          updatedAt: user.updatedAt,
        },
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
      };

      res.json(response);
    } catch (error) {
      console.error("Login error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }

  static async refreshToken(req: Request, res: Response) {
    try {
      const { refreshToken } = req.body;

      if (!refreshToken) {
        return res.status(401).json({ error: "Refresh token required" });
      }

      const [session] = await db
        .select()
        .from(userSessionsTable)
        .where(eq(userSessionsTable.refreshToken, refreshToken));

      if (!session || session.expiresAt < new Date()) {
        return res
          .status(401)
          .json({ error: "Invalid or expired refresh token" });
      }

      const [user] = await db
        .select()
        .from(usersTable)
        .where(eq(usersTable.id, session.userId));
      if (!user || !user.isActive) {
        return res.status(401).json({ error: "User not found or inactive" });
      }

      const tokens = await AuthController.generateTokens(user);

      res.json({
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
      });
    } catch (error) {
      console.error("Token refresh error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }

  static async getProfile(req: Request, res: Response) {
    try {
      const userId = req.user!.userId;

      const [user] = await db
        .select()
        .from(usersTable)
        .where(eq(usersTable.id, userId));
      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }

      res.json({
        user: {
          id: user.id,
          email: user.email,
          role: user.role,
          firstName: user.firstName,
          lastName: user.lastName,
          rollNumber: user.rollNumber,
          profilePicture: user.profilePicture,
          isActive: user.isActive,
          createdAt: user.createdAt,
          updatedAt: user.updatedAt,
        },
      });
    } catch (error) {
      console.error("Get profile error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }

  static async updateProfile(req: Request, res: Response) {
    try {
      const userId = req.user!.userId;
      const { firstName, lastName } = req.body;

      const updateData: any = { updatedAt: new Date() };
      if (firstName) updateData.firstName = firstName;
      if (lastName) updateData.lastName = lastName;

      const [updatedUser] = await db
        .update(usersTable)
        .set(updateData)
        .where(eq(usersTable.id, userId))
        .returning();

      res.json({
        user: {
          id: updatedUser.id,
          email: updatedUser.email,
          role: updatedUser.role,
          firstName: updatedUser.firstName,
          lastName: updatedUser.lastName,
          rollNumber: updatedUser.rollNumber,
          profilePicture: updatedUser.profilePicture,
          isActive: updatedUser.isActive,
          createdAt: updatedUser.createdAt,
          updatedAt: updatedUser.updatedAt,
        },
      });
    } catch (error) {
      console.error("Update profile error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }

  static async logout(req: Request, res: Response) {
    try {
      const { refreshToken } = req.body;

      if (refreshToken) {
        await db
          .delete(userSessionsTable)
          .where(eq(userSessionsTable.refreshToken, refreshToken));
      }

      res.json({ message: "Logged out successfully" });
    } catch (error) {
      console.error("Logout error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }

  private static async generateTokens(user: any) {
    const payload: JWTPayload = {
      userId: user.id,
      email: user.email,
      role: user.role,
    };

    const accessToken = jwt.sign(payload, authConfig.jwtSecret, {
      expiresIn: "1hr",
    });

    const refreshToken = jwt.sign(payload, authConfig.jwtSecret, {
      expiresIn: "7d",
    });

    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7);

    await db.insert(userSessionsTable).values({
      userId: user.id,
      refreshToken,
      expiresAt,
    });

    return { accessToken, refreshToken };
  }
}
