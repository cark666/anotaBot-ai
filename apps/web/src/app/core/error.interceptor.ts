import { HttpErrorResponse, type HttpInterceptorFn } from "@angular/common/http";
import { inject } from "@angular/core";
import { Router } from "@angular/router";
import { catchError, throwError } from "rxjs";
import { SessionStore } from "./session.store";

export const errorInterceptor: HttpInterceptorFn = (request, next) => {
  const store = inject(SessionStore);
  const router = inject(Router);

  return next(request).pipe(
    catchError((error: unknown) => {
      const isLoginRequest = request.url.endsWith("/api/auth/login");
      const isUnauthorized =
        error instanceof HttpErrorResponse && error.status === 401;

      if (isUnauthorized && !isLoginRequest) {
        store.clear();
        if (!router.url.startsWith("/login")) {
          void router.navigate(["/login"]);
        }
      }

      return throwError(() => error);
    }),
  );
};
