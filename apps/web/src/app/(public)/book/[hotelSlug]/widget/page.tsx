import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";

import { prisma } from "@hotel-pms/db";
import { type Locale } from "@hotel-pms/shared";

import { LOCALE_COOKIE_NAME, parseLocaleCookie } from "@/lib/preferences";

import { BookingClient } from "../booking-client";
import { IframeHeightReporter } from "./iframe-height-reporter";

/**
 * Hotel PMS — hosted-страница виджета для встраивания в iframe
 * `/(public)/book/[hotelSlug]/widget` (task 8.14, Req 17.5).
 *
 * Та же логика бронирования, что и основная публичная страница, но без
 * внешней «обвязки» — предназначена для показа внутри iframe на сайте
 * отеля (embed-loader из `packages/embed`). `IframeHeightReporter`
 * сообщает высоту родителю для авто-подгонки. Тенант резолвится по slug;
 * выключенный Booking_Engine → 404 (Req 17.26–17.28, 1.2).
 *
 * `?locale=` из embed-конфига имеет приоритет над cookie (гость отеля на
 * чужом сайте может не иметь нашей cookie локали).
 */
export const metadata: Metadata = {
  title: "Бронирование",
  // Виджет встраивается в iframe — не индексируем отдельно.
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

function pickLocale(search: string | undefined, cookieLocale: Locale): Locale {
  if (search === "ru" || search === "kk" || search === "en") {
    return search;
  }
  return cookieLocale;
}

export default async function WidgetPage({
  params,
  searchParams,
}: {
  readonly params: { readonly hotelSlug: string };
  readonly searchParams?: { readonly locale?: string };
}): Promise<JSX.Element> {
  const cookieLocale: Locale = parseLocaleCookie(
    cookies().get(LOCALE_COOKIE_NAME)?.value,
  );
  const locale = pickLocale(searchParams?.locale, cookieLocale);

  const tenant = await prisma.tenant.findUnique({
    where: { slug: params.hotelSlug },
    select: {
      slug: true,
      name: true,
      contactEmail: true,
      bookingEngineEnabled: true,
    },
  });
  if (!tenant || !tenant.bookingEngineEnabled) {
    notFound();
  }

  return (
    <div className="p-4">
      <IframeHeightReporter />
      <BookingClient
        hotelSlug={tenant.slug}
        hotelName={tenant.name}
        locale={locale}
        contactEmail={tenant.contactEmail}
      />
    </div>
  );
}
