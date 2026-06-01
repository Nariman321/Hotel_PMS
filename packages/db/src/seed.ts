/**
 * Hotel PMS — seed для локальной разработки (task 1.10).
 *
 * Создаёт минимальное рабочее окружение одного тенанта:
 *   - 1 Tenant (`grand-hotel`);
 *   - 1 HOTEL_OWNER (email/пароль из env или дефолтные);
 *   - 5 Room_Type (с переводом названия на ru);
 *   - 30 Room (по 6 на каждый тип, этаж 1–5, Housekeeping=CLEAN);
 *   - 1 базовый Rate_Plan на год для каждого Room_Type.
 *
 * Идемпотентно: повторный запуск не плодит дубликаты (upsert по slug/
 * email/коду). Запускается под ролью владельца БД (`neondb_owner`,
 * BYPASSRLS) — это setup-скрипт, а не доменная операция, поэтому
 * `withTenant`/RLS не используются.
 *
 * Запуск: `pnpm --filter db seed`.
 */

import bcrypt from "bcryptjs";

import { prisma } from "./client.js";

const TENANT_SLUG = process.env.SEED_TENANT_SLUG ?? "grand-hotel";
const OWNER_EMAIL = process.env.SEED_OWNER_EMAIL ?? "owner@grand-hotel.kz";
const OWNER_PASSWORD = process.env.SEED_OWNER_PASSWORD ?? "ChangeMe123!";

interface RoomTypeSeed {
  readonly code: string;
  readonly name: string;
  readonly baseCapacity: number;
  readonly bedType:
    | "SINGLE"
    | "DOUBLE"
    | "TWIN"
    | "KING"
    | "QUEEN"
    | "BUNK"
    | "SOFA";
  readonly pricePerNight: string;
}

const ROOM_TYPES: readonly RoomTypeSeed[] = [
  {
    code: "STD_SGL",
    name: "Стандарт одноместный",
    baseCapacity: 1,
    bedType: "SINGLE",
    pricePerNight: "12000.00",
  },
  {
    code: "STD_DBL",
    name: "Стандарт двухместный",
    baseCapacity: 2,
    bedType: "DOUBLE",
    pricePerNight: "18000.00",
  },
  {
    code: "TWIN",
    name: "Твин",
    baseCapacity: 2,
    bedType: "TWIN",
    pricePerNight: "19000.00",
  },
  {
    code: "DELUXE",
    name: "Делюкс",
    baseCapacity: 2,
    bedType: "KING",
    pricePerNight: "28000.00",
  },
  {
    code: "SUITE",
    name: "Люкс",
    baseCapacity: 4,
    bedType: "QUEEN",
    pricePerNight: "45000.00",
  },
];

async function main(): Promise<void> {
  // eslint-disable-next-line no-console
  console.log(`[seed] tenant=${TENANT_SLUG} owner=${OWNER_EMAIL}`);

  const tenant = await prisma.tenant.upsert({
    where: { slug: TENANT_SLUG },
    update: {},
    create: {
      slug: TENANT_SLUG,
      name: "Grand Hotel",
      contactEmail: OWNER_EMAIL,
      timezone: "Asia/Almaty",
      defaultLocale: "ru",
      currency: "KZT",
      // Свежий тенант: онбординг пройден (для удобства локальной разработки).
      setupHotelProfile: true,
      setupRoomTypes: true,
      setupRooms: true,
      setupBaseRatePlan: true,
      setupStaffUsers: true,
    },
    select: { id: true },
  });

  const passwordHash = await bcrypt.hash(OWNER_PASSWORD, 12);
  await prisma.user.upsert({
    where: { email_tenantId: { email: OWNER_EMAIL, tenantId: tenant.id } },
    update: {},
    create: {
      tenantId: tenant.id,
      email: OWNER_EMAIL,
      passwordHash,
      role: "HOTEL_OWNER",
      fullName: "Владелец отеля",
      preferredLocale: "ru",
    },
  });

  // Год действия базового тарифа: с начала текущего месяца на 365 дней.
  const now = new Date();
  const validFrom = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
  );
  const validTo = new Date(validFrom.getTime() + 364 * 86_400_000);

  let roomNumber = 101;
  let floor = 1;
  let createdInFloor = 0;

  for (const rt of ROOM_TYPES) {
    const existing = await prisma.roomType.findFirst({
      where: { tenantId: tenant.id, code: rt.code, deletedAt: null },
      select: { id: true },
    });
    const roomType =
      existing ??
      (await prisma.roomType.create({
        data: {
          tenantId: tenant.id,
          code: rt.code,
          baseCapacity: rt.baseCapacity,
          bedType: rt.bedType,
          translations: { create: [{ locale: "ru", name: rt.name }] },
        },
        select: { id: true },
      }));

    // 6 номеров на тип = 30 всего.
    for (let i = 0; i < 6; i += 1) {
      const number = String(roomNumber);
      roomNumber += 1;
      createdInFloor += 1;
      if (createdInFloor >= 6) {
        floor += 1;
        createdInFloor = 0;
        roomNumber = floor * 100 + 1;
      }
      const exists = await prisma.room.findFirst({
        where: { tenantId: tenant.id, number, deletedAt: null },
        select: { id: true },
      });
      if (!exists) {
        await prisma.room.create({
          data: {
            tenantId: tenant.id,
            number,
            roomTypeId: roomType.id,
            floor,
            housekeepingStatus: "CLEAN",
          },
        });
      }
    }

    // Базовый тариф на год.
    const hasPlan = await prisma.ratePlan.findFirst({
      where: { tenantId: tenant.id, roomTypeId: roomType.id, deletedAt: null },
      select: { id: true },
    });
    if (!hasPlan) {
      await prisma.ratePlan.create({
        data: {
          tenantId: tenant.id,
          roomTypeId: roomType.id,
          name: `Базовый тариф — ${rt.name}`,
          validFrom,
          validTo,
          pricePerNight: rt.pricePerNight,
        },
      });
    }
  }

  const roomCount = await prisma.room.count({
    where: { tenantId: tenant.id, deletedAt: null },
  });
  // eslint-disable-next-line no-console
  console.log(
    `[seed] done: ${ROOM_TYPES.length} room types, ${roomCount} rooms`,
  );
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (err) => {
    // eslint-disable-next-line no-console
    console.error("[seed] failed", err);
    await prisma.$disconnect();
    process.exit(1);
  });
