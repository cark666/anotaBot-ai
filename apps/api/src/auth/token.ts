import { jwtVerify, SignJWT } from "jose";
import { userRoleSchema } from "@anotabot/shared";
import type { SessionUser } from "./types";

const ALGORITHM = "HS256";
const SESSION_DURATION = "12h";

export async function signSessionToken(
  user: SessionUser,
  secret: string,
): Promise<string> {
  return new SignJWT({ email: user.email, role: user.role })
    .setProtectedHeader({ alg: ALGORITHM })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime(SESSION_DURATION)
    .sign(new TextEncoder().encode(secret));
}

export async function verifySessionToken(
  token: string,
  secret: string,
): Promise<SessionUser | null> {
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret), {
      algorithms: [ALGORITHM],
    });
    const role = userRoleSchema.safeParse(payload.role);

    if (!payload.sub || typeof payload.email !== "string" || !role.success) {
      return null;
    }

    return { id: payload.sub, email: payload.email, role: role.data };
  } catch {
    return null;
  }
}
