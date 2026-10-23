-- Eliminación lógica de clientes (archivar y restaurar).

ALTER TABLE "Client" ADD COLUMN "deletedAt" DATETIME;
CREATE INDEX "Client_deletedAt_idx" ON "Client"("deletedAt");
