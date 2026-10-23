import { signal } from "@angular/core";
import { Injectable } from "@angular/core";
import type { AuthUser } from "./models";

@Injectable({ providedIn: "root" })
export class SessionStore {
  readonly user = signal<AuthUser | null>(null);
  readonly loaded = signal(false);

  setUser(user: AuthUser): void {
    this.user.set(user);
    this.loaded.set(true);
  }

  clear(): void {
    this.user.set(null);
    this.loaded.set(true);
  }
}
