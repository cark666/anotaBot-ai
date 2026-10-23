import { z } from "zod";

export interface TelegramChat {
  id: number;
  type?: string;
}

export interface TelegramUser {
  id: number;
  is_bot?: boolean;
  first_name?: string;
  last_name?: string;
  username?: string;
}

export interface TelegramMessage {
  message_id: number;
  chat: TelegramChat;
  from?: TelegramUser;
  text?: string;
}

export interface TelegramCallbackQuery {
  id: string;
  from: TelegramUser;
  data?: string;
  message?: TelegramMessage;
}

export interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
  callback_query?: TelegramCallbackQuery;
}

const chatSchema = z.object({ id: z.number().int() }).passthrough();

const messageSchema = z
  .object({
    message_id: z.number().int(),
    chat: chatSchema,
    from: z.object({ id: z.number().int() }).passthrough().optional(),
    text: z.string().optional(),
  })
  .passthrough();

export const telegramUpdateSchema = z
  .object({
    update_id: z.number().int(),
    message: messageSchema.optional(),
    callback_query: z
      .object({
        id: z.string().min(1),
        from: z.object({ id: z.number().int() }).passthrough(),
        data: z.string().optional(),
        message: messageSchema.optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();
