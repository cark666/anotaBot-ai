import {
  contactApproveSchema,
  idSchema,
  inboxAskSchema,
  inboxConfirmSchema,
} from "@anotabot/shared";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import type { AuthGuard } from "../auth/guard";
import { requireRole } from "../auth/guard";
import { currentUser } from "../auth/session";
import type { InboxService } from "../inbox/service";

interface InboxRoutesOptions {
  inboxService: InboxService;
  authGuard: AuthGuard;
}

const idParamsSchema = z.object({ id: idSchema });

export const inboxRoutes: FastifyPluginAsync<InboxRoutesOptions> = async (
  app,
  options,
) => {
  app.addHook("preHandler", options.authGuard);
  app.addHook("preHandler", requireRole("admin"));

  app.get("/inbox", async () => ({
    items: await options.inboxService.listDrafts(),
  }));

  app.post("/inbox/:id/confirm", async (request) => {
    const { id } = idParamsSchema.parse(request.params);
    const overrides = inboxConfirmSchema.parse(request.body ?? {});
    const taskId = await options.inboxService.confirm(
      id,
      {
        type: "user",
        id: currentUser(request).id,
      },
      overrides,
    );
    return { taskId };
  });

  app.post("/inbox/:id/discard", async (request) => {
    const { id } = idParamsSchema.parse(request.params);
    await options.inboxService.discard(id);
    return { ok: true };
  });

  app.post("/inbox/:id/ask", async (request) => {
    const { id } = idParamsSchema.parse(request.params);
    const { question } = inboxAskSchema.parse(request.body);
    await options.inboxService.ask(id, question);
    return { ok: true };
  });

  app.get("/contact-requests", async () => ({
    items: await options.inboxService.listContactRequests(),
  }));

  app.post("/contact-requests/:id/approve", async (request) => {
    const { id } = idParamsSchema.parse(request.params);
    const input = contactApproveSchema.parse(request.body);
    await options.inboxService.approveContact(id, input);
    return { ok: true };
  });

  app.post("/contact-requests/:id/reject", async (request) => {
    const { id } = idParamsSchema.parse(request.params);
    await options.inboxService.rejectContact(id);
    return { ok: true };
  });
};
