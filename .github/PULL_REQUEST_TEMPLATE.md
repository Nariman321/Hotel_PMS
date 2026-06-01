<!--
  Hotel PMS — шаблон Pull Request.
  Заполните все секции. PR без описания возвращается на доработку.
-->

## Что

<!--
  Кратко опишите изменения: что и зачем сделано.
  Связанные задачи / requirements (например: tasks.md §0.6, requirements.md §1.5).
-->

## Как протестировано

<!--
  Конкретные команды и сценарии, которыми вы убедились, что изменения работают.
  Для backend-изменений — какие миграции/RLS/EXCLUDE проверили; для UI — на каких раскладках.

  Пример:
  - `pnpm format:check`
  - `pnpm --filter @hotel-pms/db validate`
  - `pnpm typecheck`
  - `pnpm lint`
  - `pnpm build`
  - Ручной прогон сценария X в браузере на DESKTOP / MOBILE.
-->

## Чек-лист

- [ ] Изменения соответствуют задаче из `.kiro/specs/hotel-pms/tasks.md`.
- [ ] Локально пройдены `pnpm format:check`, `pnpm typecheck`, `pnpm lint`, `pnpm build`.
- [ ] Если затронут Prisma schema — выполнено `pnpm --filter @hotel-pms/db validate`.
- [ ] Документация / комментарии обновлены при необходимости.
- [ ] Нет случайных коммитов секретов / `.env` файлов.
