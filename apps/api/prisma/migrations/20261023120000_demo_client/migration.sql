-- Cliente sandbox para el modo demo del administrador.
ALTER TABLE "Client" ADD COLUMN "isDemo" BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX "Client_isDemo_idx" ON "Client"("isDemo");
