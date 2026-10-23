import { provideHttpClient } from "@angular/common/http";
import {
  HttpTestingController,
  provideHttpClientTesting,
} from "@angular/common/http/testing";
import { TestBed } from "@angular/core/testing";
import { provideRouter } from "@angular/router";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AuthService } from "./auth.service";

describe("AuthService", () => {
  let service: AuthService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    });

    service = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
  });

  it("carga la sesión actual y expone el rol", async () => {
    const promise = service.ensureLoaded();
    const request = http.expectOne("/api/auth/me");

    expect(request.request.method).toBe("GET");
    request.flush({ id: "usr_1", email: "admin@test.dev", role: "admin" });

    await expect(promise).resolves.toMatchObject({ role: "admin" });
    expect(service.isAdmin()).toBe(true);
  });

  it("marca la sesión como anónima si /me falla", async () => {
    const promise = service.ensureLoaded();
    http
      .expectOne("/api/auth/me")
      .flush({ error: { code: "UNAUTHORIZED", message: "Sin sesión" } }, {
        status: 401,
        statusText: "Unauthorized",
      });

    await expect(promise).resolves.toBeNull();
    expect(service.user()).toBeNull();
  });

  it("inicia sesión y guarda el usuario", async () => {
    const promise = service.login("admin@test.dev", "secreto");
    const request = http.expectOne("/api/auth/login");

    expect(request.request.method).toBe("POST");
    expect(request.request.body).toEqual({
      email: "admin@test.dev",
      password: "secreto",
    });

    request.flush({ id: "usr_1", email: "admin@test.dev", role: "member" });

    await expect(promise).resolves.toMatchObject({ role: "member" });
    expect(service.user()?.email).toBe("admin@test.dev");
  });
});
