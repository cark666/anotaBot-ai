import type { SessionUser } from "../auth/types";

declare module "fastify" {
  interface FastifyRequest {
    user: SessionUser | null;
  }
}

export {};
