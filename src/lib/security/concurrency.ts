/**
 * In-process concurrency cap for checks. The cap protects provider rate
 * limits and cost. A fourth simultaneous submission receives BUSY.
 */

export const CHECK_CONCURRENCY_LIMIT = 3;

export class ConcurrencyGate {
  private active = 0;

  constructor(private readonly max: number) {}

  tryAcquire(): (() => void) | null {
    if (this.active >= this.max) {
      return null;
    }

    this.active += 1;
    let released = false;

    return () => {
      if (!released) {
        released = true;
        this.active -= 1;
      }
    };
  }

  get activeCount(): number {
    return this.active;
  }
}

let gate: ConcurrencyGate | undefined;

export function getCheckGate(): ConcurrencyGate {
  if (gate === undefined) {
    gate = new ConcurrencyGate(CHECK_CONCURRENCY_LIMIT);
  }
  return gate;
}

export function resetCheckGateForTests(): void {
  gate = undefined;
}
