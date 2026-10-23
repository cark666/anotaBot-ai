import { Component, inject, OnInit, signal } from "@angular/core";
import { errorMessage } from "../../core/api-error";
import { formatDateTime } from "../../core/format";
import type { Client, ContactRequest } from "../../core/models";
import { InboxService } from "../../core/inbox.service";
import { ClientService } from "../../core/task.service";

@Component({
  selector: "app-authorizations",
  templateUrl: "./authorizations.component.html",
  styleUrl: "./authorizations.component.scss",
})
export class AuthorizationsComponent implements OnInit {
  private readonly inboxApi = inject(InboxService);
  private readonly clientsApi = inject(ClientService);

  readonly requests = signal<ContactRequest[]>([]);
  readonly clients = signal<Client[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly success = signal<string | null>(null);
  readonly actionId = signal<string | null>(null);
  readonly selectedClient = signal<Record<string, string>>({});
  readonly newClientName = signal<Record<string, string>>({});

  protected readonly formatDateTime = formatDateTime;

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);

    try {
      const [requests, clients] = await Promise.all([
        this.inboxApi.listContactRequests(),
        this.clientsApi.list(),
      ]);
      this.requests.set(requests);
      this.clients.set(clients);
    } catch (error) {
      this.error.set(errorMessage(error));
    } finally {
      this.loading.set(false);
    }
  }

  setClient(requestId: string, event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    this.selectedClient.update((current) => ({
      ...current,
      [requestId]: value,
    }));
  }

  setNewClientName(requestId: string, event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.newClientName.update((current) => ({
      ...current,
      [requestId]: value,
    }));
  }

  async approve(request: ContactRequest, createCompany = false): Promise<void> {
    const clientId = this.selectedClient()[request.id] || undefined;
    const newClientName = this.newClientName()[request.id]?.trim() || undefined;

    if (!createCompany && !clientId && !newClientName) {
      this.error.set("Selecciona un cliente o escribe el nombre de uno nuevo.");
      return;
    }

    this.actionId.set(request.id);
    this.error.set(null);

    try {
      await this.inboxApi.approveContact(
        request.id,
        createCompany && request.company
          ? {}
          : clientId
            ? { clientId }
            : { newClientName },
      );
      this.success.set(
        createCompany && request.company
          ? `Empresa "${request.company}" creada y contacto autorizado.`
          : "Contacto autorizado.",
      );
      await this.load();
    } catch (error) {
      this.error.set(errorMessage(error));
    } finally {
      this.actionId.set(null);
    }
  }

  async reject(request: ContactRequest): Promise<void> {
    this.actionId.set(request.id);
    this.error.set(null);

    try {
      await this.inboxApi.rejectContact(request.id);
      this.success.set("Solicitud rechazada.");
      await this.load();
    } catch (error) {
      this.error.set(errorMessage(error));
    } finally {
      this.actionId.set(null);
    }
  }
}
