import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { chainStatus, getChain } from "../chain";
import { db } from "../db";
import { env } from "../config";
import { HttpError } from "../errors";
import { generateOtp, hashOtp, otpMatches } from "../services/otp";
import { claimOffer } from "../services/offers";
import { DID_REGEX, issuerDid, linkMessage, signatureProvesDid } from "../services/did";
import { audit } from "../services/audit";
import { ownerInfo, relayChangeOwner } from "../services/rotation";

export const publicRouter = Router();

publicRouter.get("/health", async (_req, res) => {
  res.json({ status: "ok", time: new Date().toISOString(), chain: await chainStatus() });
});

/** Everything a wallet or verifier needs to know about the deployment. */
publicRouter.get("/config", (_req, res, next) => {
  try {
    const c = getChain();
    res.json({
      issuer: { did: issuerDid(), name: env.ISSUER_NAME, address: c.address },
      chain: { id: env.CHAIN_ID, rpcUrl: env.RPC_URL, didNetwork: env.DID_NETWORK },
      contracts: c.addresses,
    });
  } catch (e) {
    next(e);
  }
});

const strictLimiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false });

const OTP_TTL_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 5;

const StartBody = z.object({
  enrollmentNumber: z.string().min(3).max(30),
  email: z.string().email(),
  did: z.string().regex(DID_REGEX, "Invalid did:ethr"),
});

/** Flow A step 1: student asks for an email OTP. Same response whether or not the details match. */
publicRouter.post("/onboarding/start", strictLimiter, async (req, res, next) => {
  try {
    const b = StartBody.parse(req.body);
    const student = await db.student.findUnique({ where: { enrollmentNumber: b.enrollmentNumber } });
    const generic = { message: "If the details match our records, a one-time code has been sent to the registered email." };

    if (!student || student.email.toLowerCase() !== b.email.toLowerCase()) return res.json(generic);
    if (student.did && student.did.toLowerCase() === b.did.toLowerCase()) {
      throw new HttpError(409, "This DID is already linked to your record", "ALREADY_LINKED");
    }

    await db.otpChallenge.deleteMany({ where: { studentId: student.id } });
    const code = generateOtp();
    const challenge = await db.otpChallenge.create({
      data: { studentId: student.id, did: b.did, codeHash: "pending", expiresAt: new Date(Date.now() + OTP_TTL_MS) },
    });
    await db.otpChallenge.update({
      where: { id: challenge.id },
      data: { codeHash: hashOtp(code, `${challenge.id}:${b.did.toLowerCase()}`) },
    });

    // Demo "email": printed to the console. Swap for SMTP in production.
    console.log(`[DEV EMAIL] To: ${student.email} | OTP: ${code} (valid 10 min)`);
    res.json(env.DEV_EXPOSE_OTP === "true" ? { ...generic, devOtp: code } : generic);
  } catch (e) {
    next(e);
  }
});

const VerifyBody = z.object({
  enrollmentNumber: z.string().min(3).max(30),
  did: z.string().regex(DID_REGEX),
  otp: z.string().regex(/^\d{6}$/, "OTP must be 6 digits"),
  // Wallet signature over linkMessage(did, enrollmentNumber, otp): proves the wallet holds the DID key.
  signature: z.string().regex(/^0x[0-9a-fA-F]{130}$/, "Invalid signature"),
});

