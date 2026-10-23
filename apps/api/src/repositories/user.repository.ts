import type { PrismaClient } from "@prisma/client";

export class UserRepository {
  constructor(private readonly prisma: PrismaClient) {}

  findByEmail(email: string) {
    return this.prisma.user.findUnique({ where: { email } });
  }

  findActiveById(id: string) {
    return this.prisma.user.findFirst({ where: { id, active: true } });
  }
}
