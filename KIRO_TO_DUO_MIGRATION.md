# Что было в Kiro и чего НЕ будет в GitLab Duo

> Ты переходишь на GitLab Duo Chat (Claude Opus 4.7 + Sonnet) внутри VS Code.
> Этот файл — честная сравнительная справка: что переехало, что нет, и что делать с потерями.

---

## Краткое сравнение

| Возможность                                           | Kiro                 | GitLab Duo Chat                               |
| ----------------------------------------------------- | -------------------- | --------------------------------------------- |
| Чат с Claude Opus / Sonnet                            | ✅                   | ✅                                            |
| Чтение файлов в проекте                               | ✅ агент             | ✅ контекст репо                              |
| Создание/редактирование файлов                        | ✅ автономно         | 🟡 предлагает diff, ты применяешь             |
| Запуск команд в терминале                             | ✅ автономно         | ❌                                            |
| Workflow по `tasks.md`                                | ✅ через `AGENTS.md` | ✅ через `AGENTS.md` (но галочки ставишь сам) |
| Свои MCP-серверы (playwright, context7, github и др.) | ✅                   | ❌ в Duo Chat                                 |
| Hooks (триггеры на события IDE)                       | ✅                   | ❌                                            |
| Spec-сессии с этапами requirements → design → tasks   | ✅                   | ❌ (но markdown-файлы остаются)               |

---

## Что НЕ переезжает (и чем заменить)

### 1. Свои MCP-серверы

В Kiro у тебя были подключены:

- **playwright** — браузерная автоматизация
- **context7** — актуальные docs библиотек
- **filesystem** — доступ к файлам вне workspace
- **fetch** — скачивание URL
- **github** — операции с репозиториями GitHub

**В Duo Chat этого нет.** Duo подключается к экосистеме GitLab (issues, MR, pipelines, security findings) и к контексту твоего репо. Внешние MCP не подключаются.

**Чем заменить:**

- **playwright** → запускай Playwright локально через `npm run test:e2e` и обсуждай результаты в чате
- **context7** → встроенный поиск Duo + просто вставляй ссылки на docs в чат, Duo их прочитает через web context (если включён)
- **filesystem** → открывай нужные папки как multi-root workspace в VS Code (`File → Add Folder to Workspace`)
- **fetch** → используй curl/браузер вручную, давай результат Duo
- **github** → у Duo есть встроенная интеграция с GitLab. Для GitHub-операций — GitHub CLI (`gh`) в терминале

### 2. Hooks (автотриггеры)

В Kiro срабатывали хуки на события (fileEdited, postTaskExecution и т.д.). В Duo этого нет.

**Чем заменить:** обычные инструменты из стека:

- `Husky` + `lint-staged` для pre-commit (у тебя уже настроено в Hotel_PMS)
- VS Code Tasks (`.vscode/tasks.json`) для ручных триггеров
- GitLab CI для автоматизации в pipeline

### 3. Spec-режим (requirements → design → tasks)

Это была формальная фаза в Kiro. В Duo нет таких фаз, но **сами `.md` файлы спека остаются и работают** — Duo их читает как контекст.

**Чем заменить:** workflow в `AGENTS.md` уже настроен. Duo по нему работает: «прочитай AGENTS.md → продолжай с следующей задачи в tasks.md».

---

## Что важно сделать

### 🔴 Отозвать GitHub токен

В старом `~/.kiro/settings/mcp.json` лежал GitHub Personal Access Token открытым текстом. Раз ты больше не используешь GitHub MCP, токен просто не нужен.

1. Открой https://github.com/settings/tokens
2. Найди токен, начинающийся с `github_pat_11BEUMINI...`
3. **Revoke**

### Если захочешь Duo Agent Platform позже

GitLab развивает агентные возможности (Duo Workflow / Duo Agent Platform), которые ближе к Kiro по поведению. Они доступны на платных тарифах (Premium / Ultimate с Duo Enterprise). Если когда-нибудь решишь — там MCP частично поддерживается. Сейчас, в обычном Duo Chat, ограничения как описаны выше.

---

## Workflow на каждый день

1. Открыл проект в VS Code.
2. `Ctrl+Shift+P` → `GitLab Duo Chat: Open` (или иконка GitLab в sidebar).
3. Первое сообщение в чате:
   ```
   Read AGENTS.md, then continue with the next unchecked task in tasks.md.
   ```
4. Duo предлагает изменения как diff. Ты их применяешь кнопкой Apply.
5. После имплементации просишь Duo:
   ```
   Mark task X.Y as [x] in docs/specs/.../tasks.md
   ```
6. Запускаешь `pnpm lint && pnpm typecheck` в терминале сам, результат обсуждаешь в чате.

Главное отличие от Kiro: **ты ведёшь руль**, Duo помогает. В Kiro я всё делал сам и показывал результат.
