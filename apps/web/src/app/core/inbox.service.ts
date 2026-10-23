import { HttpClient } from "@angular/common/http";
import { inject, Injectable } from "@angular/core";
import { firstValueFrom } from "rxjs";
import type { ContactRequest, InboxDraft } from "./models";

@Injectable({ providedIn: "root" })
export class InboxService {
  private readonly http = inject(HttpClient);

  async list(): Promise<InboxDraft[]> {
    const response = await firstValueFrom(
      this.http.get<{ items: InboxDraft[] }>("/api/inbox"),
    );
    return response.items;
  }

  confirm(
    id: string,
    payload: {
      title?: string;
      summary?: string;
      criteria?: string[];
      priority?: string;
      category?: string;
    } = {},
  ): Promise<{ taskId: string }> {
    return firstValueFrom(
      this.http.post<{ taskId: string }>(
        `/api/inbox/${id}/confirm`,
        payload,
      ),
    );
  }

  discard(id: string): Promise<{ ok: boolean }> {
    return firstValueFrom(
      this.http.post<{ ok: boolean }>(`/api/inbox/${id}/discard`, {}),
    );
  }

  ask(id: string, question: string): Promise<{ ok: boolean }> {
    return firstValueFrom(
      this.http.post<{ ok: boolean }>(`/api/inbox/${id}/ask`, { question }),
    );
  }

  async listContactRequests(): Promise<ContactRequest[]> {
    const response = await firstValueFrom(
      this.http.get<{ items: ContactRequest[] }>("/api/contact-requests"),
    );
    return response.items;
  }

  approveContact(
    id: string,
    payload: { clientId?: string; newClientName?: string },
  ): Promise<{ ok: boolean }> {
    return firstValueFrom(
      this.http.post<{ ok: boolean }>(
        `/api/contact-requests/${id}/approve`,
        payload,
      ),
    );
  }

  rejectContact(id: string): Promise<{ ok: boolean }> {
    return firstValueFrom(
      this.http.post<{ ok: boolean }>(
        `/api/contact-requests/${id}/reject`,
        {},
      ),
    );
  }
}
