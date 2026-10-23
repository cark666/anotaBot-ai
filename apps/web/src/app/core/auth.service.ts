import { HttpClient } from "@angular/common/http";
import { computed, inject, Injectable } from "@angular/core";
import { firstValueFrom } from "rxjs";
import type { AuthUser } from "./models";
import { SessionStore } from "./session.store";

@Injectable({ providedIn: "root" })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly store = inject(SessionStore);

  readonly user = this.store.user;
  readonly isAdmin = computed(() => this.store.user()?.role === "admin");

  async ensureLoaded(): Promise<AuthUser | null> {
    if (this.store.loaded()) {
      return this.store.user();
    }

    try {
      const user = await firstValueFrom(this.http.get<AuthUser>("/api/auth/me"));
      this.store.setUser(user);
    } catch {
      this.store.clear();
    }

    return this.store.user();
  }

  async login(email: string, password: string): Promise<AuthUser> {
    const user = await firstValueFrom(
      this.http.post<AuthUser>("/api/auth/login", { email, password }),
    );
    this.store.setUser(user);
    return user;
  }

  async logout(): Promise<void> {
    await firstValueFrom(this.http.post<void>("/api/auth/logout", {}));
    this.store.clear();
  }

  clearSession(): void {
    this.store.clear();
  }
}
