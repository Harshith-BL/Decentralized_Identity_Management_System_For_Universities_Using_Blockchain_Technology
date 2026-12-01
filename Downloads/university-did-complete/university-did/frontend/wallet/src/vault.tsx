import { ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { PBKDF2_ITERATIONS, decryptJson, deriveKey, encryptJson, fromB64, randomBytes, toB64 } from "./crypto";
import { kvDelete, kvGet, kvSet } from "./storage";

export interface TimelineEvent {
  id: string;
  at: string;
  kind: "wallet_created" | "wallet_restored" | "did_linked" | "issued" | "shared" | "revoked" | "keys_rotated";
  title: string;
  detail?: string;
  credentialId?: string;
}

export interface StoredCredential {
  id: string;
  jwt: string;
  hash: string;
  type: string;
  issuer: string;
  subject: Record<string, unknown>;
  issuedAt: string;
  expiresAt: string | null;
  claimedAt: string;
  format?: "jwt_vc" | "sd_jwt"; // sd_jwt = selective disclosure
  revokedAt?: string | null; // set once the wallet has seen the university revoke it
}

export interface VaultData {
  mnemonic: string;
  did: string;
  address: string;
  linked: { enrollmentNumber: string; at: string } | null;
  credentials: StoredCredential[];
  timeline: TimelineEvent[];
}

interface StoredVault {
  v: 1;
  salt: string;
  iterations: number;
  iv: string;
  ct: string;
  did: string; // public, so we can show it on the lock screen
  address: string;
}

type Status = "loading" | "empty" | "locked" | "unlocked";

interface VaultCtx {
  status: Status;
  publicDid: string | null;
  data: VaultData | null;
  createWallet: (password: string, init: { mnemonic: string; did: string; address: string }, kind: "created" | "restored") => Promise<void>;
  unlock: (password: string) => Promise<void>;
  lock: () => void;
  update: (fn: (d: VaultData) => VaultData) => Promise<void>;
  verifyPassword: (password: string) => Promise<boolean>;
  destroy: () => Promise<void>;
}

const Ctx = createContext<VaultCtx>(null as unknown as VaultCtx);
export const useVault = () => useContext(Ctx);

const KEY = "vault";
const IDLE_MS = 5 * 60 * 1000;

export const newEvent = (kind: TimelineEvent["kind"], title: string, extra: Partial<TimelineEvent> = {}): TimelineEvent => ({
  id: crypto.randomUUID(),
  at: new Date().toISOString(),
  kind,
  title,
  ...extra,
});

export function VaultProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>("loading");
  const [publicDid, setPublicDid] = useState<string | null>(null);
  const [data, setData] = useState<VaultData | null>(null);

  // The decryption key lives only in memory while the wallet is unlocked.
  const keyRef = useRef<CryptoKey | null>(null);
  const saltRef = useRef<string>("");
  const itersRef = useRef<number>(PBKDF2_ITERATIONS);
  const dataRef = useRef<VaultData | null>(null);

  useEffect(() => {
    kvGet<StoredVault>(KEY)
      .then((v) => {
        if (v) {
          setPublicDid(v.did);
          setStatus("locked");
        } else setStatus("empty");
      })
      .catch(() => setStatus("empty"));
  }, []);

  const persist = useCallback(async (d: VaultData) => {
    if (!keyRef.current) throw new Error("Wallet is locked");
    const { iv, ct } = await encryptJson(keyRef.current, d);
    const rec: StoredVault = { v: 1, salt: saltRef.current, iterations: itersRef.current, iv, ct, did: d.did, address: d.address };
    await kvSet(KEY, rec);
  }, []);

  const lock = useCallback(() => {
    keyRef.current = null;
    dataRef.current = null;
    setData(null);
    setStatus((s) => (s === "unlocked" ? "locked" : s));
  }, []);

  const createWallet: VaultCtx["createWallet"] = useCallback(
    async (password, init, kind) => {
      const salt = randomBytes(16);
      saltRef.current = toB64(salt);
      itersRef.current = PBKDF2_ITERATIONS;
      keyRef.current = await deriveKey(password, salt, itersRef.current);
      const d: VaultData = {
        mnemonic: init.mnemonic,
        did: init.did,
        address: init.address,
        linked: null,
        credentials: [],
        timeline: [newEvent(kind === "created" ? "wallet_created" : "wallet_restored", kind === "created" ? "Wallet created" : "Wallet restored from recovery phrase", { detail: init.did })],
      };
      await persist(d);
      dataRef.current = d;
      setData(d);
      setPublicDid(d.did);
      setStatus("unlocked");
    },
    [persist]
  );

  const unlock: VaultCtx["unlock"] = useCallback(async (password) => {
    const rec = await kvGet<StoredVault>(KEY);
    if (!rec) throw new Error("No wallet found on this device.");
    const key = await deriveKey(password, fromB64(rec.salt), rec.iterations);
    let d: VaultData;
    try {
      d = await decryptJson<VaultData>(key, rec.iv, rec.ct);
    } catch {
      throw new Error("Wrong password.");
    }
    keyRef.current = key;
    saltRef.current = rec.salt;
    itersRef.current = rec.iterations;
    dataRef.current = d;
    setData(d);
    setStatus("unlocked");
  }, []);

  const update: VaultCtx["update"] = useCallback(
    async (fn) => {
      if (!dataRef.current) throw new Error("Wallet is locked");
      const next = fn(dataRef.current);
      await persist(next);
      dataRef.current = next;
      setData(next);
    },
    [persist]
  );

  const verifyPassword: VaultCtx["verifyPassword"] = useCallback(async (password) => {
    const rec = await kvGet<StoredVault>(KEY);
    if (!rec) return false;
    try {
      await decryptJson(await deriveKey(password, fromB64(rec.salt), rec.iterations), rec.iv, rec.ct);
      return true;
    } catch {
      return false;
    }
  }, []);

  const destroy = useCallback(async () => {
    await kvDelete(KEY);
    keyRef.current = null;
    dataRef.current = null;
    setData(null);
    setPublicDid(null);
    setStatus("empty");
  }, []);

  // Auto-lock after 5 minutes without activity.
  useEffect(() => {
    if (status !== "unlocked") return;
    let t = window.setTimeout(lock, IDLE_MS);
    const reset = () => {
      window.clearTimeout(t);
      t = window.setTimeout(lock, IDLE_MS);
    };
    const evs = ["mousemove", "keydown", "click", "touchstart"];
    evs.forEach((e) => window.addEventListener(e, reset));
    return () => {
      window.clearTimeout(t);
      evs.forEach((e) => window.removeEventListener(e, reset));
    };
  }, [status, lock]);

  const value = useMemo(
    () => ({ status, publicDid, data, createWallet, unlock, lock, update, verifyPassword, destroy }),
    [status, publicDid, data, createWallet, unlock, lock, update, verifyPassword, destroy]
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
