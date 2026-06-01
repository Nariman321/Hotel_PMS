import { prisma, withTenant } from "@hotel-pms/db";
import { formatKzt, todayIsoInTimezone, type Locale } from "@hotel-pms/shared";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

import { pickLocalizedName } from "../_components/localized-name";
import { BaseRatePlanStep, type BaseRatePlanRow } from "./base-rate-plan-step";
import { HotelProfileForm } from "./hotel-profile-form";
import { DEFAULT_LOCALE, DEFAULT_TIMEZONE } from "./hotel-profile-validation";
import { RoomTypesStep, type RoomTypeListItem } from "./room-types-step";
import { RoomsStep, type RoomTypeOption } from "./rooms-step";
import { StaffStep, type StaffInviteRow } from "./staff-step";
import {
  ONBOARDING_STEP_BY_KEY,
  type OnboardingStepKey,
  type SetupProgress,
  firstIncompleteStep,
} from "./steps";

/**
 * Hotel PMS — тело текущего шага Onboarding_Wizard (task 9.1, 9.2).
 *
 * Server Component. Маршрутизирует по `step.key` к телу шага:
 *
 *   - HOTEL_PROFILE  (task 9.2) — реализовано: форма профиля отеля.
 *   - ROOM_TYPES     (task 9.3) — каркас, форма в следующей задаче.
 *   - ROOMS          (task 9.4) — каркас.
 *   - BASE_RATE_PLAN (task 9.5) — каркас.
 *   - STAFF_USERS    (task 9.6) — каркас.
 *
 * `nextHref` для перехода после завершения шага (Req 18.14) считается от
 * `progress` с учётом того, что текущий шаг станет завершённым: берём
 * следующий незавершённый шаг, либо дашборд тенанта, если обязательные
 * шаги закрыты.
 */
export interface StepBodyProps {
  readonly slug: string;
  readonly tenantId: string;
  readonly timezone: string;
  readonly step: OnboardingStepKey;
  readonly progress: SetupProgress;
  readonly locale: Locale;
}

/**
 * Куда перейти после успешного завершения шага `step` (Req 18.14).
 * Эмулируем будущее состояние: текущий шаг = true, затем ищем первый
 * незавершённый. Если такого нет — на сам визард (страница покажет экран
 * завершения по `isOnboardingComplete`).
 */
function nextHrefAfter(
  slug: string,
  progress: SetupProgress,
  step: OnboardingStepKey,
): string {
  const projected: SetupProgress = { ...progress, [step]: true };
  const next = firstIncompleteStep(projected);
  if (next === null) {
    return `/${slug}/onboarding`;
  }
  return `/${slug}/onboarding?step=${next}`;
}

async function HotelProfileStep({
  slug,
  tenantId,
  progress,
  locale,
}: {
  slug: string;
  tenantId: string;
  progress: SetupProgress;
  locale: Locale;
}): Promise<JSX.Element> {
  const row = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { name: true, timezone: true, defaultLocale: true },
  });

  return (
    <HotelProfileForm
      locale={locale}
      nextHref={nextHrefAfter(slug, progress, "HOTEL_PROFILE")}
      defaults={{
        name: row?.name ?? "",
        timezone: row?.timezone ?? DEFAULT_TIMEZONE,
        defaultLocale:
          (row?.defaultLocale as Locale | undefined) ?? DEFAULT_LOCALE,
      }}
    />
  );
}

async function RoomTypesStepLoader({
  slug,
  tenantId,
  progress,
  locale,
}: {
  slug: string;
  tenantId: string;
  progress: SetupProgress;
  locale: Locale;
}): Promise<JSX.Element> {
  const records = await withTenant(tenantId, async (tx) =>
    tx.roomType.findMany({
      where: { tenantId, deletedAt: null },
      orderBy: [{ code: "asc" }],
      select: {
        id: true,
        code: true,
        baseCapacity: true,
        bedType: true,
        translations: {
          select: { locale: true, name: true, description: true },
        },
      },
    }),
  );

  const items: RoomTypeListItem[] = records.map((rt) => ({
    id: rt.id,
    code: rt.code,
    displayName: pickLocalizedName(rt.translations, locale, rt.code),
    baseCapacity: rt.baseCapacity,
    bedType: rt.bedType,
  }));

  return (
    <RoomTypesStep
      items={items}
      locale={locale}
      nextHref={nextHrefAfter(slug, progress, "ROOM_TYPES")}
    />
  );
}

