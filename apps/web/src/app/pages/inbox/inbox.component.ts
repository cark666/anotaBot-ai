import { Component, inject, OnInit, signal } from "@angular/core";
import { FormBuilder, ReactiveFormsModule, Validators } from "@angular/forms";
import { Router } from "@angular/router";
import {
  TASK_PRIORITIES,
  type TaskPriority,
} from "@anotabot/shared";
import { errorMessage } from "../../core/api-error";
import {
  TASK_PRIORITY_LABELS,
  formatDateTime,
} from "../../core/format";
import type { InboxDraft } from "../../core/models";
import { InboxService } from "../../core/inbox.service";

@Component({
  selector: "app-inbox",
  imports: [ReactiveFormsModule],
  templateUrl: "./inbox.component.html",
  styleUrl: "./inbox.component.scss",
})
export class InboxComponent implements OnInit {
  private readonly inboxApi = inject(InboxService);
  private readonly router = inject(Router);
  private readonly formBuilder = inject(FormBuilder);

  readonly priorities = TASK_PRIORITIES;
  readonly priorityLabels = TASK_PRIORITY_LABELS;

  readonly drafts = signal<InboxDraft[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly success = signal<string | null>(null);
  readonly actionId = signal<string | null>(null);
  readonly askId = signal<string | null>(null);
  readonly question = signal("");
  readonly askError = signal<string | null>(null);
  readonly converting = signal<InboxDraft | null>(null);
  readonly convertError = signal<string | null>(null);

  readonly convertForm = this.formBuilder.nonNullable.group({
    title: ["", [Validators.required, Validators.maxLength(80)]],
    summary: ["", [Validators.required, Validators.maxLength(500)]],
    criteria: ["", [Validators.required]],
    priority: ["medium" as TaskPriority],
    category: ["other", [Validators.required, Validators.maxLength(40)]],
  });

  protected readonly formatDateTime = formatDateTime;

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);

    try {
      this.drafts.set(await this.inboxApi.list());
    } catch (error) {
      this.error.set(errorMessage(error));
    } finally {
      this.loading.set(false);
    }
  }

  openConvert(draft: InboxDraft): void {
    if (!draft.payload) {
      return;
    }

    this.converting.set(draft);
    this.convertError.set(null);
    this.convertForm.reset({
      title: draft.payload.title,
      summary: draft.payload.summary,
      criteria: draft.payload.criteria.join("\n"),
      priority: draft.payload.priority,
      category: draft.payload.category,
    });
  }

  closeConvert(): void {
    if (!this.actionId()) {
      this.converting.set(null);
    }
  }

  async convert(): Promise<void> {
    const draft = this.converting();
    if (!draft) {
      return;
    }

    if (this.convertForm.invalid) {
      this.convertForm.markAllAsTouched();
      return;
    }

    const value = this.convertForm.getRawValue();
    const criteria = value.criteria
      .split("\n")
      .map((item) => item.trim())
      .filter((item) => item.length > 0);

    if (criteria.length === 0 || criteria.length > 5) {
      this.convertError.set("Añade entre 1 y 5 criterios, uno por línea.");
      return;
    }

    this.actionId.set(draft.id);
    this.convertError.set(null);

    try {
      const { taskId } = await this.inboxApi.confirm(draft.id, {
        title: value.title,
        summary: value.summary,
        criteria,
        priority: value.priority,
        category: value.category,
      });
      this.converting.set(null);
      await this.router.navigate(["/tasks", taskId]);
    } catch (error) {
      this.convertError.set(errorMessage(error));
    } finally {
      this.actionId.set(null);
    }
  }

  async discard(draft: InboxDraft): Promise<void> {
    this.actionId.set(draft.id);
    this.error.set(null);

    try {
      await this.inboxApi.discard(draft.id);
      this.success.set("Resumen descartado.");
      await this.load();
    } catch (error) {
      this.error.set(errorMessage(error));
    } finally {
      this.actionId.set(null);
    }
  }

  openAsk(draft: InboxDraft): void {
    this.askId.set(draft.id);
    this.question.set("");
    this.askError.set(null);
  }

  closeAsk(): void {
    this.askId.set(null);
  }

  updateQuestion(event: Event): void {
    this.question.set((event.target as HTMLTextAreaElement).value);
  }

  async ask(draft: InboxDraft): Promise<void> {
    const question = this.question().trim();
    if (!question) {
      this.askError.set("Escribe una pregunta.");
      return;
    }

    this.actionId.set(draft.id);
    this.askError.set(null);

    try {
      await this.inboxApi.ask(draft.id, question);
      this.askId.set(null);
      this.success.set(
        "Pregunta enviada al cliente. Cuando responda, generaré un resumen actualizado.",
      );
      await this.load();
    } catch (error) {
      this.askError.set(errorMessage(error));
    } finally {
      this.actionId.set(null);
    }
  }
}
