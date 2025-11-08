// EmergencyDeclaration.test.ts

import { describe, it, expect, beforeEach } from "vitest";

const ERR_NOT_AUTHORIZED = 100;
const ERR_EMERGENCY_ALREADY_ACTIVE = 101;
const ERR_EMERGENCY_NOT_ACTIVE = 102;
const ERR_INVALID_LOCATION = 103;
const ERR_INVALID_DURATION = 104;
const ERR_ORACLE_NOT_SET = 105;
const ERR_INVALID_DISASTER_TYPE = 106;
const ERR_DECLARATION_EXPIRED = 107;
const ERR_INSUFFICIENT_VOTES = 108;

const DISASTER_HURRICANE = 1;
const DISASTER_EARTHQUAKE = 2;
const DISASTER_FLOOD = 3;
const DISASTER_WILDFIRE = 4;
const DISASTER_BLACKOUT = 5;

interface Declaration {
  disasterType: number;
  location: string;
  severity: number;
  durationBlocks: number;
  timestamp: number;
  declaredBy: string;
  status: string;
  voteCount: number;
}

class EmergencyDeclarationMock {
  state = {
    emergencyActive: false,
    currentDeclarationId: 0,
    oracleContract: null as string | null,
    governanceQuorum: 3,
    minVotesRequired: 2,
    declarations: new Map<number, Declaration>(),
    voterRecords: new Map<string, boolean>(),
  };
  blockHeight = 1000;
  caller = "ST1PROPOSER";

  reset() {
    this.state = {
      emergencyActive: false,
      currentDeclarationId: 0,
      oracleContract: null,
      governanceQuorum: 3,
      minVotesRequired: 2,
      declarations: new Map(),
      voterRecords: new Map(),
    };
    this.blockHeight = 1000;
    this.caller = "ST1PROPOSER";
  }

  setOracle(oracle: string): { ok: boolean; value: boolean; error?: number } {
    if (this.state.oracleContract !== null)
      return { ok: false, error: ERR_NOT_AUTHORIZED };
    this.state.oracleContract = oracle;
    return { ok: true, value: true };
  }

  proposeDeclaration(
    disasterType: number,
    location: string,
    severity: number,
    durationBlocks: number
  ): { ok: boolean; value?: number; error?: number } {
    if (this.state.emergencyActive)
      return { ok: false, error: ERR_EMERGENCY_ALREADY_ACTIVE };
    if (![1, 2, 3, 4, 5].includes(disasterType))
      return { ok: false, error: ERR_INVALID_DISASTER_TYPE };
    if (!location || location.length === 0 || location.length > 100)
      return { ok: false, error: ERR_INVALID_LOCATION };
    if (severity < 1 || severity > 5) return { ok: false, error: 102 };
    if (durationBlocks < 24 || durationBlocks > 10080)
      return { ok: false, error: ERR_INVALID_DURATION };

    const id = this.state.currentDeclarationId + 1;
    this.state.declarations.set(id, {
      disasterType,
      location,
      severity,
      durationBlocks,
      timestamp: this.blockHeight,
      declaredBy: this.caller,
      status: "proposed",
      voteCount: 1,
    });
    this.state.voterRecords.set(`${id}-${this.caller}`, true);
    this.state.currentDeclarationId = id;
    return { ok: true, value: id };
  }

  voteOnDeclaration(declarationId: number): {
    ok: boolean;
    value: boolean;
    error?: number;
  } {
    const decl = this.state.declarations.get(declarationId);
    if (!decl) return { ok: false, error: 104 };
    if (decl.status !== "proposed") return { ok: false, error: 120 };
    if (this.state.voterRecords.get(`${declarationId}-${this.caller}`))
      return { ok: false, error: 105 };

    const newCount = decl.voteCount + 1;
    this.state.voterRecords.set(`${declarationId}-${this.caller}`, true);
    decl.voteCount = newCount;

    if (newCount >= this.state.minVotesRequired) {
      this.state.emergencyActive = true;
      decl.status = "active";
      return { ok: true, value: true };
    }
    return { ok: true, value: false };
  }

