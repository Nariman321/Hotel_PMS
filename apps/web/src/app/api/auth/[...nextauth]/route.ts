/**
 * Hotel PMS — NextAuth.js v5 catch-all route (task 2.3).
 *
 * Auth.js v5 экспортирует именованные `handlers` (`{ GET, POST }`)
 * вместо устаревшего default export. Reexport-им их под полным путём
 * `/api/auth/*`, чтобы Auth.js обрабатывал signIn / signOut / session /
 * callback маршруты автоматически.
 *
 * Сам конфиг живёт в `apps/web/src/auth.ts`.
 */

import { handlers } from "@/auth";

export const { GET, POST } = handlers;
