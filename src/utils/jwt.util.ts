import jwt from "jsonwebtoken";

const JWT_SECRET = process.env.JWT_SECRET || "skelas-development-secret-key-must-be-changed";
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || "7d";

/**
 * Generate a JWT token with tenant context
 * 
 * @param payload - Payload containing userId, institutionId, and role
 * @returns Signed JWT token
 */
export const generateToken = (payload: {
  userId: string;
  institutionId: string;
  role: string;
}): string => {
  return jwt.sign(payload, JWT_SECRET, {
    expiresIn: JWT_EXPIRES_IN as any,
  });
};

/**
 * Verify a JWT token and extract tenant context
 * 
 * @param token - JWT token string
 * @returns Decoded payload or null if invalid
 */
export const verifyToken = (token: string): {
  userId: string;
  institutionId: string;
  role: string;
} | null => {
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as {
      userId: string;
      institutionId: string;
      role: string;
    };
    return decoded;
  } catch (error) {
    return null;
  }
};

/**
 * Extract token from Authorization header
 */
export const extractTokenFromHeader = (header: string | undefined): string | null => {
  if (!header) return null;

  const parts = header.split(" ");
  if (parts.length === 2 && parts[0] === "Bearer") {
    return parts[1];
  }

  return null;
};