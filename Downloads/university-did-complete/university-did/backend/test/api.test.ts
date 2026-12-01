import request from "supertest";
import { describe, expect, it, vi } from "vitest";

// Replace the real Prisma client so these tests need no database.
vi.mock("../src/db", () => ({
  db: {
    adminUser: { findUnique: vi.fn().mockResolvedValue(null) },
    student: { findUnique: vi.fn().mockResolvedValue(null), findFirst: vi.fn().mockResolvedValue(null) },
    otpChallenge: {},
    auditLog: { create: vi.fn() },
  },
}));

import { createApp } from "../src/app";
import { signAdminToken } from "../src/middleware/auth";

const app = createApp();

describe("API basics", () => {
  it("GET /api/health responds ok even when the chain is down", async () => {
    const r = await request(app).get("/api/health");
    expect(r.status).toBe(200);
    expect(r.body.status).toBe("ok");
    expect(r.body.chain.connected).toBe(false);
  });

  it("sets security headers (helmet)", async () => {
    const r = await request(app).get("/api/health");
    expect(r.headers["x-content-type-options"]).toBe("nosniff");
    expect(r.headers["x-powered-by"]).toBeUndefined();
  });

  it("unknown route returns 404 JSON", async () => {
    const r = await request(app).get("/api/nope");
    expect(r.status).toBe(404);
  });
});

describe("admin auth", () => {
  it("rejects admin routes without a token", async () => {
    const r = await request(app).get("/api/admin/students");
    expect(r.status).toBe(401);
  });

  it("rejects a garbage token", async () => {
    const r = await request(app).get("/api/admin/students").set("Authorization", "Bearer abc.def.ghi");
    expect(r.status).toBe(401);
  });

  it("rejects a non-admin role token", async () => {
    const t = signAdminToken({ sub: "1", email: "x@y.z", role: "STUDENT" });
    const r = await request(app).get("/api/admin/students").set("Authorization", `Bearer ${t}`);
    expect(r.status).toBe(403);
  });

  it("login validates input", async () => {
    const r = await request(app).post("/api/admin/login").send({ email: "not-an-email" });
    expect(r.status).toBe(400);
  });

  it("login with unknown user gives a generic 401", async () => {
    const r = await request(app).post("/api/admin/login").send({ email: "nobody@x.edu", password: "whatever" });
    expect(r.status).toBe(401);
    expect(r.body.error).toBe("Invalid email or password");
  });
});

describe("onboarding validation", () => {
  it("rejects a malformed DID", async () => {
    const r = await request(app).post("/api/onboarding/start").send({ enrollmentNumber: "EN1", email: "a@b.co", did: "did:web:evil.com" });
    expect(r.status).toBe(400);
  });

  it("does not reveal whether a student exists", async () => {
    const r = await request(app).post("/api/onboarding/start").send({
      enrollmentNumber: "EN9999999",
      email: "ghost@x.edu",
      did: "did:ethr:hardhat:0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
    });
    expect(r.status).toBe(200);
    expect(r.body.devOtp).toBeUndefined();
  });

  it("claiming an unknown offer returns 404", async () => {
    const r = await request(app).post("/api/offers/aaaaaaaaaaaaaaaaaaaaaaaaaaaa/claim");
    expect(r.status).toBe(404);
  });
});

