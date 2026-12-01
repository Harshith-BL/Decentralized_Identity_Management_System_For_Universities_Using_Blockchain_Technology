import bcrypt from "bcryptjs";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { db } from "../db";
import { HttpError } from "../errors";
import { requireAdmin, signAdminToken } from "../middleware/auth";
import { audit } from "../services/audit";
import { CREDENTIAL_TYPES } from "../services/credentials";
import { issueAndRecord, revokeAndRecord } from "../services/issuance";
import { createOffer } from "../services/offers";

export const adminRouter = Router();

const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false });

// Real bcrypt hash computed once, used to keep login timing similar when the email does not exist.
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 12);

adminRouter.post("/login", loginLimiter, async (req, res, next) => {
  try {
    const { email, password } = z.object({ email: z.string().email(), password: z.string().min(1).max(200) }).parse(req.body);
    const user = await db.adminUser.findUnique({ where: { email: email.toLowerCase() } });
    const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !ok) throw new HttpError(401, "Invalid email or password");
    const token = signAdminToken({ sub: user.id, email: user.email, role: user.role });
    res.json({ token, admin: { id: user.id, email: user.email, role: user.role } });
  } catch (e) {
    next(e);
  }
});

// Everything below needs a valid admin JWT.
adminRouter.use(requireAdmin);

adminRouter.get("/students", async (_req, res, next) => {
  try {
    const students = await db.student.findMany({ orderBy: { enrollmentNumber: "asc" } });
    res.json({ students });
  } catch (e) {
    next(e);
  }
});

const StudentBody = z.object({
  enrollmentNumber: z.string().min(3).max(30),
  fullName: z.string().min(2).max(100),
  email: z.string().email(),
  program: z.string().min(2).max(100),
  department: z.string().min(2).max(50),
  admissionYear: z.number().int().min(1990).max(2100),
  graduationYear: z.number().int().min(1990).max(2100).nullable().optional(),
  cgpa: z.number().min(0).max(10),
});

adminRouter.post("/students", async (req, res, next) => {
  try {
    const b = StudentBody.parse(req.body);
    const student = await db.student.create({ data: { ...b, email: b.email.toLowerCase() } });
    await audit(req.admin!.email, "STUDENT_CREATED", "Student", student.id, { enrollmentNumber: b.enrollmentNumber });
    res.status(201).json({ student });
  } catch (e: any) {
    if (e?.code === "P2002") return next(new HttpError(409, "Enrollment number or email already exists"));
    next(e);
  }
});

const IssueBody = z
  .object({
    studentId: z.string().uuid(),
    type: z.enum(CREDENTIAL_TYPES),
    format: z.enum(["sd_jwt", "jwt_vc"]).default("sd_jwt"),
    semester: z.number().int().min(1).max(12).optional(),
    sgpa: z.number().min(0).max(10).optional(),
    subjects: z
      .array(z.object({ code: z.string(), name: z.string(), marks: z.number().min(0), maxMarks: z.number().min(1) }))
      .max(20)
      .optional(),
  })
  .refine((b) => b.type !== "MARKSHEET" || (b.semester !== undefined && b.sgpa !== undefined), {
    message: "MARKSHEET requires semester and sgpa",
  });

adminRouter.post("/credentials", async (req, res, next) => {
  try {
    const b = IssueBody.parse(req.body);
    const { row, token } = await issueAndRecord({
      studentId: b.studentId,
      type: b.type,
      format: b.format,
      extra: { semester: b.semester, sgpa: b.sgpa, subjects: b.subjects },
      actorEmail: req.admin!.email,
    });
    const offer = createOffer(token, row.id);
    res.status(201).json({
      credential: row,
      offer: {
        offerId: offer.offerId,
        expiresAt: offer.expiresAt,
        // Encoded in the QR code / link shown to the student.
        offerUri: `university-did://offer?id=${offer.offerId}`,
        claimPath: `/api/offers/${offer.offerId}/claim`,
      },
    });
  } catch (e) {
    next(e);
  }
});

adminRouter.get("/credentials", async (_req, res, next) => {
  try {
    const credentials = await db.issuedCredential.findMany({
      orderBy: { issuedAt: "desc" },
      include: { student: { select: { fullName: true, enrollmentNumber: true } } },
    });
    res.json({ credentials });
  } catch (e) {
    next(e);
  }
});

adminRouter.post("/credentials/:id/revoke", async (req, res, next) => {
  try {
    const { reason } = z.object({ reason: z.string().min(3).max(200) }).parse(req.body);
    const id = z.string().uuid().parse(req.params.id);
    res.json({ credential: await revokeAndRecord(id, reason, req.admin!.email) });
  } catch (e) {
    next(e);
  }
});

adminRouter.get("/audit", async (_req, res, next) => {
  try {
    const logs = await db.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 200 });
    res.json({ logs });
  } catch (e) {
    next(e);
  }
});
