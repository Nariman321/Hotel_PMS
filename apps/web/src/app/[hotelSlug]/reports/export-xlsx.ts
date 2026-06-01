import "server-only";

import ExcelJS from "exceljs";

import type { ReportDataset } from "./export-dataset";

/**
 * Hotel PMS — сборка XLSX отчёта (task 11.10, Req 15.15).
 *
 * Числовые суммы записываются как числа (точка — десятичный разделитель),
 * чтобы Excel трактовал их как числа, а не текст (Req 15.15). Строки,
 * похожие на десятичные числа, конвертируются в number; остальные —
 * остаются текстом.
 */

function toCellValue(value: string | number): string | number {
  if (typeof value === "number") {
    return value;
  }
  // Десятичные суммы вида "12345.67" → number.
  if (/^-?\d+(?:\.\d+)?$/.test(value)) {
    return Number(value);
  }
  return value;
}

export async function datasetToXlsx(dataset: ReportDataset): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(dataset.title.slice(0, 31) || "report");

  sheet.addRow([...dataset.header]);
  for (const row of dataset.rows) {
    sheet.addRow(row.map(toCellValue));
  }

  // Жирный заголовок.
  sheet.getRow(1).font = { bold: true };

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
