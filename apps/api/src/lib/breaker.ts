/**
 * A small circuit breaker. After `threshold` failures inside `windowMs` the circuit opens and calls
 * are refused for `coolMs`; then one trial call is let through (half-open). A success closes it,
 * a failure opens it again. Each API process keeps its own state, which is enough to stop it from
 * hammering a provider that is down.
 */
export type BreakerState = "closed" | "open" | "half_open";

export class Breaker {
  private failures: number[] = [];
  private openedAt: number | null = null;
  private trialInFlight = false;

  constructor(
    readonly threshold = 5,
    readonly windowMs = 60_000,
    readonly coolMs = 30_000,
  ) {}

  state(now = Date.now()): BreakerState {
    if (this.openedAt === null) return "closed";
    return now - this.openedAt >= this.coolMs ? "half_open" : "open";
  }

  /** May a call go out now? In half-open state only one trial call is allowed at a time. */
  allow(now = Date.now()): boolean {
    const s = this.state(now);
    if (s === "closed") return true;
    if (s === "open" || this.trialInFlight) return false;
    this.trialInFlight = true;
    return true;
  }

  success() {
    this.failures = [];
    this.openedAt = null;
    this.trialInFlight = false;
  }

  failure(now = Date.now()) {
    if (this.state(now) !== "closed") {
      this.openedAt = now;
      this.trialInFlight = false;
      return;
    }
    this.failures = this.failures.filter((t) => now - t < this.windowMs);
    this.failures.push(now);
    if (this.failures.length >= this.threshold) this.openedAt = now;
  }
}
