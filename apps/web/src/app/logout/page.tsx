import { logoutAction } from "../login/actions";

/**
 * Hotel PMS — `/logout` (task 2.3).
 *
 * GET-форма с одной кнопкой «Выйти» — minimal viable. После
 * shadcn/ui (фаза 12) будет полировка. Сама очистка сессии и
 * редирект на `/login` — в Server Action `logoutAction`.
 *
 * Acceptance task 2.3 (вторая половина): выход удаляет сессию.
 * `signOut(...)` (см. `apps/web/src/auth.ts` → `apps/web/src/app/login/actions.ts`)
 * чистит JWT-cookie и редиректит на `/login`.
 */
export default function LogoutPage(): JSX.Element {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-6 px-6 py-16">
      <h1 className="text-2xl font-semibold tracking-tight">
        Выход из Hotel PMS
      </h1>
      <p className="text-sm text-neutral-600 dark:text-neutral-400">
        Нажмите кнопку, чтобы завершить сессию.
      </p>
      <form action={logoutAction}>
        <button
          type="submit"
          className="rounded bg-neutral-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-neutral-800 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-200"
        >
          Выйти
        </button>
      </form>
    </main>
  );
}
