import {
  idSchema,
  taskCreateSchema,
  taskListQuerySchema,
  taskUpdateSchema,
} from "@anotabot/shared";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import type { AuthGuard } from "../auth/guard";
import { currentUser } from "../auth/session";
import type { TaskService } from "../services/task.service";

interface TaskRoutesOptions {
  taskService: TaskService;
  authGuard: AuthGuard;
}

const idParamsSchema = z.object({ id: idSchema });

export const taskRoutes: FastifyPluginAsync<TaskRoutesOptions> = async (
  app,
  options,
) => {
  app.addHook("preHandler", options.authGuard);

  app.get("/tasks", async (request) => {
    const query = taskListQuerySchema.parse(request.query);
    return options.taskService.list(query);
  });

  app.post("/tasks", async (request, reply) => {
    const input = taskCreateSchema.parse(request.body);
    const task = await options.taskService.create(input, currentUser(request).id);
    return reply.status(201).send(task);
  });

  app.get("/tasks/:id", async (request) => {
    const { id } = idParamsSchema.parse(request.params);
    return options.taskService.detail(id);
  });

  app.patch("/tasks/:id", async (request) => {
    const { id } = idParamsSchema.parse(request.params);
    const input = taskUpdateSchema.parse(request.body);
    return options.taskService.update(id, input, currentUser(request).id);
  });
};
