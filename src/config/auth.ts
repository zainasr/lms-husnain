export const authConfig = {
  jwtSecret: process.env.JWT_SECRET!,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || "1h",
  refreshTokenExpiresIn: process.env.REFRESH_TOKEN_EXPIRES_IN || "7d",
  saltRounds: 12,
};

if (!authConfig.jwtSecret) {
  throw new Error("JWT_SECRET is required");
}
