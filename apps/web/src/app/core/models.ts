import type {
  AiSummary,
  TaskPriority,
  TaskSource,
  TaskStatus,
  UserRole,
} from "@anotabot/shared";

export interface AuthUser {
  id: string;
  email: string;
  role: UserRole;
}

export interface TelegramChat {
  id: string;
  clientId: string;
  telegramChatId: string;
  label: string | null;
  isPrimary: boolean;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Client {
  id: string;
  name: string;
  company: string | null;
  timezone: string;
  notificationsEnabled: boolean;
  active: boolean;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
  chats: TelegramChat[];
}

export interface TaskClient {
  id: string;
  name: string;
  company?: string | null;
  telegramChatId?: string;
  notificationsEnabled?: boolean;
}

export interface Task {
  id: string;
  clientId: string;
  title: string;
  summary: string;
  criteria: string[];
  status: TaskStatus;
  priority: TaskPriority;
  category: string;
  source: TaskSource;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  client?: TaskClient;
}

export interface Message {
  id: string;
  direction: "inbound" | "outbound";
  content: string;
  authorName?: string | null;
  authorUsername?: string | null;
  telegramMessageId?: string | null;
  createdAt: string;
}

export interface TaskDraft {
  id: string;
  status: string;
  payload: AiSummary | null;
  conversation?: {
    id: string;
    messages: Message[];
  };
}

export interface TaskEvent {
  id: string;
  type: string;
  fromValue: string | null;
  toValue: string | null;
  actorType: string;
  metadata: string | null;
  createdAt: string;
  actor?: { id: string; email: string } | null;
}

export interface TaskDetail extends Task {
  client: TaskClient;
  draft: TaskDraft | null;
  events: TaskEvent[];
}

export interface TaskPage {
  items: Task[];
  page: number;
  pageSize: number;
  total: number;
}

export interface ClientList {
  items: Client[];
}

export interface CreateTaskPayload {
  clientId: string;
  title: string;
  summary: string;
  criteria: string[];
  priority: TaskPriority;
  category: string;
  status?: TaskStatus;
}

export interface UpdateTaskPayload {
  title?: string;
  summary?: string;
  criteria?: string[];
  priority?: TaskPriority;
  category?: string;
  status?: TaskStatus;
}

export interface InboxDraft {
  id: string;
  clientId: string;
  conversationId: string;
  status: string;
  payload: import("@anotabot/shared").AiSummary | null;
  createdAt: string;
  client: { id: string; name: string; company: string | null };
  conversation: { messages: Message[] };
}

export interface ContactRequest {
  id: string;
  telegramChatId: string;
  authorName: string | null;
  authorUsername: string | null;
  company: string | null;
  message: string;
  status: string;
  createdAt: string;
}
