import "dotenv/config";
import fs from "fs";
import path from "path";
import { z } from "zod";

const Env = z.object({
  PORT: z.coerce.number().default(4000),
  NODE_ENV: z.string().default("development"),
  CORS_ORIGINS: z.string().default("http://localhost:5173,http://localhost:5174,http://localhost:5175"),
  DATABASE_URL: z.string().default(""),
  JWT_SECRET: z.string().min(16, "JWT_SECRET must be at least 16 characters"),
  JWT_EXPIRES_IN: z.string().default("8h"),
  RPC_URL: z.string().default("http://127.0.0.1:8545"),
  CHAIN_ID: z.coerce.number().default(31337),
  DID_NETWORK: z.string().default("hardhat"),
  UNIVERSITY_PRIVATE_KEY: z.string().regex(/^0x[0-9a-fA-F]{64}$/, "UNIVERSITY_PRIVATE_KEY must be 0x + 64 hex chars"),
  ISSUER_NAME: z.string().default("Example University"),
  DEPLOYMENTS_FILE: z.string().default("../contracts/deployments/localhost.json"),
  DID_REGISTRY_ADDRESS: z.string().optional(),
  TRUSTED_ISSUER_REGISTRY_ADDRESS: z.string().optional(),
  REVOCATION_REGISTRY_ADDRESS: z.string().optional(),
  DEV_EXPOSE_OTP: z.enum(["true", "false"]).default("false"),
});

const parsed = Env.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid environment configuration:");
  for (const i of parsed.error.issues) console.error(` - ${i.path.join(".")}: ${i.message}`);
  console.error("Copy .env.example to .env and fill it in.");
  process.exit(1);
}
export const env = parsed.data;
export const isProd = env.NODE_ENV === "production";
export const corsOrigins = env.CORS_ORIGINS.split(",").map((s) => s.trim()).filter(Boolean);

export interface Addresses {
  didRegistry: string;
  trustedIssuerRegistry: string;
  revocationRegistry: string;
}

/** Contract addresses: env overrides first, then the deployments JSON written by the deploy script. */
export function loadAddresses(): Addresses {
  let file: any = {};
  const p = path.resolve(process.cwd(), env.DEPLOYMENTS_FILE);
  if (fs.existsSync(p)) file = JSON.parse(fs.readFileSync(p, "utf8"));
  const a = {
    didRegistry: env.DID_REGISTRY_ADDRESS || file.EthereumDIDRegistry,
    trustedIssuerRegistry: env.TRUSTED_ISSUER_REGISTRY_ADDRESS || file.TrustedIssuerRegistry,
    revocationRegistry: env.REVOCATION_REGISTRY_ADDRESS || file.CredentialRevocationRegistry,
  };
  if (!a.didRegistry || !a.trustedIssuerRegistry || !a.revocationRegistry) {
    throw new Error(
      `Contract addresses not found. Run "npm run deploy:local" in /contracts first (expected ${p}).`
    );
  }
  return a as Addresses;
}
