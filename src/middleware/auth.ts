import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { eq } from "drizzle-orm";
import { authConfig } from "../config/auth";
import { JWTPayload } from "../types/auth";
import { db } from "../config/database";
import { usersTable, userSessionsTable } from "../db/schema";

declare global {
  namespace Express {
    interface Request {
      user?: JWTPayload;
    }
  }
}

export const authenticateToken = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    let accessToken = req.cookies?.accessToken;
    const refreshToken = req.cookies?.refreshToken;

    if (!accessToken && !refreshToken) {
      return res.status(401).json({ error: "Authentication required" });
    }

    if (accessToken) {
      try {
        const decoded = jwt.verify(
          accessToken,
          authConfig.jwtSecret
        ) as JWTPayload;
        req.user = decoded;
        return next();
      } catch (err) {
        if (!refreshToken) {
          return res.status(401).json({ error: "Token expired" });
        }
      }
    }

    if (refreshToken) {
      const [session] = await db
        .select()
        .from(userSessionsTable)
        .where(eq(userSessionsTable.refreshToken, refreshToken));

      if (!session || session.expiresAt < new Date()) {
        res.clearCookie("accessToken");
        res.clearCookie("refreshToken");
        return res.status(401).json({ error: "Session expired" });
      }

      const [user] = await db
        .select()
        .from(usersTable)
        .where(eq(usersTable.id, session.userId));

      if (!user || !user.isActive) {
        return res.status(401).json({ error: "User not found or inactive" });
      }

      const newAccessToken = jwt.sign(
        { userId: user.id, email: user.email, role: user.role },
        authConfig.jwtSecret,
        { expiresIn: "1hr" }
      );

      res.cookie("accessToken", newAccessToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "strict",
        maxAge: 60 * 60 * 1000,
      });

      req.user = { userId: user.id, email: user.email, role: user.role };
      next();
    }
  } catch (error) {
    console.error("Auth middleware error:", error);
    res.status(500).json({ error: "Authentication error" });
  }
};

export const authorizeRole = (roles: string[]) => {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ error: "Authentication required" });
    }

    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: "Insufficient permissions" });
    }

    next();
  };
};
