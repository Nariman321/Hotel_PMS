import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";

import { prisma } from "@hotel-pms/db";
import { type Locale } from "@hotel-pms/shared";

import { LOCALE_COOKIE_NAME, parseLocaleCookie } from "@/lib/preferences";

import { BookingClient } from "./booking-client";

/**
 * Hotel PMS — публичная hosted-страница Booking_Engine
 * `/(public)/book/[hotelSlug]` (tasks 8.1, 8.2, 8.4; Req 17.5).
 *
 * Без NextAuth-сессии. Тенант резолвится по slug из параметров (не из
 * tenant-header). Если тенант не найден или Booking_Engine выключен
 * (Req 17.26–17.28) — 404 (не раскрываем существование тенанта, Req 1.2).
 */
export const metadata: Metadata = {
  title: "Бронирование",
};

export const dynamic = "force-dynamic";

export default async function BookingPage({
  params,
}: {
  readonly params: { readonly hotelSlug: string };
}): Promise<JSX.Element> {
  const locale: Locale = parseLocaleCookie(
    cookies().get(LOCALE_COOKIE_NAME)?.value,
  );

  const tenant = await prisma.tenant.findUnique({
    where: { slug: params.hotelSlug },
    select: {
      slug: true,
      name: true,
      contactEmail: true,
      bookingEngineEnabled: true,
    },
  });
  // Req 17.26–17.28: выключенный движок недоступен публично.
  if (!tenant || !tenant.bookingEngineEnabled) {
    notFound();
  }

  return (
    <BookingClient
      hotelSlug={tenant.slug}
      hotelName={tenant.name}
      locale={locale}
      contactEmail={tenant.contactEmail}
    />
  );
}
