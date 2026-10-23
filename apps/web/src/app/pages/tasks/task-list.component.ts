import { Component, computed, inject, OnDestroy, OnInit, signal } from "@angular/core";
import { FormBuilder, ReactiveFormsModule, Validators } from "@angular/forms";
import { ActivatedRoute, Router, RouterLink } from "@angular/router";
import {
  TASK_PRIORITIES,
  TASK_STATUSES,
  taskPrioritySchema,
  taskStatusSchema,
  type TaskPriority,
  type TaskStatus,
} from "@anotabot/shared";
import type { Subscription } from "rxjs";
import { errorMessage } from "../../core/api-error";
import {
  TASK_PRIORITY_LABELS,
  TASK_STATUS_LABELS,
  formatDateTime,
} from "../../core/format";
import type { Client, Task } from "../../core/models";
import { ClientService, TaskService } from "../../core/task.service";

@Component({
  selector: "app-task-list",
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: "./task-list.component.html",
  styleUrl: "./task-list.component.scss",
})
export class TaskListComponent implements OnInit, OnDestroy {
  private readonly tasksApi = inject(TaskService);
  private readonly clientsApi = inject(ClientService);
  private readonly formBuilder = inject(FormBuilder);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly statuses = TASK_STATUSES;
  readonly priorities = TASK_PRIORITIES;
  readonly statusLabels = TASK_STATUS_LABELS;
  readonly priorityLabels = TASK_PRIORITY_LABELS;
  protected readonly formatDateTime = formatDateTime;

  readonly tasks = signal<Task[]>([]);
  readonly total = signal(0);
  readonly page = signal(1);
  readonly pageSize = 20;
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);

  readonly clients = signal<Client[]>([]);
  readonly clientsError = signal<string | null>(null);
  readonly showForm = signal(false);
  readonly saving = signal(false);
  readonly formError = signal<string | null>(null);

  readonly hasPrevious = computed(() => this.page() > 1);
  readonly hasNext = computed(() => this.page() * this.pageSize < this.total());
  readonly rangeStart = computed(() =>
    this.total() === 0 ? 0 : (this.page() - 1) * this.pageSize + 1,
  );
  readonly rangeEnd = computed(() =>
    Math.min(this.page() * this.pageSize, this.total()),
  );

  readonly filters = this.formBuilder.nonNullable.group({
    q: [""],
    status: ["" as "" | TaskStatus],
    priority: ["" as "" | TaskPriority],
  });

  readonly taskForm = this.formBuilder.nonNullable.group({
    clientId: ["", [Validators.required]],
    title: ["", [Validators.required, Validators.maxLength(80)]],
    summary: ["", [Validators.required, Validators.maxLength(500)]],
    criteria: ["", [Validators.required]],
    priority: ["medium" as TaskPriority],
    category: ["other", [Validators.required, Validators.maxLength(40)]],
  });

  private querySubscription?: Subscription;

  ngOnInit(): void {
    this.querySubscription = this.route.queryParamMap.subscribe((params) => {
      const page = Number(params.get("page"));
      this.page.set(Number.isInteger(page) && page > 0 ? page : 1);

      this.filters.patchValue({
        q: params.get("q") ?? "",
        status: this.parseStatus(params.get("status")),
        priority: this.parsePriority(params.get("priority")),
      });

      void this.loadTasks();
    });

    void this.loadClients();
  }

  ngOnDestroy(): void {
    this.querySubscription?.unsubscribe();
  }

  applyFilters(): void {
    const { q, status, priority } = this.filters.getRawValue();

    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        q: q.trim() || null,
        status: status || null,
        priority: priority || null,
        page: 1,
      },
    });
  }

  goToPage(page: number): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { page },
      queryParamsHandling: "merge",
    });
  }

  openForm(): void {
    this.formError.set(null);
    this.taskForm.reset({
      clientId: "",
      title: "",
      summary: "",
      criteria: "",
      priority: "medium",
      category: "other",
    });

    if (this.clients().length === 0) {
      void this.loadClients();
    }

    this.showForm.set(true);
  }

  closeForm(): void {
    if (!this.saving()) {
      this.showForm.set(false);
    }
  }

  async createTask(): Promise<void> {
    if (this.taskForm.invalid) {
      this.taskForm.markAllAsTouched();
      return;
    }

    const value = this.taskForm.getRawValue();
    const criteria = value.criteria
      .split("\n")
      .map((item) => item.trim())
      .filter((item) => item.length > 0);

    if (criteria.length === 0 || criteria.length > 5) {
      this.formError.set("Añade entre 1 y 5 criterios, uno por línea.");
      return;
    }

    this.saving.set(true);
    this.formError.set(null);

    try {
      const task = await this.tasksApi.create({
        clientId: value.clientId,
        title: value.title,
        summary: value.summary,
        criteria,
        priority: value.priority,
        category: value.category,
      });
      this.showForm.set(false);
      await this.router.navigate(["/tasks", task.id]);
    } catch (error) {
      this.formError.set(errorMessage(error));
    } finally {
      this.saving.set(false);
    }
  }

  private async loadTasks(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);

    const { q, status, priority } = this.filters.getRawValue();

    try {
      const response = await this.tasksApi.list({
        page: this.page(),
        pageSize: this.pageSize,
        q: q.trim() || undefined,
        status: status || undefined,
        priority: priority || undefined,
      });

      this.tasks.set(response.items);
      this.total.set(response.total);
    } catch (error) {
      this.error.set(errorMessage(error));
    } finally {
      this.loading.set(false);
    }
  }

  private async loadClients(): Promise<void> {
    this.clientsError.set(null);

    try {
      this.clients.set(await this.clientsApi.list());
    } catch (error) {
      this.clientsError.set(errorMessage(error));
    }
  }

  private parseStatus(value: string | null): "" | TaskStatus {
    const parsed = taskStatusSchema.safeParse(value);
    return parsed.success ? parsed.data : "";
  }

  private parsePriority(value: string | null): "" | TaskPriority {
    const parsed = taskPrioritySchema.safeParse(value);
    return parsed.success ? parsed.data : "";
  }
}
