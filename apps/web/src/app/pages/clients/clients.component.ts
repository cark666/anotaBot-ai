import { Component, computed, inject, OnInit, signal } from "@angular/core";
import { FormBuilder, ReactiveFormsModule, Validators } from "@angular/forms";
import { errorMessage } from "../../core/api-error";
import type { Client, TelegramChat } from "../../core/models";
import { ClientService } from "../../core/task.service";

@Component({
  selector: "app-clients",
  imports: [ReactiveFormsModule],
  templateUrl: "./clients.component.html",
  styleUrl: "./clients.component.scss",
})
export class ClientsComponent implements OnInit {
  private readonly clientsApi = inject(ClientService);
  private readonly formBuilder = inject(FormBuilder);

  readonly clients = signal<Client[]>([]);
  readonly showDeleted = signal(false);
  readonly visibleClients = computed(() =>
    this.clients().filter((client) =>
      this.showDeleted() ? client.deletedAt !== null : client.deletedAt === null,
    ),
  );
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly saving = signal(false);
  readonly formError = signal<string | null>(null);
  readonly showForm = signal(false);
  readonly togglingId = signal<string | null>(null);
  readonly success = signal<string | null>(null);
  readonly editingId = signal<string | null>(null);

  readonly chatClient = signal<Client | null>(null);
  readonly chatSaving = signal(false);
  readonly chatError = signal<string | null>(null);

  readonly form = this.formBuilder.nonNullable.group({
    name: ["", [Validators.required, Validators.maxLength(80)]],
    company: ["", [Validators.maxLength(80)]],
    telegramChatId: [
      "",
      [Validators.required, Validators.pattern(/^\d{5,20}$/)],
    ],
    chatLabel: ["", [Validators.maxLength(80)]],
  });

  readonly chatForm = this.formBuilder.nonNullable.group({
    telegramChatId: [
      "",
      [Validators.required, Validators.pattern(/^\d{5,20}$/)],
    ],
    label: ["", [Validators.maxLength(80)]],
    isPrimary: [false],
  });

  ngOnInit(): void {
    void this.load();
  }

  setShowDeleted(event: Event): void {
    this.showDeleted.set((event.target as HTMLInputElement).checked);
  }

  openForm(): void {
    this.editingId.set(null);
    this.form.reset({
      name: "",
      company: "",
      telegramChatId: "",
      chatLabel: "",
    });
    this.formError.set(null);
    this.showForm.set(true);
  }

  openEdit(client: Client): void {
    this.editingId.set(client.id);
    this.form.reset({
      name: client.name,
      company: client.company ?? "",
      telegramChatId: "",
      chatLabel: "",
    });
    this.formError.set(null);
    this.showForm.set(true);
  }

  closeForm(): void {
    if (!this.saving()) {
      this.showForm.set(false);
    }
  }

  async save(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    this.saving.set(true);
    this.formError.set(null);
    this.success.set(null);

    try {
      const { name, company, telegramChatId, chatLabel } =
        this.form.getRawValue();
      const editingId = this.editingId();

      if (editingId) {
        this.applyClient(
          await this.clientsApi.update(editingId, {
            name,
            company: company.trim() || null,
          }),
        );
        this.success.set("Cliente actualizado.");
      } else {
        this.applyClient(
          await this.clientsApi.create({
            name,
            company: company.trim() || undefined,
            telegramChatId,
            chatLabel: chatLabel.trim() || undefined,
          }),
        );
        this.success.set("Cliente y primer chat creados.");
      }

      this.showForm.set(false);
    } catch (error) {
      this.formError.set(errorMessage(error));
    } finally {
      this.saving.set(false);
    }
  }

  openChats(client: Client): void {
    this.chatClient.set(client);
    this.chatError.set(null);
    this.chatForm.reset({
      telegramChatId: "",
      label: "",
      isPrimary: client.chats.length === 0,
    });
  }

  closeChats(): void {
    if (!this.chatSaving()) {
      this.chatClient.set(null);
    }
  }

  async addChat(): Promise<void> {
    const client = this.chatClient();
    if (!client) {
      return;
    }

    if (this.chatForm.invalid) {
      this.chatForm.markAllAsTouched();
      return;
    }

    this.chatSaving.set(true);
    this.chatError.set(null);

    try {
      const { telegramChatId, label, isPrimary } = this.chatForm.getRawValue();
      this.applyClient(
        await this.clientsApi.addChat(client.id, {
          telegramChatId,
          label: label.trim() || undefined,
          isPrimary,
        }),
      );
      this.chatForm.reset({
        telegramChatId: "",
        label: "",
        isPrimary: false,
      });
      this.success.set("Chat añadido.");
    } catch (error) {
      this.chatError.set(errorMessage(error));
    } finally {
      this.chatSaving.set(false);
    }
  }

  async setPrimary(client: Client, chat: TelegramChat): Promise<void> {
    if (chat.isPrimary) {
      return;
    }

    this.chatError.set(null);

    try {
      this.applyClient(
        await this.clientsApi.updateChat(client.id, chat.id, {
          isPrimary: true,
        }),
      );
      this.success.set("Chat principal actualizado.");
    } catch (error) {
      this.chatError.set(errorMessage(error));
    }
  }

  async toggleChat(client: Client, chat: TelegramChat): Promise<void> {
    this.chatError.set(null);

    try {
      this.applyClient(
        await this.clientsApi.updateChat(client.id, chat.id, {
          active: !chat.active,
        }),
      );
      this.success.set(chat.active ? "Chat desactivado." : "Chat activado.");
    } catch (error) {
      this.chatError.set(errorMessage(error));
    }
  }

  async toggleNotifications(client: Client): Promise<void> {
    this.togglingId.set(client.id);
    this.error.set(null);
    this.success.set(null);

    try {
      this.applyClient(
        await this.clientsApi.update(client.id, {
          notificationsEnabled: !client.notificationsEnabled,
        }),
      );
      this.success.set("Preferencia actualizada.");
    } catch (error) {
      this.error.set(errorMessage(error));
    } finally {
      this.togglingId.set(null);
    }
  }

  async removeClient(client: Client): Promise<void> {
    const confirmed = window.confirm(
      `¿Eliminar a ${client.name}? Se ocultarán sus chats y conservaremos las tareas y el historial.`,
    );
    if (!confirmed) {
      return;
    }

    this.error.set(null);
    this.success.set(null);

    try {
      this.applyClient(await this.clientsApi.remove(client.id));
      this.success.set("Cliente eliminado. Puedes restaurarlo desde la vista de eliminados.");
    } catch (error) {
      this.error.set(errorMessage(error));
    }
  }

  async restoreClient(client: Client): Promise<void> {
    this.error.set(null);
    this.success.set(null);

    try {
      this.applyClient(await this.clientsApi.restore(client.id));
      this.success.set("Cliente restaurado. Sus chats vuelven a estar activos.");
    } catch (error) {
      this.error.set(errorMessage(error));
    }
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);

    try {
      this.clients.set(await this.clientsApi.list());
    } catch (error) {
      this.error.set(errorMessage(error));
    } finally {
      this.loading.set(false);
    }
  }

  private applyClient(updated: Client): void {
    this.clients.update((clients) =>
      clients.map((client) => (client.id === updated.id ? updated : client)),
    );

    if (this.chatClient()?.id === updated.id) {
      this.chatClient.set(updated);
    }
  }
}
