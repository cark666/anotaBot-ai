import { Component, computed, inject, OnInit, signal } from "@angular/core";
import { ActivatedRoute, RouterLink } from "@angular/router";
import {
  TASK_STATUSES,
  canTransition,
  taskStatusSchema,
  type TaskStatus,
} from "@anotabot/shared";
import { errorMessage } from "../../core/api-error";
import {
  TASK_PRIORITY_LABELS,
  TASK_STATUS_LABELS,
  eventDescription,
  formatDateTime,
} from "../../core/format";
import type { TaskDetail } from "../../core/models";
import { TaskService } from "../../core/task.service";

@Component({
  selector: "app-task-detail",
  imports: [RouterLink],
  templateUrl: "./task-detail.component.html",
  styleUrl: "./task-detail.component.scss",
})
export class TaskDetailComponent implements OnInit {
  private readonly tasksApi = inject(TaskService);
  private readonly route = inject(ActivatedRoute);

  readonly id = this.route.snapshot.paramMap.get("id") ?? "";
  readonly task = signal<TaskDetail | null>(null);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly selectedStatus = signal<TaskStatus>("backlog");
  readonly saving = signal(false);
  readonly saveError = signal<string | null>(null);
  readonly success = signal<string | null>(null);

  readonly statusLabels = TASK_STATUS_LABELS;
  readonly priorityLabels = TASK_PRIORITY_LABELS;

  readonly allowedStatuses = computed(() => {
    const task = this.task();
    if (!task) {
      return [];
    }
    return TASK_STATUSES.filter(
      (status) => status === task.status || canTransition(task.status, status),
    );
  });

  readonly messages = computed(
    () => this.task()?.draft?.conversation?.messages ?? [],
  );
  readonly events = computed(() => this.task()?.events ?? []);
  readonly hasChanged = computed(
    () => this.task() !== null && this.selectedStatus() !== this.task()?.status,
  );

  ngOnInit(): void {
    void this.load();
  }

  onStatusChange(event: Event): void {
    const parsed = taskStatusSchema.safeParse(
      (event.target as HTMLSelectElement).value,
    );
    if (parsed.success) {
      this.selectedStatus.set(parsed.data);
      this.success.set(null);
    }
  }

  async saveStatus(): Promise<void> {
    if (!this.task() || !this.hasChanged()) {
      return;
    }

    this.saving.set(true);
    this.saveError.set(null);
    this.success.set(null);

    try {
      await this.tasksApi.update(this.id, { status: this.selectedStatus() });
      await this.load();
      this.success.set("Estado actualizado.");
    } catch (error) {
      this.saveError.set(errorMessage(error));
    } finally {
      this.saving.set(false);
    }
  }

  protected readonly eventDescription = eventDescription;
  protected readonly formatDateTime = formatDateTime;

  private async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);

    try {
      const task = await this.tasksApi.get(this.id);
      this.task.set(task);
      this.selectedStatus.set(task.status);
    } catch (error) {
      this.error.set(errorMessage(error));
    } finally {
      this.loading.set(false);
    }
  }
}
