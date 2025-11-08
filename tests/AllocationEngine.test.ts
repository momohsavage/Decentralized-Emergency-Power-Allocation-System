import { describe, it, expect, beforeEach } from "vitest";
import { uintCV, stringUtf8CV, someCV, noneCV, tupleCV, listCV, principalCV } from "@stacks/transactions";

const ERR_NOT_AUTHORIZED = 100;
const ERR_EMERGENCY_NOT_ACTIVE = 101;
const ERR_INVALID_REQUEST = 102;
const ERR_INSUFFICIENT_POWER = 103;
const ERR_REQUEST_NOT_FOUND = 104;
const ERR_ALREADY_ALLOCATED = 105;
const ERR_INVALID_PRIORITY = 106;
const ERR_REQUEST_EXPIRED = 107;
const ERR_PROVIDER_NOT_REGISTERED = 108;
const ERR_USER_NOT_REGISTERED = 109;
const ERR_REALLOCATE_FAILED = 110;

const PRIORITY_CRITICAL = 4;
const PRIORITY_HIGH = 3;
const PRIORITY_MEDIUM = 2;
const PRIORITY_LOW = 1;

interface User { priority: number; location: string; verified: boolean }
interface Provider { capacity: number; available: number; active: boolean }
interface Request {
  requester: string;
  amount: number;
  duration: number;
  priority: number;
  location: string;
  timestamp: number;
  status: string;
  allocatedPower: number;
}
interface Allocation { amount: number; startCycle: number }

class AllocationEngineMock {
  state = {
    emergencyActive: false,
    nextRequestId: 0,
    totalAvailablePower: 0,
    allocationCycle: 0,
    userRegistry: new Map<string, User>(),
    providerRegistry: new Map<string, Provider>(),
    powerRequests: new Map<number, Request>(),
    allocations: new Map<string, Allocation>(),
    cycleAllocations: new Map<number, number[]>(),
  };
  blockHeight = 100;
  caller = "ST1USER";

  reset() {
    this.state = {
      emergencyActive: false,
      nextRequestId: 0,
      totalAvailablePower: 0,
      allocationCycle: 0,
      userRegistry: new Map(),
      providerRegistry: new Map(),
      powerRequests: new Map(),
      allocations: new Map(),
      cycleAllocations: new Map(),
    };
    this.blockHeight = 100;
    this.caller = "ST1USER";
  }

  isEmergencyActive(): boolean {
    return this.state.emergencyActive;
  }

  registerUser(priority: number, location: string): { ok: boolean; value?: boolean; error?: number } {
    if (priority < 1 || priority > 4) return { ok: false, error: ERR_INVALID_PRIORITY };
    if (!location || location.length === 0 || location.length > 100) return { ok: false, error: ERR_INVALID_REQUEST };
    this.state.userRegistry.set(this.caller, { priority, location, verified: true });
    return { ok: true, value: true };
  }

  registerProvider(capacity: number): { ok: boolean; value?: boolean; error?: number } {
    if (capacity <= 0) return { ok: false, error: ERR_INVALID_REQUEST };
    this.state.providerRegistry.set(this.caller, { capacity, available: capacity, active: true });
    this.state.totalAvailablePower += capacity;
    return { ok: true, value: true };
  }

  submitRequest(amount: number, duration: number, location: string): { ok: boolean; value?: number; error?: number } {
    if (!this.state.emergencyActive) return { ok: false, error: ERR_EMERGENCY_NOT_ACTIVE };
    const user = this.state.userRegistry.get(this.caller);
    if (!user) return { ok: false, error: ERR_USER_NOT_REGISTERED };
    if (amount <= 0 || duration <= 0 || duration > 720 || !location || location.length > 100) {
      return { ok: false, error: ERR_INVALID_REQUEST };
    }
    const id = this.state.nextRequestId++;
    this.state.powerRequests.set(id, {
      requester: this.caller,
      amount,
      duration,
      priority: user.priority,
      location,
      timestamp: this.blockHeight,
      status: "pending",
      allocatedPower: 0,
    });
    return { ok: true, value: id };
  }

  activateEmergency(): { ok: boolean; value?: boolean; error?: number } {
    if (this.state.emergencyActive) return { ok: false, error: ERR_ALREADY_ALLOCATED };
    this.state.emergencyActive = true;
    this.state.allocationCycle += 1;
    return { ok: true, value: true };
  }

