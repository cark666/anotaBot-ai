import type { UserRole } from "@anotabot/shared";
import { userRoleSchema } from "@anotabot/shared";
import type { FastifyRequest } from "fastify";
import type { Env } from "../config/env";
import type { UserRepository } from "../repositories/user.repository";
import { forbidden, unauthorized } from "../lib/errors";
import { verifySessionToken } from "./token";

export type AuthGuard = (request: FastifyRequest) => Promise<void>;

export function createAuthGuard(env: Env, users: UserRepository): AuthGuard {
  return async (request) => {
    const token: string | undefined = request.cookies.session;

    if (!token) {
      throw unauthorized();
    }

    const session = await verifySessionToken(token, env.JWT_SECRET);
    if (!session) {
      throw unauthorized();
    }

    const user = await users.findActiveById(session.id);
    const role = user ? userRoleSchema.safeParse(user.role) : null;

    if (!user || !role?.success) {
      throw unauthorized();
    }

    request.user = { id: user.id, email: user.email, role: role.data };
  };
}

export function requireRole(role: UserRole): AuthGuard {
  return async (request) => {
    if (request.user?.role !== role) {
      throw forbidden();
    }
  };
}
