-- Varios chats privados por cliente y autoría de mensajes.

CREATE TABLE "TelegramChat" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "clientId" TEXT NOT NULL,
    "telegramChatId" TEXT NOT NULL,
    "label" TEXT,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "TelegramChat_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "TelegramChat_telegramChatId_key" ON "TelegramChat"("telegramChatId");
CREATE INDEX "TelegramChat_clientId_active_idx" ON "TelegramChat"("clientId", "active");

ALTER TABLE "Conversation" ADD COLUMN "chatId" TEXT;
ALTER TABLE "Message" ADD COLUMN "chatId" TEXT;
ALTER TABLE "Message" ADD COLUMN "authorTelegramId" TEXT;
ALTER TABLE "Message" ADD COLUMN "authorName" TEXT;
ALTER TABLE "Message" ADD COLUMN "authorUsername" TEXT;

INSERT INTO "TelegramChat" ("id", "clientId", "telegramChatId", "label", "isPrimary", "active", "createdAt", "updatedAt")
SELECT "id" || '_primary', "id", "telegramChatId", "name", 1, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "Client";

UPDATE "Conversation"
SET "chatId" = (
    SELECT tc."id" FROM "TelegramChat" tc
    WHERE tc."clientId" = "Conversation"."clientId"
    LIMIT 1
);

UPDATE "Message"
SET "chatId" = (
    SELECT c."chatId" FROM "Conversation" c
    WHERE c."id" = "Message"."conversationId"
);

DROP INDEX "Message_conversationId_telegramMessageId_key";
CREATE UNIQUE INDEX "Message_chatId_telegramMessageId_key" ON "Message"("chatId", "telegramMessageId");
CREATE INDEX "Message_chatId_createdAt_idx" ON "Message"("chatId", "createdAt");
CREATE INDEX "Conversation_chatId_status_idx" ON "Conversation"("chatId", "status");

DROP INDEX "Client_telegramChatId_key";
ALTER TABLE "Client" DROP COLUMN "telegramChatId";
