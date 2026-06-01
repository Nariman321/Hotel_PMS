import { formatKzt } from "@hotel-pms/shared";

/**
 * На фазе 0.5 добиваемся, чтобы `@hotel-pms/shared` действительно
 * подключался из `apps/web`: импортируем `formatKzt` и используем
 * placeholder-сумму. Это соответствует acceptance задачи 0.5
 * ("пакет подключается из `apps/web` и `apps/workers`") и одновременно
 * демонстрирует требуемый Req 8.9 формат `{сумма} ₸` с неразрывным
 * пробелом-разделителем тысяч.
 */
const PLACEHOLDER_PRICE = formatKzt("12500");

export default function HomePage(): JSX.Element {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col items-start justify-center gap-6 px-6 py-16">
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
        Hotel PMS — multi-tenant SaaS
      </h1>
      <p className="text-base leading-relaxed text-neutral-700 dark:text-neutral-300">
        Это временная заглушка. Приложение находится в разработке: каркас
        Next.js 14 (App Router) поднят, домен и UI будут добавлены последующими
        задачами фазы 0–20.
      </p>
      <p className="text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
        Спецификация и план реализации находятся в каталоге{" "}
        <code className="rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-xs dark:bg-neutral-800">
          .kiro/specs/hotel-pms/
        </code>
        : см. <code className="font-mono">requirements.md</code>,{" "}
        <code className="font-mono">design.md</code> и{" "}
        <code className="font-mono">tasks.md</code>.
      </p>
      <p
        className="text-xs leading-relaxed text-neutral-500 dark:text-neutral-500"
        aria-label="placeholder"
      >
        Ping-import из <code className="font-mono">@hotel-pms/shared</code>:
        пример формата стоимости —{" "}
        <span className="font-mono">{PLACEHOLDER_PRICE}</span>.
      </p>
    </main>
  );
}
