import type { Route } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { prisma } from "@hotel-pms/db";

import { auth } from "@/auth";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { resolveTenant } from "@/lib/tenant";

import {
  type SetupProgress,
  canReenterWizard,
  completedRequiredCount,
  shouldAutoOpenWizard,
} from "./onboarding/steps";

/**
 * Hotel PMS — домашняя страница тенанта (`/{hotelSlug}`).
 *
 * Лёгкий лендинг внутри tenant-layout (task 3.6). Здесь же реализуется
 * вход в Onboarding_Wizard (task 9.1, Req 18.3, 18.4):
 *
 *   - Req 18.3: WHEN HOTEL_OWNER входит в свой тенант и все четыре
 *     обязательных флага Setup_Progress = false, THE System
 *     автоматически открывает визард → `redirect()` на `/onboarding`.
 *   - Req 18.4: пока онбординг не завершён, на дашборде показывается
 *     явная точка повторного входа в визард (баннер «Продолжить
 *     настройку»). После завершения (Req 18.15) баннер исчезает.
 *
 * Setup_Progress читается с глобальной таблицы `Tenant` (RLS нет, см.
 * design.md §4.4). Авто-открытие и баннер — только для HOTEL_OWNER.
 */
export const dynamic = "force-dynamic";

export default async function TenantHomePage(): Promise<JSX.Element> {
  const tenant = await resolveTenant();
  const session = await auth();
  const isOwner = session?.user.role === "HOTEL_OWNER";

  // Setup_Progress нужен только владельцу — для решения об авто-открытии
  // и баннере повторного входа в визард.
  let progress: SetupProgress | null = null;
  if (isOwner) {
    const row = await prisma.tenant.findUnique({
      where: { id: tenant.id },
      select: {
        setupHotelProfile: true,
        setupRoomTypes: true,
        setupRooms: true,
        setupBaseRatePlan: true,
        setupStaffUsers: true,
      },
    });
    progress = {
      HOTEL_PROFILE: row?.setupHotelProfile ?? false,
      ROOM_TYPES: row?.setupRoomTypes ?? false,
      ROOMS: row?.setupRooms ?? false,
      BASE_RATE_PLAN: row?.setupBaseRatePlan ?? false,
      STAFF_USERS: row?.setupStaffUsers ?? false,
    };

    // Req 18.3: свежий тенант (все обязательные флаги false) → визард.
    if (shouldAutoOpenWizard(progress)) {
      redirect(`/${tenant.slug}/onboarding`);
    }
  }

  const showWizardBanner = progress !== null && canReenterWizard(progress);

  const sections: ReadonlyArray<{
    href: string;
    title: string;
    description: string;
  }> = [
    {
      href: `/${tenant.slug}/grid`,
      title: "Шахматка",
      description: "Брони по номерам и датам, заезды и выезды.",
    },
    {
      href: `/${tenant.slug}/rooms`,
      title: "Номера",
      description: "Категории номеров и номерной фонд отеля.",
    },
    {
      href: `/${tenant.slug}/rates`,
      title: "Тарифы",
      description: "Цены за ночь по категориям на заданные периоды.",
    },
    {
      href: `/${tenant.slug}/guests`,
      title: "Гости",
      description: "Карточки гостей, поиск по ФИО и телефону.",
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          Панель управления
        </h1>
        <p className="text-sm text-muted-foreground">
          Управление отелем «{tenant.name}».
        </p>
      </div>

      {showWizardBanner && progress !== null ? (
        <Card className="border-primary/40 bg-accent/40">
          <CardHeader>
            <CardTitle>Завершите настройку отеля</CardTitle>
            <CardDescription>
              Готово обязательных шагов: {completedRequiredCount(progress)} из
              4. Пройдите оставшиеся, чтобы открыть полноценную работу с
              бронями.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Link href={`/${tenant.slug}/onboarding` as Route}>
              <Button>Продолжить настройку</Button>
            </Link>
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {sections.map((section) => (
          <Link
            key={section.href}
            href={section.href as Route}
            className="rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <Card className="h-full transition-colors hover:bg-accent">
              <CardHeader>
                <CardTitle>{section.title}</CardTitle>
                <CardDescription>{section.description}</CardDescription>
              </CardHeader>
              <CardContent>
                <span className="text-sm font-medium text-primary">
                  Открыть →
                </span>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
