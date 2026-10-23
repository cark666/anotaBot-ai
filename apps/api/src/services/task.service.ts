import type {
  TaskCreateInput,
  TaskListQuery,
  TaskStatus,
  TaskUpdateInput,
} from "@anotabot/shared";
import { canTransition } from "@anotabot/shared";
import type { Task } from "@prisma/client";
import { conflict, notFound } from "../lib/errors";
import { parseStringArray, serialize } from "../lib/json";
import type { TaskDetail, TaskRepository } from "../repositories/task.repository";
import type { ClientRepository } from "../repositories/client.repository";
import type { StatusNotifier } from "../notifications/service";

function parseJson(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function toTaskDto(task: Task) {
  return { ...task, criteria: parseStringArray(task.criteria) };
}

function toTaskDetail(task: TaskDetail) {
  return {
    ...task,
    criteria: parseStringArray(task.criteria),
    draft: task.draft
      ? { ...task.draft, payload: parseJson(task.draft.payload) }
      : null,
  };
}

function editedEvent(
  field: string,
  from: string,
  to: string,
  actorId: string,
) {
  return {
    type: "edited",
    fromValue: from,
    toValue: to,
    actorType: "user",
    actorId,
    metadata: serialize({ field }),
  };
}

export class TaskService {
  constructor(
    private readonly tasks: TaskRepository,
    private readonly clients: ClientRepository,
    private readonly notifier?: StatusNotifier,
  ) {}

  async list(query: TaskListQuery) {
    const { items, total } = await this.tasks.findMany(query);
    return {
      items: items.map(toTaskDto),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  async detail(id: string) {
    const task = await this.tasks.findDetail(id);
    if (!task) {
      throw notFound("Tarea no encontrada");
    }
    return toTaskDetail(task);
  }

  async create(input: TaskCreateInput, userId: string) {
    const client = await this.clients.findById(input.clientId);
    if (!client) {
      throw notFound("Cliente no encontrado");
    }

    const task = await this.tasks.createWithEvent(
      {
        id: crypto.randomUUID(),
        clientId: input.clientId,
        title: input.title,
        summary: input.summary,
        criteria: serialize(input.criteria),
        status: input.status,
        priority: input.priority,
        category: input.category,
        source: "manual",
        createdById: userId,
      },
      {
        type: "created",
        actorType: "user",
        actorId: userId,
        toValue: input.status,
      },
    );

    this.notifier?.notifyStatusChange(task.id);

    return toTaskDto(task);
  }

  async update(id: string, input: TaskUpdateInput, userId: string) {
    const current = await this.tasks.findById(id);
    if (!current) {
      throw notFound("Tarea no encontrada");
    }

    const data: Record<string, unknown> = {};
    const events: Parameters<TaskRepository["updateWithEvents"]>[2] = [];

    if (input.title !== undefined && input.title !== current.title) {
      data.title = input.title;
      events.push(editedEvent("title", current.title, input.title, userId));
    }

    if (input.summary !== undefined && input.summary !== current.summary) {
      data.summary = input.summary;
      events.push(editedEvent("summary", current.summary, input.summary, userId));
    }

    if (
      input.criteria !== undefined &&
      serialize(input.criteria) !== current.criteria
    ) {
      data.criteria = serialize(input.criteria);
      events.push(
        editedEvent(
          "criteria",
          current.criteria,
          serialize(input.criteria),
          userId,
        ),
      );
    }

    if (input.priority !== undefined && input.priority !== current.priority) {
      data.priority = input.priority;
      events.push(
        editedEvent("priority", current.priority, input.priority, userId),
      );
    }

    if (input.category !== undefined && input.category !== current.category) {
      data.category = input.category;
      events.push(
        editedEvent("category", current.category, input.category, userId),
      );
    }

    if (input.status !== undefined && input.status !== current.status) {
      const from = current.status as TaskStatus;
      const to = input.status;

      if (!canTransition(from, to)) {
        throw conflict(`No se puede pasar de "${from}" a "${to}"`);
      }

      data.status = to;
      data.closedAt = to === "done" || to === "cancelled" ? new Date() : null;
      events.push({
        type: "status_changed",
        fromValue: from,
        toValue: to,
        actorType: "user",
        actorId: userId,
      });
    }

    if (events.length === 0) {
      return toTaskDto(current);
    }

    const task = await this.tasks.updateWithEvents(id, data, events);

    if (input.status !== undefined && input.status !== current.status) {
      this.notifier?.notifyStatusChange(task.id);
    }

    return toTaskDto(task);
  }
}
