import { z } from "zod";
import {
  CONVERSATION_STATUSES,
  DRAFT_STATUSES,
  TASK_PRIORITIES,
  TASK_SOURCES,
  TASK_STATUSES,
  USER_ROLES,
} from "./domain";

export const taskStatusSchema = z.enum(TASK_STATUSES);
export const taskPrioritySchema = z.enum(TASK_PRIORITIES);
export const taskSourceSchema = z.enum(TASK_SOURCES);
export const conversationStatusSchema = z.enum(CONVERSATION_STATUSES);
export const draftStatusSchema = z.enum(DRAFT_STATUSES);
export const userRoleSchema = z.enum(USER_ROLES);

export const idSchema = z.string().min(1).max(64);

const titleSchema = z.string().trim().min(1).max(80);
const summarySchema = z.string().trim().min(1).max(500);
const categorySchema = z.string().trim().min(1).max(40);
const criteriaSchema = z.array(z.string().trim().min(1).max(300)).min(1).max(5);
const aiCriteriaSchema = z
  .array(z.string().trim().min(1).max(300))
  .min(1)
  .max(3);

export const aiSummarySchema = z
  .object({
    title: titleSchema,
    summary: summarySchema,
    criteria: aiCriteriaSchema,
    priority: taskPrioritySchema,
    category: categorySchema,
    missingInfo: z
      .array(z.string().trim().min(1).max(200))
      .max(2)
      .default([]),
  })
  .strict();

export type AiSummary = z.infer<typeof aiSummarySchema>;

export const taskDraftPayloadSchema = aiSummarySchema;

export const taskCreateSchema = z
  .object({
    clientId: idSchema,
    title: titleSchema,
    summary: summarySchema,
    criteria: criteriaSchema,
    priority: taskPrioritySchema.default("medium"),
    category: categorySchema.default("other"),
    status: taskStatusSchema.default("backlog"),
  })
  .strict();

export type TaskCreateInput = z.infer<typeof taskCreateSchema>;

const taskEditableFieldsSchema = z.object({
  title: titleSchema,
  summary: summarySchema,
  criteria: criteriaSchema,
  priority: taskPrioritySchema,
  category: categorySchema,
  status: taskStatusSchema,
});

export const taskUpdateSchema = taskEditableFieldsSchema
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: "Debes indicar al menos un campo a actualizar",
  });

export type TaskUpdateInput = z.infer<typeof taskUpdateSchema>;

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export type Pagination = z.infer<typeof paginationSchema>;

export const taskListQuerySchema = paginationSchema
  .extend({
    clientId: idSchema.optional(),
    status: taskStatusSchema.optional(),
    priority: taskPrioritySchema.optional(),
    q: z.string().trim().max(100).optional(),
  })
  .strict();

export type TaskListQuery = z.infer<typeof taskListQuerySchema>;

export const clientCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    company: z.string().trim().max(80).optional(),
    telegramChatId: z.string().regex(/^\d{5,20}$/, "Chat de Telegram inválido"),
    chatLabel: z.string().trim().max(80).optional(),
    timezone: z.string().trim().min(1).max(60).default("Europe/Madrid"),
    notificationsEnabled: z.boolean().default(true),
  })
  .strict();

export type ClientCreateInput = z.infer<typeof clientCreateSchema>;

export const clientUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    company: z.string().trim().max(80).nullable(),
    timezone: z.string().trim().min(1).max(60),
    notificationsEnabled: z.boolean(),
    active: z.boolean(),
  })
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: "Debes indicar al menos un campo a actualizar",
  });

export type ClientUpdateInput = z.infer<typeof clientUpdateSchema>;

export const telegramChatCreateSchema = z
  .object({
    telegramChatId: z.string().regex(/^\d{5,20}$/, "Chat de Telegram inválido"),
    label: z.string().trim().max(80).optional(),
    isPrimary: z.boolean().default(false),
  })
  .strict();

export type TelegramChatCreateInput = z.infer<typeof telegramChatCreateSchema>;

export const telegramChatUpdateSchema = z
  .object({
    label: z.string().trim().max(80).nullable(),
    isPrimary: z.boolean(),
    active: z.boolean(),
  })
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: "Debes indicar al menos un campo a actualizar",
  });

export type TelegramChatUpdateInput = z.infer<typeof telegramChatUpdateSchema>;

export const inboxAskSchema = z
  .object({
    question: z.string().trim().min(1).max(1000),
  })
  .strict();

export type InboxAskInput = z.infer<typeof inboxAskSchema>;

export const contactApproveSchema = z
  .object({
    clientId: idSchema.optional(),
    newClientName: z.string().trim().min(1).max(80).optional(),
  })
  .strict();

export type ContactApproveInput = z.infer<typeof contactApproveSchema>;

export const inboxConfirmSchema = z
  .object({
    title: z.string().trim().min(1).max(80).optional(),
    summary: z.string().trim().min(1).max(500).optional(),
    criteria: z.array(z.string().trim().min(1).max(300)).min(1).max(5).optional(),
    priority: taskPrioritySchema.optional(),
    category: z.string().trim().min(1).max(40).optional(),
  })
  .strict();

export type InboxConfirmInput = z.infer<typeof inboxConfirmSchema>;

export const loginSchema = z
  .object({
    email: z.string().trim().email().max(200).toLowerCase(),
    password: z.string().min(1).max(200),
  })
  .strict();

export type LoginInput = z.infer<typeof loginSchema>;
