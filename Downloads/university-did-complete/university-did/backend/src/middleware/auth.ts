import { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config";
import { HttpError } from "../errors";

export interface AdminClaims {
  sub: string;
  email: string;
  role: string;
}

declare module "express-serve-static-core" {
  interface Request {
    admin?: AdminClaims;
  }
}

export function signAdminToken(c: AdminClaims): string {
  return jwt.sign({ email: c.email, role: c.role }, env.JWT_SECRET, {
    subject: c.sub,
    algorithm: "HS256",
    expiresIn: env.JWT_EXPIRES_IN as any,
  });
}

export function requireAdmin(req: Request, _res: Response, next: NextFunction) {
  const h = req.headers.authorization;
  if (!h?.startsWith("Bearer ")) return next(new HttpError(401, "Missing bearer token"));
  try {
    const p = jwt.verify(h.slice(7), env.JWT_SECRET, { algorithms: ["HS256"] }) as jwt.JwtPayload;
    if (p.role !== "ADMIN") return next(new HttpError(403, "Admin role required"));
    req.admin = { sub: String(p.sub), email: String(p.email), role: String(p.role) };
    next();
  } catch {
    next(new HttpError(401, "Invalid or expired token"));
  }
}
