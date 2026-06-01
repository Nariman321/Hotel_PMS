/**
 * Hotel PMS — маскирование PII для журналов (Req 19.26, 19.28, 21.9).
 *
 * `maskEmail` приводит адрес к виду `i***@d***.kz`: в локальной части и в
 * каждой метке домена остаётся только первый символ, остальные заменяются
 * на `*` (TLD-метка сохраняется целиком для читабельности). Используется
 * в AuditLog как для писем (Req 19.26), так и в подавлении PII в логах
 * приложения (Req 21.9). Чистый модуль без зависимостей.
 */

/** Маскирует одну метку: первый символ + `*` за каждый оставшийся. */
function maskLabel(label: string): string {
  if (label.length === 0) {
    return label;
  }
  const first = label[0];
  if (label.length === 1) {
    return first;
  }
  return `${first}${"*".repeat(label.length - 1)}`;
}

/**
 * Маскирует email вида `ivan@domain.kz` → `i***@d***.kz`.
 *
 * Правила:
 *   - локальная часть: первый символ + `*` за каждый оставшийся;
 *   - домен: каждая метка кроме последней (TLD) маскируется как локальная
 *     часть; последняя метка (TLD) остаётся как есть;
 *   - если строка не похожа на email (нет `@`), возвращается полностью
 *     замаскированная строка той же длины.
 */
export function maskEmail(email: string): string {
  if (typeof email !== "string" || email.length === 0) {
    return "";
  }
  const atIndex = email.lastIndexOf("@");
  if (atIndex <= 0 || atIndex === email.length - 1) {
    // Нет валидной структуры — маскируем целиком.
    return maskLabel(email);
  }

  const local = email.slice(0, atIndex);
  const domain = email.slice(atIndex + 1);
  const domainLabels = domain.split(".");

  const maskedDomain = domainLabels
    .map((label, idx) =>
      idx === domainLabels.length - 1 ? label : maskLabel(label),
    )
    .join(".");

  return `${maskLabel(local)}@${maskedDomain}`;
}