/** Flow A step 2: check OTP, then link the DID to the student record. */
publicRouter.post("/onboarding/verify", strictLimiter, async (req, res, next) => {
  try {
    const b = VerifyBody.parse(req.body);
    const student = await db.student.findUnique({ where: { enrollmentNumber: b.enrollmentNumber } });
    const bad = new HttpError(400, "Invalid or expired code", "BAD_OTP");
    if (!student) throw bad;

    if (!signatureProvesDid(b.did, linkMessage(b.did, b.enrollmentNumber, b.otp), b.signature)) {
      throw new HttpError(400, "Signature does not prove control of this DID", "BAD_SIGNATURE");
    }

    const ch = await db.otpChallenge.findFirst({ where: { studentId: student.id, consumed: false }, orderBy: { createdAt: "desc" } });
    if (!ch || ch.expiresAt < new Date() || ch.attempts >= MAX_ATTEMPTS) throw bad;
    if (ch.did.toLowerCase() !== b.did.toLowerCase()) throw bad;

    if (!otpMatches(b.otp, `${ch.id}:${b.did.toLowerCase()}`, ch.codeHash)) {
      await db.otpChallenge.update({ where: { id: ch.id }, data: { attempts: { increment: 1 } } });
      throw bad;
    }

    try {
      await db.$transaction([
        db.otpChallenge.update({ where: { id: ch.id }, data: { consumed: true } }),
        db.student.update({ where: { id: student.id }, data: { did: b.did, didLinkedAt: new Date() } }),
      ]);
    } catch (e: any) {
      if (e?.code === "P2002") throw new HttpError(409, "This DID is already linked to another student", "DID_TAKEN");
      throw e;
    }
    const relinked = !!student.did && student.did.toLowerCase() !== b.did.toLowerCase();
    await audit(student.email, relinked ? "DID_RELINKED" : "DID_LINKED", "Student", student.id, { did: b.did, previousDid: student.did ?? null });
    res.json({ linked: true, student: { fullName: student.fullName, enrollmentNumber: student.enrollmentNumber }, did: b.did });
  } catch (e) {
    next(e);
  }
});

/** Wallet claims a credential from a QR/link. One-time: the server forgets it immediately. */
publicRouter.post("/offers/:offerId/claim", strictLimiter, (req, res, next) => {
  try {
    const offerId = z.string().min(20).max(100).parse(req.params.offerId);
    const o = claimOffer(offerId);
    if (!o) throw new HttpError(404, "Offer not found, expired, or already claimed", "OFFER_GONE");
    res.json({ credential: o.jwt, format: "jwt_vc" });
  } catch (e) {
    next(e);
  }
});

/* ------------------------------------------------------------------ */
/* Read-only chain helpers for the wallet + gasless key rotation        */
/* ------------------------------------------------------------------ */

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const HASH32 = /^0x[0-9a-fA-F]{64}$/;

/** Is this credential hash anchored / revoked? (Public chain data; reveals nothing about who verified it.) */
publicRouter.get("/chain/status/:hash", async (req, res, next) => {
  try {
    const hash = z.string().regex(HASH32, "Invalid hash").parse(req.params.hash);
    const r = await getChain().revocation.getRecord(hash);
    res.json({ anchored: r.issuer !== "0x0000000000000000000000000000000000000000", revoked: r.revoked as boolean });
  } catch (e) {
    next(e);
  }
});

/** Current controller key of a did:ethr identity and the registry nonce (the wallet needs both to sign a rotation). */
publicRouter.get("/did/:address/owner", async (req, res, next) => {
  try {
    const address = z.string().regex(ADDRESS, "Invalid address").parse(req.params.address);
    const i = await ownerInfo(address);
    res.json({ owner: i.owner, nonce: i.nonce.toString(), registry: i.registry });
  } catch (e) {
    next(e);
  }
});

const RotateBody = z.object({
  did: z.string().regex(DID_REGEX, "Invalid did:ethr"),
  newOwner: z.string().regex(ADDRESS, "Invalid address"),
  signature: z.object({ v: z.number().int().min(27).max(28), r: z.string().regex(HASH32), s: z.string().regex(HASH32) }),
});

/** Relays a wallet-signed owner change. Only DIDs linked to a student are served (prevents using us as a free gas relay). */
publicRouter.post("/did/rotate-owner", strictLimiter, async (req, res, next) => {
  try {
    const b = RotateBody.parse(req.body);
    const student = await db.student.findFirst({ where: { did: { equals: b.did, mode: "insensitive" } } });
    if (!student) throw new HttpError(403, "This DID is not linked to a student record", "NOT_LINKED");
    const identity = b.did.split(":").pop() as string;
    const txHash = await relayChangeOwner(identity, b.newOwner, b.signature);
    await audit(student.email, "DID_KEY_ROTATED", "Student", student.id, { did: b.did, newOwner: b.newOwner, txHash });
    res.json({ rotated: true, txHash });
  } catch (e) {
    next(e);
  }
});