async function RoomsStepLoader({
  slug,
  tenantId,
  progress,
  locale,
}: {
  slug: string;
  tenantId: string;
  progress: SetupProgress;
  locale: Locale;
}): Promise<JSX.Element> {
  const { roomTypes, roomCount } = await withTenant(tenantId, async (tx) => {
    const roomTypeRecords = await tx.roomType.findMany({
      where: { tenantId, deletedAt: null },
      orderBy: [{ code: "asc" }],
      select: {
        id: true,
        code: true,
        translations: {
          select: { locale: true, name: true, description: true },
        },
      },
    });
    const count = await tx.room.count({
      where: { tenantId, deletedAt: null },
    });
    return { roomTypes: roomTypeRecords, roomCount: count };
  });

  const options: RoomTypeOption[] = roomTypes.map((rt) => ({
    id: rt.id,
    label: `${rt.code} — ${pickLocalizedName(rt.translations, locale, rt.code)}`,
  }));

  return (
    <RoomsStep
      roomTypeOptions={options}
      roomCount={roomCount}
      locale={locale}
      nextHref={nextHrefAfter(slug, progress, "ROOMS")}
    />
  );
}

async function BaseRatePlanStepLoader({
  slug,
  tenantId,
  timezone,
  progress,
  locale,
}: {
  slug: string;
  tenantId: string;
  timezone: string;
  progress: SetupProgress;
  locale: Locale;
}): Promise<JSX.Element> {
  const { roomTypes, plans } = await withTenant(tenantId, async (tx) => {
    const roomTypeRecords = await tx.roomType.findMany({
      where: { tenantId, deletedAt: null },
      orderBy: [{ code: "asc" }],
      select: {
        id: true,
        code: true,
        translations: {
          select: { locale: true, name: true, description: true },
        },
      },
    });
    const planRecords = await tx.ratePlan.findMany({
      where: { tenantId, deletedAt: null },
      orderBy: [{ createdAt: "desc" }],
      select: {
        id: true,
        name: true,
        roomTypeId: true,
        validFrom: true,
        validTo: true,
        pricePerNight: true,
      },
    });
    return { roomTypes: roomTypeRecords, plans: planRecords };
  });

  const labelById = new Map<string, string>();
  const options: RoomTypeOption[] = roomTypes.map((rt) => {
    const label = `${rt.code} — ${pickLocalizedName(rt.translations, locale, rt.code)}`;
    labelById.set(rt.id, label);
    return { id: rt.id, label };
  });

  const planRows: BaseRatePlanRow[] = plans.map((p) => ({
    id: p.id,
    name: p.name,
    roomTypeLabel: labelById.get(p.roomTypeId) ?? "—",
    priceLabel: `${formatKzt(p.pricePerNight.toString())} ₸`,
    validFrom: p.validFrom.toISOString().slice(0, 10),
    validTo: p.validTo.toISOString().slice(0, 10),
  }));

  return (
    <BaseRatePlanStep
      roomTypeOptions={options}
      plans={planRows}
      todayIso={todayIsoInTimezone(timezone)}
      locale={locale}
      nextHref={nextHrefAfter(slug, progress, "BASE_RATE_PLAN")}
    />
  );
}

async function StaffStepLoader({
  slug,
  tenantId,
  progress,
  locale,
}: {
  slug: string;
  tenantId: string;
  progress: SetupProgress;
  locale: Locale;
}): Promise<JSX.Element> {
  const records = await withTenant(tenantId, async (tx) =>
    tx.invitation.findMany({
      where: { tenantId, status: "PENDING" },
      orderBy: [{ createdAt: "desc" }],
      select: { id: true, email: true, role: true },
    }),
  );

  const invites: StaffInviteRow[] = records.map((inv) => ({
    id: inv.id,
    email: inv.email,
    role: inv.role,
  }));

  return (
    <StaffStep
      invites={invites}
      locale={locale}
      nextHref={nextHrefAfter(slug, progress, "STAFF_USERS")}
    />
  );
}

export async function StepBody({
  slug,
  tenantId,
  timezone,
  step,
  progress,
  locale,
}: StepBodyProps): Promise<JSX.Element> {
  const meta = ONBOARDING_STEP_BY_KEY.get(step);
  const done = progress[step] === true;

  let body: JSX.Element;
  if (step === "HOTEL_PROFILE") {
    body = await HotelProfileStep({ slug, tenantId, progress, locale });
  } else if (step === "ROOM_TYPES") {
    body = await RoomTypesStepLoader({ slug, tenantId, progress, locale });
  } else if (step === "ROOMS") {
    body = await RoomsStepLoader({ slug, tenantId, progress, locale });
  } else if (step === "BASE_RATE_PLAN") {
    body = await BaseRatePlanStepLoader({
      slug,
      tenantId,
      timezone,
      progress,
      locale,
    });
  } else {
    body = await StaffStepLoader({ slug, tenantId, progress, locale });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          Шаг {meta?.order}. {meta?.title}
          {meta?.optional ? (
            <span className="ml-2 text-sm font-normal text-muted-foreground">
              (необязательный)
            </span>
          ) : null}
        </CardTitle>
        <CardDescription>{meta?.description}</CardDescription>
      </CardHeader>
      <CardContent>{body}</CardContent>
    </Card>
  );
}
