import { HttpClient, HttpParams } from "@angular/common/http";
import { inject, Injectable } from "@angular/core";
import { firstValueFrom } from "rxjs";
import type {
  Client,
  ClientList,
  CreateTaskPayload,
  TaskDetail,
  TaskPage,
  UpdateTaskPayload,
} from "./models";
import type { TaskPriority, TaskStatus } from "@anotabot/shared";

export interface TaskFilters {
  page?: number;
  pageSize?: number;
  clientId?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  q?: string;
}

@Injectable({ providedIn: "root" })
export class TaskService {
  private readonly http = inject(HttpClient);

  list(filters: TaskFilters): Promise<TaskPage> {
    let params = new HttpParams()
      .set("page", String(filters.page ?? 1))
      .set("pageSize", String(filters.pageSize ?? 20));

    if (filters.clientId) {
      params = params.set("clientId", filters.clientId);
    }
    if (filters.status) {
      params = params.set("status", filters.status);
    }
    if (filters.priority) {
      params = params.set("priority", filters.priority);
    }
    if (filters.q) {
      params = params.set("q", filters.q);
    }

    return firstValueFrom(this.http.get<TaskPage>("/api/tasks", { params }));
  }

  get(id: string): Promise<TaskDetail> {
    return firstValueFrom(this.http.get<TaskDetail>(`/api/tasks/${id}`));
  }

  create(payload: CreateTaskPayload): Promise<TaskDetail> {
    return firstValueFrom(this.http.post<TaskDetail>("/api/tasks", payload));
  }

  update(id: string, payload: UpdateTaskPayload): Promise<TaskDetail> {
    return firstValueFrom(
      this.http.patch<TaskDetail>(`/api/tasks/${id}`, payload),
    );
  }
}

@Injectable({ providedIn: "root" })
export class ClientService {
  private readonly http = inject(HttpClient);

  async list(): Promise<Client[]> {
    const response = await firstValueFrom(
      this.http.get<ClientList>("/api/clients"),
    );
    return response.items;
  }

  create(payload: {
    name: string;
    company?: string;
    telegramChatId: string;
    chatLabel?: string;
  }): Promise<Client> {
    return firstValueFrom(this.http.post<Client>("/api/clients", payload));
  }

  update(
    id: string,
    payload: Partial<
      Pick<Client, "name" | "company" | "notificationsEnabled" | "active">
    >,
  ): Promise<Client> {
    return firstValueFrom(
      this.http.patch<Client>(`/api/clients/${id}`, payload),
    );
  }

  addChat(
    clientId: string,
    payload: { telegramChatId: string; label?: string; isPrimary?: boolean },
  ): Promise<Client> {
    return firstValueFrom(
      this.http.post<Client>(`/api/clients/${clientId}/chats`, payload),
    );
  }

  updateChat(
    clientId: string,
    chatId: string,
    payload: { label?: string | null; isPrimary?: boolean; active?: boolean },
  ): Promise<Client> {
    return firstValueFrom(
      this.http.patch<Client>(
        `/api/clients/${clientId}/chats/${chatId}`,
        payload,
      ),
    );
  }

  remove(clientId: string): Promise<Client> {
    return firstValueFrom(
      this.http.delete<Client>(`/api/clients/${clientId}`),
    );
  }

  restore(clientId: string): Promise<Client> {
    return firstValueFrom(
      this.http.post<Client>(`/api/clients/${clientId}/restore`, {}),
    );
  }
}