  allocatePower(requestId: number): { ok: boolean; value?: number; error?: number } {
    const request = this.state.powerRequests.get(requestId);
    if (!request) return { ok: false, error: ERR_REQUEST_NOT_FOUND };
    if (request.status !== "pending") return { ok: false, error: ERR_ALREADY_ALLOCATED };
    if (this.blockHeight > request.timestamp + request.duration + 10) {
      return { ok: false, error: ERR_REQUEST_EXPIRED };
    }
    const providers = Array.from(this.state.providerRegistry.entries())
      .filter(([, p]) => p.available > 0)
      .map(([addr]) => addr);
    for (const prov of providers) {
      const p = this.state.providerRegistry.get(prov)!;
      if (p.available >= request.amount) {
        p.available -= request.amount;
        this.state.providerRegistry.set(prov, p);
        this.state.allocations.set(`${requestId}-${prov}`, { amount: request.amount, startCycle: this.state.allocationCycle });
        request.status = "allocated";
        request.allocatedPower = request.amount;
        this.state.powerRequests.set(requestId, request);
        this.state.totalAvailablePower -= request.amount;
        return { ok: true, value: request.amount };
      }
    }
    return { ok: false, error: ERR_INSUFFICIENT_POWER };
  }
}

describe("AllocationEngine", () => {
  let engine: AllocationEngineMock;

  beforeEach(() => {
    engine = new AllocationEngineMock();
    engine.reset();
  });

  it("registers user with valid priority and location", () => {
    const result = engine.registerUser(PRIORITY_CRITICAL, "Hospital-A");
    expect(result.ok).toBe(true);
    const user = engine.state.userRegistry.get("ST1USER");
    expect(user?.priority).toBe(PRIORITY_CRITICAL);
    expect(user?.location).toBe("Hospital-A");
    expect(user?.verified).toBe(true);
  });

  it("rejects invalid priority", () => {
    const result = engine.registerUser(5, "Invalid");
    expect(result.ok).toBe(false);
    expect(result.error).toBe(ERR_INVALID_PRIORITY);
  });

  it("registers provider and increases total power", () => {
    const result = engine.registerProvider(5000);
    expect(result.ok).toBe(true);
    expect(engine.state.totalAvailablePower).toBe(5000);
    const prov = engine.state.providerRegistry.get("ST1USER");
    expect(prov?.capacity).toBe(5000);
    expect(prov?.available).toBe(5000);
  });

  it("submits request only in emergency mode", () => {
    engine.registerUser(PRIORITY_HIGH, "FireStation");
    const result = engine.submitRequest(1000, 24, "Downtown");
    expect(result.ok).toBe(false);
    expect(result.error).toBe(ERR_EMERGENCY_NOT_ACTIVE);

    engine.activateEmergency();
    const result2 = engine.submitRequest(1000, 24, "Downtown");
    expect(result2.ok).toBe(true);
    expect(result2.value).toBe(0);
  });

  it("allocates power successfully when sufficient", () => {
    engine.registerUser(PRIORITY_CRITICAL, "Hospital");
    engine.registerProvider(10000);
    engine.activateEmergency();
    const req = engine.submitRequest(3000, 48, "CityCenter");
    expect(req.ok).toBe(true);
    const alloc = engine.allocatePower(0);
    expect(alloc.ok).toBe(true);
    expect(alloc.value).toBe(3000);
    expect(engine.state.totalAvailablePower).toBe(7000);
    const request = engine.state.powerRequests.get(0);
    expect(request?.status).toBe("allocated");
    expect(request?.allocatedPower).toBe(3000);
  });

  it("fails allocation when insufficient power", () => {
    engine.registerUser(PRIORITY_LOW, "Home");
    engine.registerProvider(1000);
    engine.activateEmergency();
    engine.submitRequest(2000, 24, "Suburb");
    const result = engine.allocatePower(0);
    expect(result.ok).toBe(false);
    expect(result.error).toBe(ERR_INSUFFICIENT_POWER);
  });

  it("prevents double allocation", () => {
    engine.registerUser(PRIORITY_HIGH, "Clinic");
    engine.registerProvider(5000);
    engine.activateEmergency();
    engine.submitRequest(1000, 24, "North");
    engine.allocatePower(0);
    const result = engine.allocatePower(0);
    expect(result.ok).toBe(false);
    expect(result.error).toBe(ERR_ALREADY_ALLOCATED);
  });

  it("rejects expired requests", () => {
    engine.registerUser(PRIORITY_MEDIUM, "School");
    engine.registerProvider(3000);
    engine.activateEmergency();
    engine.submitRequest(1000, 1, "East");
    engine.blockHeight += 20;
    const result = engine.allocatePower(0);
    expect(result.ok).toBe(false);
    expect(result.error).toBe(ERR_REQUEST_EXPIRED);
  });

  it("returns correct total available power", () => {
    engine.registerProvider(10000);
    engine.registerProvider(5000);
    expect(engine.state.totalAvailablePower).toBe(15000);
  });
});