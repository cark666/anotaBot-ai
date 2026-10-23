import { userRoleSchema } from "@anotabot/shared";
import type { Env } from "../config/env";
import { HttpError, unauthorized } from "../lib/errors";
import type { UserRepository } from "../repositories/user.repository";
import { LoginLimiter } from "../auth/login-limiter";
import { verifyPassword } from "../auth/password";
import { signSessionToken } from "../auth/token";
import type { SessionUser } from "../auth/types";

export interface LoginResult {
  token: string;
  user: SessionUser;
}

export class AuthService {
  constructor(
    private readonly users: UserRepository,
    private readonly limiter: LoginLimiter,
    private readonly env: Env,
  ) {}

  async login(
    email: string,
    password: string,
    ip: string,
    now = new Date(),
  ): Promise<LoginResult> {
    const key = LoginLimiter.key(email, ip);
    const limit = this.limiter.check(key, now.getTime());

    if (limit.blocked) {
      throw new HttpError(
        429,
        "TOO_MANY_ATTEMPTS",
        "Demasiados intentos de acceso. Inténtalo más tarde.",
        undefined,
        { "Retry-After": String(limit.retryAfterSeconds) },
      );
    }

    const user = await this.users.findByEmail(email);
    const valid =
      user !== null &&
      user.active &&
      (await verifyPassword(user.passwordHash, password));

    if (!user || !valid) {
      this.limiter.recordFailure(key, now.getTime());
      throw unauthorized("Credenciales inválidas");
    }

    const role = userRoleSchema.safeParse(user.role);
    if (!role.success) {
      throw unauthorized("Credenciales inválidas");
    }

    this.limiter.reset(key);

    const session: SessionUser = {
      id: user.id,
      email: user.email,
      role: role.data,
    };
    const token = await signSessionToken(session, this.env.JWT_SECRET);

    return { token, user: session };
  }
}
