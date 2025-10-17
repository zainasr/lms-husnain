export const authConfig = {
  jwtSecret: process.env.JWT_SECRET || "jwt123321",
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || "1h",
  refreshTokenExpiresIn: process.env.REFRESH_TOKEN_EXPIRES_IN || "7d",
  emailVerificationExpires: process.env.EMAIL_VERIFICATION_EXPIRES || "24h",
  passwordResetExpires: process.env.PASSWORD_RESET_EXPIRES || "1h",
  saltRounds: 12,
};

if (!authConfig.jwtSecret) {
  throw new Error("JWT_SECRET is required");
}
