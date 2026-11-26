import { describe, expect, it } from "vitest";
import {
  CHECK_CONCURRENCY_LIMIT,
  ConcurrencyGate,
  getCheckGate,
  resetCheckGateForTests,
} from "./concurrency";

describe("ConcurrencyGate", () => {
  it("allows up to the configured number of active checks", () => {
    const gate = new ConcurrencyGate(2);
    const first = gate.tryAcquire();
    const second = gate.tryAcquire();

    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    expect(gate.activeCount).toBe(2);
    expect(gate.tryAcquire()).toBeNull();
  });

  it("frees a slot when the release function is called", () => {
    const gate = new ConcurrencyGate(1);
    const release = gate.tryAcquire();

    expect(release).not.toBeNull();
    release?.();
    expect(gate.activeCount).toBe(0);
    expect(gate.tryAcquire()).not.toBeNull();
  });

  it("makes release idempotent", () => {
    const gate = new ConcurrencyGate(1);
    const release = gate.tryAcquire();
    release?.();
    release?.();
    expect(gate.activeCount).toBe(0);
  });
});

describe("getCheckGate", () => {
  it("uses the max-3 check limit", () => {
    resetCheckGateForTests();
    const gate = getCheckGate();
    const releases = [gate.tryAcquire(), gate.tryAcquire(), gate.tryAcquire()];

    expect(releases.every((release) => release !== null)).toBe(true);
    expect(gate.activeCount).toBe(CHECK_CONCURRENCY_LIMIT);
    expect(gate.tryAcquire()).toBeNull();

    for (const release of releases) {
      release?.();
    }
    expect(gate.activeCount).toBe(0);
    resetCheckGateForTests();
  });

  it("returns the same process-wide gate", () => {
    resetCheckGateForTests();
    expect(getCheckGate()).toBe(getCheckGate());
    resetCheckGateForTests();
  });
});
