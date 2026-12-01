import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { HttpError } from "../errors";
import { CLAIMS_BY_TYPE } from "../services/credentials";
import { createRequest, getRequest, publicView, safeEqual } from "../services/requests";
import { chainDeps, verifyPresentation } from "../services/verify";

/**
 * Verifier role (employer). Deliberately separate from the university's admin code:
 * it has no database access and checks everything from the credential itself plus the public chain.
 * In a real deployment the employer would run this service; here it is hosted next to the demo backend.
 */
export const verifierRouter = Router();

const VC_TYPE_NAMES = ["UniversityDegreeCredential", "SemesterMarksheetCredential", "StudentIdCredential", "BonafideCertificateCredential"];

const createLimiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: 60, standardHeaders: true, legacyHeaders: false });
const presentLimiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: 60, standardHeaders: true, legacyHeaders: false });

const CreateBody = z.object({
  verifierName: z.string().trim().min(2).max(80),
  purpose: z.string().trim().min(3).max(200),
  credentialType: z.enum(["ANY", ...(VC_TYPE_NAMES as [string, ...string[]])]).default("ANY"),
  requestedClaims: z.array(z.string().regex(/^[A-Za-z0-9_]{1,40}$/)).max(20).default([]),
  ttlMinutes: z.number().int().min(1).max(30).default(5),
}).refine(
  (b) => b.requestedClaims.length === 0 || (b.credentialType !== "ANY" && b.requestedClaims.every((c) => CLAIMS_BY_TYPE[b.credentialType]?.includes(c))),
  { message: "requestedClaims must belong to the chosen credential type" }
);

verifierRouter.post("/requests", createLimiter, (req, res, next) => {
  try {
    const b = CreateBody.parse(req.body);
    const r = createRequest(b);
    res.status(201).json({ request: publicView(r), pollToken: r.pollToken });
  } catch (e) {
    next(e);
  }
});

/** Wallet fetches this after scanning the QR code to show the student what is being asked. */
verifierRouter.get("/requests/:id", (req, res, next) => {
  try {
    const r = getRequest(req.params.id);
    if (!r) throw new HttpError(404, "Request not found or expired");
    res.json({ request: publicView(r) });
  } catch (e) {
    next(e);
  }
});

/** Wallet submits the signed Verifiable Presentation. The request is single-use. */
verifierRouter.post("/requests/:id/present", presentLimiter, async (req, res, next) => {
  try {
    const { presentation } = z.object({ presentation: z.string().min(20).max(60_000) }).parse(req.body);
    const r = getRequest(req.params.id);
    if (!r) throw new HttpError(404, "Request not found or expired");
    if (r.used) throw new HttpError(409, "This request was already used. Replay rejected.", "REPLAY");

    const result = await verifyPresentation(presentation, r, chainDeps());
    r.used = true; // consumed on first attempt, pass or fail
    r.status = "completed";
    r.result = result;
    res.json({ passed: result.passed, reason: result.reason, checks: result.checks });
  } catch (e) {
    next(e);
  }
});

/** Verifier portal polls this with its secret token. */
verifierRouter.get("/requests/:id/result", (req, res, next) => {
  try {
    const r = getRequest(req.params.id);
    if (!r) throw new HttpError(404, "Request not found or expired");
    const token = String(req.headers["x-poll-token"] ?? "");
    if (!safeEqual(token, r.pollToken)) throw new HttpError(403, "Invalid poll token");
    const expired = r.status === "pending" && Date.now() > r.expiresAt;
    res.json({ status: expired ? "expired" : r.status, request: publicView(r), result: r.result ?? null });
  } catch (e) {
    next(e);
  }
});
