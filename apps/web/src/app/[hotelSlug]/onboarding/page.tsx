import type { Metadata } from "next";
import type { Route } from "next";
import { cookies } from "next/headers";
import Link from "next/link";

import { prisma } from "@hotel-pms/db";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { LOCALE_COOKIE_NAME, parseLocaleCookie } from "@/lib/preferences";
import { requireRole } from "@/lib/require-role";
import { resolveTenant } from "@/lib/tenant";

import { StepBody } from "./step-body";
import { StepRail } from "./step-rail";
import {
  type SetupProgress,
  completedRequiredCount,
  resolveCurrentStep,
  shouldShowCompletionScreen,
} from "./steps";

/**
 * Hotel PMS — Onboarding_Wizard, страница `/{hotelSlug}/onboarding`
 * (task 9.1, Req 18.1, 18.3, 18.4, 18.14, 18.15, 18.17).
 *
 * Server Component. Только HOTEL_OWNER (Req 18.3, 18.4) — RBAC через
 * `requireRole("HOTEL_OWNER")()`. Setup_Progress хранится на глобальной
 * таблице `Tenant` (RLS на ней нет, см. design.md §4.4), поэтому читаем
 * флаги через глобальный `prisma` с явным `where: { id: tenant.id }`;
 * cross-tenant закрыт `requireRole()` (tenant из URL).
 *
 * Поведение:
 *   - текущий шаг определяется из `?step=` с защитой на достижимость
 *     (`resolveCurrentStep`, Req 18.3 — нельзя перепрыгнуть вперёд);
 *   - рейл прогресса (`StepRail`) показывает статус всех пяти шагов;
 *   - тело шага (`StepBody`) — каркас, в который задачи 9.2–9.6 подключат
 *     формы;
 *   - явный выход в дашборд без блокировки (Req 18.4): ссылка «Выйти»;
 *   - при завершённом онбординге (Req 18.15) показываем экран завершения
 *     со ссылкой на шахматку — повторного авто-открытия не происходит.
 *
 * Авто-открытие визарда при входе (Req 18.3) реализуется на стороне
 * дашборда тенанта (`/{hotelSlug}`), который при `shouldAutoOpenWizard`
 * редиректит сюда; сама эта страница доступна и для повторного входа.
 */
export const metadata: Metadata = {
  title: "Hotel PMS — Настройка отеля",
};

export const dynamic = "force-dynamic";

interface OnboardingPageProps {
  readonly searchParams?: { readonly step?: string };
}

export default async function OnboardingPage({
  searchParams,
}: OnboardingPageProps): Promise<JSX.Element> {
  const tenant = await resolveTenant();
  await requireRole("HOTEL_OWNER")();

  const locale = parseLocaleCookie(cookies().get(LOCALE_COOKIE_NAME)?.value);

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

  const progress: SetupProgress = {
    HOTEL_PROFILE: row?.setupHotelProfile ?? false,
    ROOM_TYPES: row?.setupRoomTypes ?? false,
    ROOMS: row?.setupRooms ?? false,
    BASE_RATE_PLAN: row?.setupBaseRatePlan ?? false,
    STAFF_USERS: row?.setupStaffUsers ?? false,
  };

  const dashboardHref = `/${tenant.slug}` as Route;
  const gridHref = `/${tenant.slug}/grid` as Route;

  // Онбординг завершён (Req 18.14, 18.15): экран завершения вместо шагов.
  // Исключение — пользователь намеренно открыл необязательный шаг
  // STAFF_USERS, который ещё не выполнен (поток BASE_RATE_PLAN →
  // STAFF_USERS сохраняется). См. `shouldShowCompletionScreen`.
  if (shouldShowCompletionScreen(progress, searchParams?.step)) {
    return (
      <div className="mx-auto flex max-w-2xl flex-col gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Настройка завершена</CardTitle>
            <CardDescription>
              Отель «{tenant.name}» готов к работе. Можно открывать шахматку и
              принимать брони.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-3">
            <Link href={gridHref}>
              <Button>Перейти к шахматке</Button>
            </Link>
            <Link href={dashboardHref}>
              <Button variant="outline">На панель управления</Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  const current = resolveCurrentStep(progress, searchParams?.step);
  const doneCount = completedRequiredCount(progress);

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Настройка отеля
          </h1>
          <p className="text-sm text-muted-foreground">
            Пять шагов от пустого отеля до рабочей шахматки. Завершено
            обязательных шагов: {doneCount} из 4.
          </p>
        </div>
        {/* Явный выход без потери данных текущего шага (Req 18.4). */}
        <Link href={dashboardHref}>
          <Button variant="ghost">Выйти из настройки</Button>
        </Link>
      </div>

      <StepRail slug={tenant.slug} progress={progress} current={current} />

      <StepBody
        slug={tenant.slug}
        tenantId={tenant.id}
        timezone={tenant.timezone}
        step={current}
        progress={progress}
        locale={locale}
      />
    </div>
  );
}
