import ExcelJS from 'exceljs';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

export interface ReportTableData {
  title: string;
  subtitle: string;
  headers: string[];
  rows: Array<Array<string | number>>;
  summaryLines?: Array<{ label: string; value: string }>;
}

export async function exportReportToExcel(
  filename: string,
  sheets: ReportTableData[]
): Promise<void> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Comercia Offline';
  workbook.created = new Date();

  for (const sheetData of sheets) {
    const sheet = workbook.addWorksheet(sheetData.title.slice(0, 31));
    sheet.addRow([sheetData.title]);
    sheet.addRow([sheetData.subtitle]);
    sheet.addRow([]);

    const headerRow = sheet.addRow(sheetData.headers);
    headerRow.font = { bold: true };

    for (const row of sheetData.rows) {
      sheet.addRow(row);
    }

    if (sheetData.summaryLines?.length) {
      sheet.addRow([]);
      for (const s of sheetData.summaryLines) {
        const r = sheet.addRow([s.label, s.value]);
        r.font = { bold: true };
      }
    }

    sheet.columns.forEach((col) => {
      col.width = 22;
    });
  }

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerDownload(blob, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

export function exportReportToPdf(filename: string, report: ReportTableData): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  doc.setFontSize(16);
  doc.text(report.title, 40, 42);
  doc.setFontSize(10);
  doc.setTextColor(100);
  doc.text(report.subtitle, 40, 60);

  autoTable(doc, {
    startY: 78,
    head: [report.headers],
    body: report.rows.map((r) => r.map(String)),
    styles: { fontSize: 9, cellPadding: 5 },
    headStyles: { fillColor: [15, 76, 92] },
  });

  if (report.summaryLines?.length) {
    const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 120;
    let y = finalY + 24;
    doc.setFontSize(10);
    doc.setTextColor(20);
    for (const line of report.summaryLines) {
      doc.text(`${line.label}: ${line.value}`, 40, y);
      y += 16;
    }
  }

  doc.save(filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
}

export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
