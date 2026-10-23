interface AttemptRecord {
  failures: number;
  windowStart: number;
  blockedUntil: number;
}

export interface LoginLimitStatus {
  blocked: boolean;
  retryAfterSeconds: number;
}

export class LoginLimiter {
  private readonly attempts = new Map<string, AttemptRecord>();

  constructor(
    private readonly maxAttempts = 5,
    private readonly windowMs = 15 * 60 * 1000,
    private readonly blockMs = 15 * 60 * 1000,
  ) {}

  static key(email: string, ip: string): string {
    return `${email.trim().toLowerCase()}|${ip}`;
  }

  check(key: string, now: number): LoginLimitStatus {
    const record = this.attempts.get(key);
    if (!record) {
      return { blocked: false, retryAfterSeconds: 0 };
    }

    if (record.blockedUntil > now) {
      return {
        blocked: true,
        retryAfterSeconds: Math.ceil((record.blockedUntil - now) / 1000),
      };
    }

    if (now - record.windowStart > this.windowMs) {
      this.attempts.delete(key);
    }

    return { blocked: false, retryAfterSeconds: 0 };
  }

  recordFailure(key: string, now: number): void {
    const record = this.attempts.get(key);
    const expired = record !== undefined && now - record.windowStart > this.windowMs;

    if (!record || expired) {
      this.attempts.set(key, { failures: 1, windowStart: now, blockedUntil: 0 });
      return;
    }

    record.failures += 1;
    if (record.failures >= this.maxAttempts) {
      record.blockedUntil = now + this.blockMs;
    }
  }

  reset(key: string): void {
    this.attempts.delete(key);
  }
}
