// PriorityOracle.test.ts

import { describe, it, expect, beforeEach } from "vitest";
import { buffCV, principalCV } from "@stacks/transactions";

const ERR_NOT_AUTHORIZED = 100;
const ERR_ORACLE_NOT_REGISTERED = 101;
const ERR_INVALID_PRIORITY = 102;
const ERR_USER_ALREADY_VERIFIED = 103;
const ERR_VERIFICATION_EXPIRED = 104;
const ERR_INVALID_PROOF = 105;
const ERR_PROOF_NOT_FOUND = 106;

const PRIORITY_CRITICAL = 4;
const PRIORITY_HIGH = 3;
const PRIORITY_MEDIUM = 2;
const PRIORITY_LOW = 1;

interface Verification {
  priority: number;
  verifiedBy: string;
  timestamp: number;
  proofHash: Uint8Array;
  expiresAt: number;
  active: boolean;
}

class PriorityOracleMock {
  state = {
    oracleAdmin: "ST1ADMIN",
    verificationFee: 1000,
    proofExpiryBlocks: 10080,
    registeredOracles: new Set<string>(),
    userVerifications: new Map<string, Verification>(),
    proofIndex: new Map<string, string>(),
  };
  blockHeight = 1000;
  caller = "ST1ADMIN";

  reset() {
    this.state = {
      oracleAdmin: "ST1ADMIN",
      verificationFee: 1000,
      proofExpiryBlocks: 10080,
      registeredOracles: new Set(),
      userVerifications: new Map(),
      proofIndex: new Map(),
    };
    this.blockHeight = 1000;
    this.caller = "ST1ADMIN";
  }

  isOracle(oracle: string): boolean {
    return this.state.registeredOracles.has(oracle);
  }

  registerOracle(oracle: string): {
    ok: boolean;
    value: boolean;
    error?: number;
  } {
    if (this.caller !== this.state.oracleAdmin)
      return { ok: false, error: ERR_NOT_AUTHORIZED };
    this.state.registeredOracles.add(oracle);
    return { ok: true, value: true };
  }

  submitVerification(
    user: string,
    priority: number,
    proofHash: Uint8Array
  ): { ok: boolean; value: boolean; error?: number } {
    if (!this.state.registeredOracles.has(this.caller))
      return { ok: false, error: ERR_ORACLE_NOT_REGISTERED };
    if (priority < 1 || priority > 4)
      return { ok: false, error: ERR_INVALID_PRIORITY };
    if (this.state.userVerifications.has(user))
      return { ok: false, error: ERR_USER_ALREADY_VERIFIED };

    const expiresAt = this.blockHeight + this.state.proofExpiryBlocks;
    const key = proofHash.toString();
    this.state.userVerifications.set(user, {
      priority,
      verifiedBy: this.caller,
      timestamp: this.blockHeight,
      proofHash,
      expiresAt,
      active: true,
    });
    this.state.proofIndex.set(key, user);
    return { ok: true, value: true };
  }

  isVerificationActive(user: string): boolean {
    const v = this.state.userVerifications.get(user);
    return !!v && v.active && this.blockHeight <= v.expiresAt;
  }

  getActivePriority(user: string): number | null {
    const v = this.state.userVerifications.get(user);
    if (v && v.active && this.blockHeight <= v.expiresAt) return v.priority;
    return null;
  }

  revokeVerification(user: string): {
    ok: boolean;
    value: boolean;
    error?: number;
  } {
    const v = this.state.userVerifications.get(user);
    if (!v) return { ok: false, error: ERR_PROOF_NOT_FOUND };
    if (this.caller !== v.verifiedBy && this.caller !== this.state.oracleAdmin)
      return { ok: false, error: ERR_NOT_AUTHORIZED };
    v.active = false;
    return { ok: true, value: true };
  }
}

describe("PriorityOracle", () => {
  let oracle: PriorityOracleMock;

  beforeEach(() => {
    oracle = new PriorityOracleMock();
    oracle.reset();
  });

  it("registers oracle by admin", () => {
    const result = oracle.registerOracle("ST1ORACLE");
    expect(result.ok).toBe(true);
    expect(oracle.state.registeredOracles.has("ST1ORACLE")).toBe(true);
  });

  it("rejects non-admin oracle registration", () => {
    oracle.caller = "ST2HACKER";
    const result = oracle.registerOracle("ST2ORACLE");
    expect(result.ok).toBe(false);
    expect(result.error).toBe(ERR_NOT_AUTHORIZED);
  });

  it("submits verification successfully", () => {
    oracle.registerOracle("ST1ORACLE");
    oracle.caller = "ST1ORACLE";
    const proof = new TextEncoder().encode("hospital-cert-123");
    const result = oracle.submitVerification(
      "ST1HOSPITAL",
      PRIORITY_CRITICAL,
      proof
    );
    expect(result.ok).toBe(true);
    expect(oracle.isVerificationActive("ST1HOSPITAL")).toBe(true);
    expect(oracle.getActivePriority("ST1HOSPITAL")).toBe(PRIORITY_CRITICAL);
  });

  it("rejects duplicate verification", () => {
    oracle.registerOracle("ST1ORACLE");
    oracle.caller = "ST1ORACLE";
    const proof = new TextEncoder().encode("cert-1");
    oracle.submitVerification("ST1USER", PRIORITY_HIGH, proof);
    const result = oracle.submitVerification("ST1USER", PRIORITY_HIGH, proof);
    expect(result.ok).toBe(false);
    expect(result.error).toBe(ERR_USER_ALREADY_VERIFIED);
  });

  it("expires verification after duration", () => {
    oracle.registerOracle("ST1ORACLE");
    oracle.caller = "ST1ORACLE";
    oracle.submitVerification(
      "ST1USER",
      PRIORITY_MEDIUM,
      new TextEncoder().encode("proof")
    );
    oracle.blockHeight += 10081;
    expect(oracle.isVerificationActive("ST1USER")).toBe(false);
    expect(oracle.getActivePriority("ST1USER")).toBe(null);
  });

  it("revokes verification by issuer or admin", () => {
    oracle.registerOracle("ST1ORACLE");
    oracle.caller = "ST1ORACLE";
    oracle.submitVerification(
      "ST1USER",
      PRIORITY_LOW,
      new TextEncoder().encode("p")
    );
    oracle.caller = "ST1ORACLE";
    const result = oracle.revokeVerification("ST1USER");
    expect(result.ok).toBe(true);
    expect(oracle.isVerificationActive("ST1USER")).toBe(false);
  });

  it("rejects revocation by unauthorized", () => {
    oracle.registerOracle("ST1ORACLE");
    oracle.caller = "ST1ORACLE";
    oracle.submitVerification(
      "ST1USER",
      PRIORITY_LOW,
      new TextEncoder().encode("p")
    );
    oracle.caller = "ST2HACKER";
    const result = oracle.revokeVerification("ST1USER");
    expect(result.ok).toBe(false);
    expect(result.error).toBe(ERR_NOT_AUTHORIZED);
  });
});