  endEmergency(): { ok: boolean; value: boolean; error?: number } {
    if (!this.state.emergencyActive)
      return { ok: false, error: ERR_EMERGENCY_NOT_ACTIVE };
    const decl = this.state.declarations.get(this.state.currentDeclarationId);
    if (!decl) return { ok: false, error: 104 };
    if (this.blockHeight < decl.timestamp + decl.durationBlocks)
      return { ok: false, error: ERR_DECLARATION_EXPIRED };

    this.state.emergencyActive = false;
    decl.status = "ended";
    return { ok: true, value: true };
  }

  getActiveStatus() {
    return {
      active: this.state.emergencyActive,
      currentId: this.state.currentDeclarationId,
    };
  }
}

describe("EmergencyDeclaration", () => {
  let contract: EmergencyDeclarationMock;

  beforeEach(() => {
    contract = new EmergencyDeclarationMock();
    contract.reset();
  });

  it("sets oracle once", () => {
    const res1 = contract.setOracle("ST1ORACLE");
    expect(res1.ok).toBe(true);
    const res2 = contract.setOracle("ST2ORACLE");
    expect(res2.ok).toBe(false);
    expect(res2.error).toBe(ERR_NOT_AUTHORIZED);
  });

  it("proposes declaration with valid params", () => {
    const result = contract.proposeDeclaration(
      DISASTER_HURRICANE,
      "Coastal City",
      4,
      168
    );
    expect(result.ok).toBe(true);
    expect(result.value).toBe(1);
    expect(contract.state.currentDeclarationId).toBe(1);
    const decl = contract.state.declarations.get(1);
    expect(decl?.disasterType).toBe(DISASTER_HURRICANE);
    expect(decl?.status).toBe("proposed");
    expect(decl?.voteCount).toBe(1);
  });

  it("rejects proposal during active emergency", () => {
    contract.state.emergencyActive = true;
    const result = contract.proposeDeclaration(
      DISASTER_FLOOD,
      "River Valley",
      3,
      72
    );
    expect(result.ok).toBe(false);
    expect(result.error).toBe(ERR_EMERGENCY_ALREADY_ACTIVE);
  });

  it("activates emergency after quorum", () => {
    contract.proposeDeclaration(DISASTER_EARTHQUAKE, "Downtown", 5, 240);
    contract.caller = "ST2VOTER";
    const vote1 = contract.voteOnDeclaration(1);
    expect(vote1.ok).toBe(true);
    expect(vote1.value).toBe(true);
    expect(contract.state.emergencyActive).toBe(true);
    const decl = contract.state.declarations.get(1);
    expect(decl?.status).toBe("active");
  });

  it("ends emergency after duration", () => {
    contract.proposeDeclaration(DISASTER_BLACKOUT, "Grid Zone", 3, 48);
    contract.caller = "ST2VOTER";
    contract.voteOnDeclaration(1);
    contract.blockHeight += 50;
    const result = contract.endEmergency();
    expect(result.ok).toBe(true);
    expect(contract.state.emergencyActive).toBe(false);
    const decl = contract.state.declarations.get(1);
    expect(decl?.status).toBe("ended");
  });

  it("rejects early termination", () => {
    contract.proposeDeclaration(DISASTER_FLOOD, "Valley", 2, 100);
    contract.caller = "ST2VOTER";
    contract.voteOnDeclaration(1);
    const result = contract.endEmergency();
    expect(result.ok).toBe(false);
    expect(result.error).toBe(ERR_DECLARATION_EXPIRED);
  });

  it("returns correct active status", () => {
    const status1 = contract.getActiveStatus();
    expect(status1.active).toBe(false);
    expect(status1.currentId).toBe(0);

    contract.proposeDeclaration(DISASTER_HURRICANE, "Coast", 4, 96);
    contract.caller = "ST2VOTER";
    contract.voteOnDeclaration(1);
    const status2 = contract.getActiveStatus();
    expect(status2.active).toBe(true);
    expect(status2.currentId).toBe(1);
  });
});
