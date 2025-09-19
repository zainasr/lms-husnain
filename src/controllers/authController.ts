import { Request, Response } from "express";
import jwt from "jsonwebtoken";
import { eq } from "drizzle-orm";
import { db } from "../config/database";
import { usersTable, userSessionsTable } from "../db/schema";
import { hashPassword, comparePassword } from "../utils/password";
import { generateUniqueRollNumber } from "../utils/rollNumber";
import {
  generateSecureToken,
  hashToken,
  compareToken,
  getExpirationDate,
} from "../utils/tokenUtils";
import { EmailService } from "../services/emailService";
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

      // Face image is required for registration
      if (!faceImage) {
        return res.status(400).json({
          error: "Face image required",
          details:
            "Face image is required for registration to enable face recognition login",
        });
      }

      let faceEmbedding: number[] | null = null;
      const faceResult = await FaceService.detectFace(faceImage.buffer);
      console.log("Face detection result:", faceResult);

      if (!faceResult.success || !faceResult.embedding) {
        return res.status(400).json({
          error: "Face detection failed",
          details:
            faceResult.message ||
            "No face detected in image. Please ensure your face is clearly visible and try again.",
        });
      }
      faceEmbedding = faceResult.embedding;

      const hashedPassword = await hashPassword(password);
      const verificationToken = generateSecureToken();
      const hashedVerificationToken = await hashToken(verificationToken);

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
          emailVerificationToken: hashedVerificationToken,
          emailVerificationExpires: getExpirationDate(
            authConfig.emailVerificationExpires
          ),
        })
        .returning();

      await EmailService.sendVerificationEmail(
        email,
        firstName,
        verificationToken
      );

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
      const { email, rollNumber, password } = req.body;
      const faceImage = req.file;

      // Validate login method
      if (!email && !rollNumber && !faceImage) {
        return res.status(400).json({
          error: "Login method required",
          details: "Provide email/rollNumber with password, or face image",
        });
      }

      // Find user by email or rollNumber
      let user;
      if (email) {
        const [foundUser] = await db
          .select()
          .from(usersTable)
          .where(eq(usersTable.email, email));
        user = foundUser;
      } else if (rollNumber) {
        const [foundUser] = await db
          .select()
          .from(usersTable)
          .where(eq(usersTable.rollNumber, rollNumber));
        user = foundUser;
      }

      if (!user) {
        return res.status(401).json({ error: "User not found" });
      }

      if (!user.isActive) {
        return res.status(401).json({
          error: "Email not verified",
          details: "Please check your email and verify your account",
        });
      }

      // Handle different login scenarios
      let faceVerificationResult = null;

      // Scenario 1: Face-only login (no password required)
      if (faceImage && !password && user.faceEmbedding) {
        const faceResult = await FaceService.verifyFace(
          faceImage.buffer,
          user.faceEmbedding
        );
        console.log("Face verification result:", faceResult);
        if (!faceResult.success || faceResult.confidence < 0.5) {
          return res.status(401).json({
            error: "Face verification failed",
            details: faceResult.message,
          });
        }
        faceVerificationResult = {
          success: faceResult.success,
          confidence: faceResult.confidence,
          similarity: faceResult.similarity,
          verified: faceResult.is_match,
          message: faceResult.message,
        };
      }
      // Scenario 2: Password + optional face verification
      else if (password) {
        const isPasswordValid = await comparePassword(password, user.password);
        if (!isPasswordValid) {
          return res.status(401).json({ error: "Invalid credentials" });
        }

        // Optional face verification if image provided
        if (faceImage && user.faceEmbedding) {
          const faceResult = await FaceService.verifyFace(
            faceImage.buffer,
            user.faceEmbedding
          );
          faceVerificationResult = {
            similarity: faceResult.similarity || 0,
            verified: faceResult.is_match,
            confidence: faceResult.confidence,
            message: faceResult.message,
          };
          // Don't fail login if face verification fails, just log it
          if (!faceResult.success || faceResult.confidence < 0.5) {
            console.warn(
              `Face verification failed for user ${user.id}: ${faceResult.message}`
            );
          }
        }
      }
      // Scenario 3: Invalid login attempt
      else {
        return res.status(400).json({
          error: "Invalid login method",
          details: "Provide password or face image for authentication",
        });
      }

      const tokens = await AuthController.generateTokens(user);

      res.cookie("accessToken", tokens.accessToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "strict",
        maxAge: 60 * 60 * 1000,
      });

      res.cookie("refreshToken", tokens.refreshToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "strict",
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });

      const response = {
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
        message: "Login successful",
      };

      if (faceVerificationResult) {
        (response as any).faceVerification = faceVerificationResult;
      }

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
      const refreshToken = req.cookies?.refreshToken;

      if (refreshToken) {
        await db
          .delete(userSessionsTable)
          .where(eq(userSessionsTable.refreshToken, refreshToken));
      }

      res.clearCookie("accessToken");
      res.clearCookie("refreshToken");
      res.json({ message: "Logged out successfully" });
    } catch (error) {
      console.error("Logout error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }

  static async verifyEmail(req: Request, res: Response) {
    try {
      const { token } = req.params;

      const users = await db
        .select()
        .from(usersTable)
        .where(eq(usersTable.isActive, false));

      for (const user of users) {
        if (!user.emailVerificationToken || !user.emailVerificationExpires)
          continue;

        const isValidToken = await compareToken(
          token,
          user.emailVerificationToken
        );
        if (isValidToken && user.emailVerificationExpires > new Date()) {
          await db
            .update(usersTable)
            .set({
              isActive: true,
              emailVerificationToken: null,
              emailVerificationExpires: null,
            })
            .where(eq(usersTable.id, user.id));

          return res.json({ message: "Email verified successfully" });
        }
      }

      res.status(400).json({ error: "Invalid or expired verification token" });
    } catch (error) {
      console.error("Email verification error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }

  static async resendVerification(req: Request, res: Response) {
    try {
      const { email } = req.body;

      const [user] = await db
        .select()
        .from(usersTable)
        .where(eq(usersTable.email, email));

      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }

      if (user.isActive) {
        return res.status(400).json({ error: "Email already verified" });
      }

      const verificationToken = generateSecureToken();
      const hashedVerificationToken = await hashToken(verificationToken);

      await db
        .update(usersTable)
        .set({
          emailVerificationToken: hashedVerificationToken,
          emailVerificationExpires: getExpirationDate(
            authConfig.emailVerificationExpires
          ),
        })
        .where(eq(usersTable.id, user.id));

      await EmailService.sendVerificationEmail(
        email,
        user.firstName,
        verificationToken
      );

      res.json({ message: "Verification email sent" });
    } catch (error) {
      console.error("Resend verification error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }

  static async forgotPassword(req: Request, res: Response) {
    try {
      const { email } = req.body;

      const [user] = await db
        .select()
        .from(usersTable)
        .where(eq(usersTable.email, email));

      if (!user) {
        return res.json({
          message: "If email exists, reset link has been sent",
        });
      }

      const resetToken = generateSecureToken();
      const hashedResetToken = await hashToken(resetToken);

      await db
        .update(usersTable)
        .set({
          passwordResetToken: hashedResetToken,
          passwordResetExpires: getExpirationDate(
            authConfig.passwordResetExpires
          ),
        })
        .where(eq(usersTable.id, user.id));

      await EmailService.sendPasswordResetEmail(
        email,
        user.firstName,
        resetToken
      );

      res.json({ message: "If email exists, reset link has been sent" });
    } catch (error) {
      console.error("Forgot password error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }

  static async resetPassword(req: Request, res: Response) {
    try {
      const { token } = req.params;
      const { password } = req.body;

      const users = await db.select().from(usersTable);

      for (const user of users) {
        if (!user.passwordResetToken || !user.passwordResetExpires) continue;

        const isValidToken = await compareToken(token, user.passwordResetToken);
        if (isValidToken && user.passwordResetExpires > new Date()) {
          const hashedPassword = await hashPassword(password);

          await db
            .update(usersTable)
            .set({
              password: hashedPassword,
              passwordResetToken: null,
              passwordResetExpires: null,
            })
            .where(eq(usersTable.id, user.id));

          await db
            .delete(userSessionsTable)
            .where(eq(userSessionsTable.userId, user.id));

          return res.json({ message: "Password reset successfully" });
        }
      }

      res.status(400).json({ error: "Invalid or expired reset token" });
    } catch (error) {
      console.error("Reset password error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }

  static async changePassword(req: Request, res: Response) {
    try {
      const { currentPassword, newPassword } = req.body;
      const userId = req.user!.userId;

      const [user] = await db
        .select()
        .from(usersTable)
        .where(eq(usersTable.id, userId));

      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }

      const isCurrentPasswordValid = await comparePassword(
        currentPassword,
        user.password
      );
      if (!isCurrentPasswordValid) {
        return res.status(400).json({ error: "Current password is incorrect" });
      }

      const hashedNewPassword = await hashPassword(newPassword);

      await db
        .update(usersTable)
        .set({ password: hashedNewPassword })
        .where(eq(usersTable.id, userId));

      await db
        .delete(userSessionsTable)
        .where(eq(userSessionsTable.userId, userId));

      res.clearCookie("accessToken");
      res.clearCookie("refreshToken");
      res.json({ message: "Password changed successfully" });
    } catch (error) {
      console.error("Change password error:", error);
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
