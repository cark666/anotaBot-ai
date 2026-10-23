import { loginSchema } from "@anotabot/shared";
import type { FastifyPluginAsync } from "fastify";
import type { AuthGuard } from "../auth/guard";
import { clearSessionCookie, setSessionCookie } from "../auth/session";
import type { Env } from "../config/env";
import type { AuthService } from "../services/auth.service";

interface AuthRoutesOptions {
  authService: AuthService;
  authGuard: AuthGuard;
  env: Env;
}

export const authRoutes: FastifyPluginAsync<AuthRoutesOptions> = async (
  app,
  options,
) => {
  const isProduction = options.env.NODE_ENV === "production";

  app.post("/login", async (request, reply) => {
    const input = loginSchema.parse(request.body);
    const result = await options.authService.login(
      input.email,
      input.password,
      request.ip,
    );

    setSessionCookie(reply, result.token, isProduction);
    return result.user;
  });

  app.post(
    "/logout",
    { preHandler: options.authGuard },
    async (_request, reply) => {
      clearSessionCookie(reply, isProduction);
      return reply.status(204).send();
    },
  );

  app.get(
    "/me",
    { preHandler: options.authGuard },
    async (request) => request.user,
  );
};
