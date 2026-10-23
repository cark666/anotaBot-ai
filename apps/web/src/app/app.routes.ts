import type { Routes } from "@angular/router";
import { adminGuard, authGuard } from "./core/auth.guard";

export const routes: Routes = [
  {
    path: "login",
    loadComponent: () =>
      import("./pages/login/login.component").then((m) => m.LoginComponent),
  },
  {
    path: "inbox",
    canActivate: [authGuard, adminGuard],
    loadComponent: () =>
      import("./pages/inbox/inbox.component").then((m) => m.InboxComponent),
  },
  {
    path: "authorizations",
    canActivate: [authGuard, adminGuard],
    loadComponent: () =>
      import("./pages/authorizations/authorizations.component").then(
        (m) => m.AuthorizationsComponent,
      ),
  },
  {
    path: "tasks",
    canActivate: [authGuard],
    loadComponent: () =>
      import("./pages/tasks/task-list.component").then(
        (m) => m.TaskListComponent,
      ),
  },
  {
    path: "tasks/:id",
    canActivate: [authGuard],
    loadComponent: () =>
      import("./pages/task-detail/task-detail.component").then(
        (m) => m.TaskDetailComponent,
      ),
  },
  {
    path: "clients",
    canActivate: [authGuard, adminGuard],
    loadComponent: () =>
      import("./pages/clients/clients.component").then(
        (m) => m.ClientsComponent,
      ),
  },
  { path: "", pathMatch: "full", redirectTo: "tasks" },
  { path: "**", redirectTo: "tasks" },
];
