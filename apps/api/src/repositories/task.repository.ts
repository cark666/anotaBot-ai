import type { Prisma, PrismaClient, Task } from "@prisma/client";
import { withDbRetry } from "../lib/db-retry";

export interface TaskListFilters {
  page: number;
  pageSize: number;
  clientId?: string;
  status?: string;
  priority?: string;
  q?: string;
}

const detailInclude = {
  client: {
    select: {
      id: true,
      name: true,
      company: true,
      notificationsEnabled: true,
    },
  },
  draft: {
    include: {
      conversation: {
        include: {
          messages: { orderBy: { createdAt: "asc" } },
        },
      },
    },
  },
  events: {
    orderBy: { createdAt: "asc" },
    include: { actor: { select: { id: true, email: true } } },
  },
} satisfies Prisma.TaskInclude;

export type TaskDetail = Prisma.TaskGetPayload<{ include: typeof detailInclude }>;

export interface NewTaskEvent {
  type: string;
  fromValue?: string | null;
  toValue?: string | null;
  actorType: string;
  actorId?: string | null;
  metadata?: string | null;
}

export class TaskRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findMany(filters: TaskListFilters): Promise<{ items: Task[]; total: number }> {
    const where: Prisma.TaskWhereInput = {
      clientId: filters.clientId,
      status: filters.status,
      priority: filters.priority,
      client: { isDemo: false },
    };

    if (filters.q) {
      where.OR = [
        { title: { contains: filters.q } },
        { summary: { contains: filters.q } },
      ];
    }

    const [items, total] = await this.prisma.$transaction([
      this.prisma.task.findMany({
        where,
        orderBy: { updatedAt: "desc" },
        skip: (filters.page - 1) * filters.pageSize,
        take: filters.pageSize,
        include: { client: { select: { id: true, name: true } } },
      }),
      this.prisma.task.count({ where }),
    ]);

    return { items, total };
  }

  findById(id: string) {
    return this.prisma.task.findUnique({ where: { id } });
  }

  findDetail(id: string): Promise<TaskDetail | null> {
    return this.prisma.task.findUnique({ where: { id }, include: detailInclude });
  }

  createWithEvent(
    data: Prisma.TaskUncheckedCreateInput,
    event: NewTaskEvent,
  ): Promise<Task> {
    return withDbRetry(() =>
      this.prisma.$transaction(async (tx) => {
        const task = await tx.task.create({ data });
        await tx.taskEvent.create({
          data: { id: crypto.randomUUID(), taskId: task.id, ...event },
        });
        return task;
      }),
    );
  }

  updateWithEvents(
    id: string,
    data: Prisma.TaskUpdateInput,
    events: NewTaskEvent[],
  ): Promise<Task> {
    return withDbRetry(() =>
      this.prisma.$transaction(async (tx) => {
        const task = await tx.task.update({ where: { id }, data });
        for (const event of events) {
          await tx.taskEvent.create({
            data: { id: crypto.randomUUID(), taskId: id, ...event },
          });
        }
        return task;
      }),
    );
  }
}
