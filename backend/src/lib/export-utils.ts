import ExcelJS from "exceljs";
import { NextResponse } from "next/server";

export interface ExcelColumn {
  header: string;
  key: string;
  width?: number;
}

export interface ExcelSheetSpec {
  name: string;
  columns: ExcelColumn[];
  rows: Array<Record<string, unknown>>;
}

export async function buildExcelResponse(
  sheets: ExcelSheetSpec[],
  filename: string,
): Promise<NextResponse> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "OfficeSync";
  workbook.created = new Date();

  for (const spec of sheets) {
    const safeName = spec.name.slice(0, 31);
    const worksheet = workbook.addWorksheet(safeName, {
      views: [{ state: "frozen", ySplit: 1 }],
    });

    worksheet.columns = spec.columns.map((col) => {
      const maxLen = Math.max(
        col.header.length,
        ...spec.rows.map((r) => String(r[col.key] ?? "").length),
      );
      return {
        header: col.header,
        key: col.key,
        width: col.width ?? Math.min(48, Math.max(12, maxLen + 4)),
      };
    });

    for (const row of spec.rows) {
      worksheet.addRow(row);
    }

    const headerRow = worksheet.getRow(1);
    headerRow.height = 24;
    headerRow.eachCell((cell) => {
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF1D4ED8" },
      };
      cell.font = {
        bold: true,
        color: { argb: "FFFFFFFF" },
        size: 11,
      };
      cell.alignment = { vertical: "middle", horizontal: "left" };
    });

    worksheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return;
      row.eachCell((cell) => {
        cell.alignment = { vertical: "middle", wrapText: true };
      });
    });
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return new NextResponse(Buffer.from(buffer), {
    status: 200,
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}

function csvCell(val: unknown): string {
  const s = String(val ?? "");
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildCsvResponse(
  headers: string[],
  rows: unknown[][],
  filename: string,
): NextResponse {
  const lines = [headers.map(csvCell).join(","), ...rows.map((r) => r.map(csvCell).join(","))];
  return new NextResponse(lines.join("\n"), {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
