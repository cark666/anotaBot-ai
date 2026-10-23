import { Algorithm, hash } from "@node-rs/argon2";
import { PrismaClient } from "@prisma/client";
import { taskDraftPayloadSchema } from "@anotabot/shared";

const prisma = new PrismaClient();
const now = new Date();

const ARGON2_OPTIONS = {
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
  algorithm: Algorithm.Argon2id,
};

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Falta ${name} en el entorno`);
  }
  return value;
}

async function seedUsers() {
  const adminEmail = requireEnv("ADMIN_EMAIL").trim().toLowerCase();
  const admin = await prisma.user.upsert({
    where: { email: adminEmail },
    update: {
      passwordHash: await hash(requireEnv("ADMIN_PASSWORD"), ARGON2_OPTIONS),
      role: "admin",
      active: true,
    },
    create: {
      id: "usr_admin",
      email: adminEmail,
      passwordHash: await hash(requireEnv("ADMIN_PASSWORD"), ARGON2_OPTIONS),
      role: "admin",
    },
  });

  const memberEmail = process.env.MEMBER_EMAIL?.trim().toLowerCase();
  const memberPassword = process.env.MEMBER_PASSWORD;

  if (!memberEmail || !memberPassword) {
    return { admin };
  }

  const member = await prisma.user.upsert({
    where: { email: memberEmail },
    update: {
      passwordHash: await hash(memberPassword, ARGON2_OPTIONS),
      role: "member",
      active: true,
    },
    create: {
      id: "usr_member",
      email: memberEmail,
      passwordHash: await hash(memberPassword, ARGON2_OPTIONS),
      role: "member",
    },
  });

  return { admin, member };
}

async function seedClients() {
  const acme = await prisma.client.upsert({
    where: { id: "cli_acme" },
    update: {
      name: "Acme Studio",
      company: "Acme Studio S.L.",
      notificationsEnabled: true,
      active: true,
    },
    create: {
      id: "cli_acme",
      name: "Acme Studio",
      company: "Acme Studio S.L.",
      timezone: "Europe/Madrid",
    },
  });

  const norte = await prisma.client.upsert({
    where: { id: "cli_norte" },
    update: {
      name: "Norte Digital",
      company: "Norte Digital",
      notificationsEnabled: false,
      active: true,
    },
    create: {
      id: "cli_norte",
      name: "Norte Digital",
      company: "Norte Digital",
      timezone: "Europe/Madrid",
      notificationsEnabled: false,
    },
  });

  await prisma.telegramChat.updateMany({
    where: { clientId: { in: [acme.id, norte.id] } },
    data: { isPrimary: false },
  });

  const acmeChat = await prisma.telegramChat.upsert({
    where: { telegramChatId: "100000001" },
    update: {
      clientId: acme.id,
      label: "Ana",
      isPrimary: true,
      active: true,
    },
    create: {
      id: "tgc_acme_ana",
      clientId: acme.id,
      telegramChatId: "100000001",
      label: "Ana",
      isPrimary: true,
    },
  });

  await prisma.telegramChat.upsert({
    where: { telegramChatId: "100000003" },
    update: {
      clientId: acme.id,
      label: "Luis",
      isPrimary: false,
      active: true,
    },
    create: {
      id: "tgc_acme_luis",
      clientId: acme.id,
      telegramChatId: "100000003",
      label: "Luis",
      isPrimary: false,
    },
  });

  await prisma.telegramChat.upsert({
    where: { telegramChatId: "100000002" },
    update: {
      clientId: norte.id,
      label: "Norte Digital",
      isPrimary: true,
      active: true,
    },
    create: {
      id: "tgc_norte",
      clientId: norte.id,
      telegramChatId: "100000002",
      label: "Norte Digital",
      isPrimary: true,
    },
  });

  return { acme, norte, acmeChat };
}

async function seedConversation(clientId: string, chatId: string) {
  const conversation = await prisma.conversation.upsert({
    where: { id: "cnv_acme_banner" },
    update: {
      clientId,
      chatId,
      status: "awaiting_confirmation",
      lastMessageAt: now,
    },
    create: {
      id: "cnv_acme_banner",
      clientId,
      chatId,
      status: "awaiting_confirmation",
      startedAt: new Date(now.getTime() - 10 * 60 * 1000),
      lastMessageAt: now,
    },
  });

  await prisma.message.upsert({
    where: { id: "msg_acme_1" },
    update: {
      conversationId: conversation.id,
      chatId,
      authorTelegramId: "7001",
      authorName: "Ana",
      authorUsername: "ana_acme",
    },
    create: {
      id: "msg_acme_1",
      conversationId: conversation.id,
      chatId,
      telegramMessageId: "9001",
      authorTelegramId: "7001",
      authorName: "Ana",
      authorUsername: "ana_acme",
      direction: "inbound",
      content: "Hola, quiero cambiar el banner de la home por la nueva creatividad.",
    },
  });

  await prisma.message.upsert({
    where: { id: "msg_acme_2" },
    update: {
      conversationId: conversation.id,
      chatId,
      authorTelegramId: "7001",
      authorName: "Ana",
      authorUsername: "ana_acme",
    },
    create: {
      id: "msg_acme_2",
      conversationId: conversation.id,
      chatId,
      telegramMessageId: "9002",
      authorTelegramId: "7001",
      authorName: "Ana",
      authorUsername: "ana_acme",
      direction: "inbound",
      content: "Que se vea bien en móvil también, por favor.",
    },
  });

  return conversation;
}

async function seedTasks(clientIds: { acme: string; norte: string }, adminId: string) {
  const fixtures = [
    {
      id: "tsk_banner",
      clientId: clientIds.acme,
      title: "Cambiar el banner de la home",
      summary: "Sustituir la imagen actual del banner por la nueva creatividad.",
      criteria: [
        "El banner muestra la nueva imagen en escritorio",
        "El banner se adapta a móvil sin recortes",
      ],
      status: "in_progress",
      priority: "high",
      category: "contenido",
      source: "telegram",
      createdById: null,
    },
    {
      id: "tsk_contact_form",
      clientId: clientIds.acme,
      title: "Aviso por email en el formulario de contacto",
      summary: "Enviar un aviso por email cuando un visitante rellene el formulario.",
      criteria: ["Cada envío genera un email al equipo"],
      status: "todo",
      priority: "medium",
      category: "funcionalidad",
      source: "telegram",
      createdById: null,
    },
    {
      id: "tsk_services_copy",
      clientId: clientIds.norte,
      title: "Revisar los textos de la página de servicios",
      summary: "Ajustar tono y ortografía de la página de servicios.",
      criteria: ["Los textos revisados están publicados"],
      status: "backlog",
      priority: "low",
      category: "contenido",
      source: "manual",
      createdById: adminId,
    },
    {
      id: "tsk_footer_link",
      clientId: clientIds.norte,
      title: "Corregir el enlace roto del footer",
      summary: "El enlace de aviso legal devuelve 404.",
      criteria: ["El enlace abre la página de aviso legal"],
      status: "done",
      priority: "high",
      category: "incidencia",
      source: "manual",
      createdById: adminId,
      closedAt: now,
    },
    {
      id: "tsk_blog_migration",
      clientId: clientIds.acme,
      title: "Migrar el blog a la nueva plantilla",
      summary: "Trasladar las entradas del blog al nuevo diseño.",
      criteria: ["Las entradas antiguas siguen accesibles"],
      status: "cancelled",
      priority: "urgent",
      category: "contenido",
      source: "telegram",
      createdById: null,
      closedAt: now,
    },
  ] as const;

  const tasks = new Map<string, string>();

  for (const fixture of fixtures) {
    const { criteria, ...data } = fixture;
    const task = await prisma.task.upsert({
      where: { id: fixture.id },
      update: { ...data, criteria: JSON.stringify(criteria) },
      create: {
        ...data,
        criteria: JSON.stringify(criteria),
        createdAt: new Date(now.getTime() - 60 * 60 * 1000),
        updatedAt: now,
      },
    });
    tasks.set(task.id, task.id);
  }

  return tasks;
}

async function seedDraft(conversationId: string, clientId: string, taskId: string) {
  const payload = taskDraftPayloadSchema.parse({
    title: "Cambiar el banner de la home",
    summary: "Sustituir la imagen del banner por la nueva creatividad, adaptada a móvil.",
    criteria: [
      "El banner muestra la nueva imagen en escritorio",
      "El banner se adapta a móvil sin recortes",
    ],
    priority: "high",
    category: "contenido",
    missingInfo: [],
  });

  await prisma.taskDraft.upsert({
    where: { id: "drf_banner" },
    update: { status: "confirmed", taskId },
    create: {
      id: "drf_banner",
      conversationId,
      clientId,
      payload: JSON.stringify(payload),
      status: "confirmed",
      taskId,
    },
  });
}

async function seedEvents(
  taskIds: Map<string, string>,
  adminId: string,
): Promise<void> {
  const events = [
    {
      id: "evt_banner_created",
      taskId: taskIds.get("tsk_banner")!,
      type: "created",
      actorType: "bot",
      toValue: "in_progress",
    },
    {
      id: "evt_contact_created",
      taskId: taskIds.get("tsk_contact_form")!,
      type: "created",
      actorType: "bot",
      toValue: "todo",
    },
    {
      id: "evt_services_created",
      taskId: taskIds.get("tsk_services_copy")!,
      type: "created",
      actorType: "user",
      actorId: adminId,
      toValue: "backlog",
    },
    {
      id: "evt_footer_created",
      taskId: taskIds.get("tsk_footer_link")!,
      type: "created",
      actorType: "user",
      actorId: adminId,
      toValue: "done",
    },
    {
      id: "evt_blog_created",
      taskId: taskIds.get("tsk_blog_migration")!,
      type: "created",
      actorType: "bot",
      toValue: "cancelled",
    },
  ];

  for (const event of events) {
    await prisma.taskEvent.upsert({
      where: { id: event.id },
      update: {},
      create: event,
    });
  }
}

async function main(): Promise<void> {
  const { admin } = await seedUsers();
  const clients = await seedClients();
  const conversation = await seedConversation(
    clients.acme.id,
    clients.acmeChat.id,
  );
  const taskIds = await seedTasks(
    { acme: clients.acme.id, norte: clients.norte.id },
    admin.id,
  );
  await seedDraft(conversation.id, clients.acme.id, taskIds.get("tsk_banner")!);
  await seedEvents(taskIds, admin.id);

  console.info(
    "Seed completado: 2 clientes, 3 chats, 5 tareas y usuarios de desarrollo.",
  );
}

main()
  .catch((error: unknown) => {
    console.error("Error en el seed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