describe("verifier API", () => {
  it("creates a request, hides the poll token from the wallet view, and guards the result", async () => {
    const c = await request(app).post("/api/verifier/requests").send({ verifierName: "Acme Corp", purpose: "Hiring check", credentialType: "ANY", ttlMinutes: 5 });
    expect(c.status).toBe(201);
    const { request: r, pollToken } = c.body;
    expect(r.nonce).toMatch(/^[0-9a-f]{32}$/);
    expect(pollToken).toBeTruthy();

    const pub = await request(app).get(`/api/verifier/requests/${r.id}`);
    expect(pub.status).toBe(200);
    expect(JSON.stringify(pub.body)).not.toContain(pollToken);

    expect((await request(app).get(`/api/verifier/requests/${r.id}/result`)).status).toBe(403);
    expect((await request(app).get(`/api/verifier/requests/${r.id}/result`).set("X-Poll-Token", "wrong")).status).toBe(403);
    const ok = await request(app).get(`/api/verifier/requests/${r.id}/result`).set("X-Poll-Token", pollToken);
    expect(ok.status).toBe(200);
    expect(ok.body.status).toBe("pending");
  });

  it("validates the request body", async () => {
    const r = await request(app).post("/api/verifier/requests").send({ verifierName: "A", purpose: "x" });
    expect(r.status).toBe(400);
  });

  it("a garbage presentation completes with FAIL, and the request cannot be reused", async () => {
    const c = await request(app).post("/api/verifier/requests").send({ verifierName: "Acme Corp", purpose: "Hiring check" });
    const { request: r, pollToken } = c.body;
    const p1 = await request(app).post(`/api/verifier/requests/${r.id}/present`).send({ presentation: "x".repeat(40) });
    expect(p1.status).toBe(200);
    expect(p1.body.passed).toBe(false);
    const p2 = await request(app).post(`/api/verifier/requests/${r.id}/present`).send({ presentation: "x".repeat(40) });
    expect(p2.status).toBe(409);
    expect(p2.body.code).toBe("REPLAY");
    const res = await request(app).get(`/api/verifier/requests/${r.id}/result`).set("X-Poll-Token", pollToken);
    expect(res.body.status).toBe("completed");
  });

  it("unknown request is 404", async () => {
    expect((await request(app).get("/api/verifier/requests/nope")).status).toBe(404);
  });
});

describe("verifier API: requested claims", () => {
  it("accepts claims that belong to the credential type", async () => {
    const r = await request(app).post("/api/verifier/requests").send({
      verifierName: "Acme Corp", purpose: "Hiring check", credentialType: "UniversityDegreeCredential", requestedClaims: ["degreeCompleted", "cgpa_gte_7_5"],
    });
    expect(r.status).toBe(201);
    expect(r.body.request.requestedClaims).toEqual(["degreeCompleted", "cgpa_gte_7_5"]);
  });
  it("rejects unknown claims or claims without a type", async () => {
    const bad = await request(app).post("/api/verifier/requests").send({ verifierName: "Acme Corp", purpose: "Hiring check", credentialType: "UniversityDegreeCredential", requestedClaims: ["passwordHash"] });
    expect(bad.status).toBe(400);
    const anyType = await request(app).post("/api/verifier/requests").send({ verifierName: "Acme Corp", purpose: "Hiring check", credentialType: "ANY", requestedClaims: ["cgpa"] });
    expect(anyType.status).toBe(400);
  });
});

describe("key rotation relay", () => {
  const sig = { v: 27, r: "0x" + "11".repeat(32), s: "0x" + "22".repeat(32) };
  const did = "did:ethr:hardhat:0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
  const newOwner = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";

  it("refuses to relay for a DID that is not linked to a student (no free gas relay)", async () => {
    const r = await request(app).post("/api/did/rotate-owner").send({ did, newOwner, signature: sig });
    expect(r.status).toBe(403);
    expect(r.body.code).toBe("NOT_LINKED");
  });

  it("validates input", async () => {
    expect((await request(app).post("/api/did/rotate-owner").send({ did: "did:web:x", newOwner, signature: sig })).status).toBe(400);
    expect((await request(app).post("/api/did/rotate-owner").send({ did, newOwner: "0x12", signature: sig })).status).toBe(400);
    expect((await request(app).post("/api/did/rotate-owner").send({ did, newOwner, signature: { ...sig, v: 5 } })).status).toBe(400);
    expect((await request(app).get("/api/did/notanaddress/owner")).status).toBe(400);
    expect((await request(app).get("/api/chain/status/0x1234")).status).toBe(400);
  });
});
