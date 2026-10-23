import type { UserRole } from "@anotabot/shared";

export interface SessionUser {
  id: string;
  email: string;
  role: UserRole;
}
