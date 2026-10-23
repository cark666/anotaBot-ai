import type { FastifyReply, FastifyRequest } from "fastify";
import { unauthorized } from "../lib/errors";
import type { SessionUser } from "./types";

export function currentUser(request: FastifyRequest): SessionUser {
  if (!request.user) {
    throw unauthorized();
  }
  return request.user;
}

export function setSessionCookie(
  reply: FastifyReply,
  token: string,
  isProduction: boolean,
): void {
  reply.setCookie("session", token, {
    path: "/",
    httpOnly: true,
    sameSite: "strict",
    secure: isProduction,
    maxAge: 12 * 60 * 60,
  });
}

export function clearSessionCookie(
  reply: FastifyReply,
  isProduction: boolean,
): void {
  reply.clearCookie("session", {
    path: "/",
    httpOnly: true,
    sameSite: "strict",
    secure: isProduction,
  });
}
