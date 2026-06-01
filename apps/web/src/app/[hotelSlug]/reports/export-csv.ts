/**
 * Hotel PMS — сериализация отчётов в CSV (task 11.10, Req 15.15).
 *
 * Чистый модуль без зависимостей: формирует CSV с разделителем `,`,
 * кодировкой UTF-8 + BOM (добавляется на уровне Response/Blob), числовыми
 * суммами с точкой как десятичным разделителем. Экранирование по RFC 4180
 * (поля с `,`, `"`, переводами строки берутся в кавычки, внутренние
 * кавычки удваиваются).
 */

/** BOM для UTF-8 (Req 15.15). Добавляется в начало файла. */
export const UTF8_BOM = "\uFEFF";

/** Экранирует одно CSV-поле по RFC 4180. */
export function csvField(value: string | number): string {
  const s = typeof value === "number" ? String(value) : value;
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * Собирает CSV из заголовка и строк. Каждая строка — массив значений.
 * Возвращает строку БЕЗ BOM (BOM добавляет вызывающий при формировании
 * файла/ответа), строки разделяются `\r\n` (RFC 4180).
 */
export function toCsv(
  header: readonly string[],
  rows: readonly (readonly (string | number)[])[],
): string {
  const lines: string[] = [];
  lines.push(header.map(csvField).join(","));
  for (const row of rows) {
    lines.push(row.map(csvField).join(","));
  }
  return lines.join("\r\n");
}

/** CSV с BOM — готовый контент файла (Req 15.15). */
export function toCsvWithBom(
  header: readonly string[],
  rows: readonly (readonly (string | number)[])[],
): string {
  return `${UTF8_BOM}${toCsv(header, rows)}`;
}
