import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { SessionSummary } from '../types/evaluation';
import {
  FAC_DIM_LABELS,
  LEAD_DIM_LABELS,
  getSessionDimAvg,
  getSessionFacAvg,
  getSessionLeadAvg,
  getSessionRecRate,
  type BenchmarkStats,
} from './analyticsEngine';

export interface PdfReportOptions {
  session: SessionSummary;
  courseBenchmark: BenchmarkStats;
  lecturerHistoricalAvg: number | null;
  orgName?: string;
  includeFacilities?: boolean;
  includeOtherComments?: boolean;
}

export interface GeneratedPdfResult {
  doc: jsPDF;
  filename: string;
  base64: string;
  blobUrl: string;
  sizeKb: number;
}

function safeFileSegment(s: string): string {
  return s
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40) || 'Report';
}

export function generateEvaluationPdf(opts: PdfReportOptions): GeneratedPdfResult {
  const { session, courseBenchmark, lecturerHistoricalAvg } = opts;
  const orgName = opts.orgName || 'Noesis Academy';
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 15;
  const contentW = pageW - margin * 2;

  const NAVY: [number, number, number] = [20, 38, 61];
  const GOLD: [number, number, number] = [196, 139, 40];
  const SLATE: [number, number, number] = [71, 85, 105];
  const LIGHT_BG: [number, number, number] = [247, 246, 242];
  const BORDER: [number, number, number] = [226, 224, 217];
  const GREEN: [number, number, number] = [22, 128, 72];
  const AMBER: [number, number, number] = [180, 106, 18];

  const leadAvg = getSessionLeadAvg(session);
  const leadPct = (leadAvg / 5) * 100;
  const facAvg = getSessionFacAvg(session);
  const facPct = facAvg !== null ? (facAvg / 5) * 100 : null;
  const recRate = getSessionRecRate(session);
  const deltaCourse = courseBenchmark.leadAvg > 0 ? leadAvg - courseBenchmark.leadAvg : 0;

  // Top Header Banner
  doc.setFillColor(...NAVY);
  doc.rect(0, 0, pageW, 38, 'F');
  doc.setFillColor(...GOLD);
  doc.rect(0, 38, pageW, 1.5, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(orgName.toUpperCase(), margin, 12);

  doc.setFontSize(18);
  doc.text('Lecturer Evaluation Summary Report', margin, 22);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(210, 220, 232);
  const generatedStr = new Date().toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  doc.text(
    `${session.course}  |  ${session.subject}  |  Intake: ${session.intakeLabel}  |  Generated: ${generatedStr}`,
    margin,
    31
  );

  // Lecturer identity strip
  let y = 46;
  doc.setFillColor(...LIGHT_BG);
  doc.setDrawColor(...BORDER);
  doc.roundedRect(margin, y, contentW, 16, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...SLATE);
  doc.text('LECTURER', margin + 5, y + 6);
  doc.text('COURSE / SUBJECT', margin + 62, y + 6);
  doc.text('INTAKE', margin + 126, y + 6);
  doc.text('RESPONSES', margin + 158, y + 6);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...NAVY);
  doc.text(session.lecturer.slice(0, 26), margin + 5, y + 12.5);
  doc.setFontSize(9.5);
  doc.text(`${session.course} — ${session.subject}`.slice(0, 34), margin + 62, y + 12.5);
  doc.text(session.intakeLabel.slice(0, 18), margin + 126, y + 12.5);
  doc.text(String(session.count), margin + 158, y + 12.5);

  // 4 KPI Cards
  y += 22;
  const gap = 4;
  const cardW = (contentW - gap * 3) / 4;
  const kpis = [
    {
      label: 'OVERALL RATING',
      value: `${leadAvg.toFixed(2)} / 5.00`,
      sub: `${leadPct.toFixed(1)}% score`,
      accent: NAVY,
    },
    {
      label: 'VS. BENCHMARK',
      value: `${deltaCourse >= 0 ? '+' : ''}${deltaCourse.toFixed(2)}`,
      sub: `Course avg ${courseBenchmark.leadAvg.toFixed(2)}`,
      accent: deltaCourse >= 0 ? GREEN : AMBER,
    },
    {
      label: 'LECTURER CAREER AVG',
      value: lecturerHistoricalAvg !== null ? `${lecturerHistoricalAvg.toFixed(2)} / 5.00` : 'First Session',
      sub:
        lecturerHistoricalAvg !== null
          ? `${leadAvg - lecturerHistoricalAvg >= 0 ? '+' : ''}${(leadAvg - lecturerHistoricalAvg).toFixed(2)} vs career`
          : 'Baseline established',
      accent: NAVY,
    },
    {
      label: 'RECOMMEND RATE',
      value: recRate !== null ? `${recRate.toFixed(0)}%` : 'N/A',
      sub:
        session.recYes + session.recNo > 0
          ? `${session.recYes} Yes / ${session.recNo} No`
          : 'No responses recorded',
      accent: recRate !== null && recRate >= 85 ? GREEN : NAVY,
    },
  ];

  kpis.forEach((k, idx) => {
    const cx = margin + idx * (cardW + gap);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...BORDER);
    doc.roundedRect(cx, y, cardW, 21, 2, 2, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(...SLATE);
    doc.text(k.label, cx + 3.5, y + 5.8);

    doc.setFontSize(12);
    doc.setTextColor(...k.accent);
    doc.text(k.value, cx + 3.5, y + 13);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...SLATE);
    doc.text(k.sub, cx + 3.5, y + 18.2);
  });

  // Automated Executive Insights Box
  y += 27;
  const dimEntries = LEAD_DIM_LABELS.map((label, i) => ({
    label,
    avg: getSessionDimAvg(session, i),
    bench: courseBenchmark.dimAvgs[i] || 0,
  })).filter((d) => d.avg !== null) as Array<{ label: string; avg: number; bench: number }>;

  const sortedDims = dimEntries.slice().sort((a, b) => b.avg - a.avg);
  const strongest = sortedDims[0];
  const opportunity = sortedDims[sortedDims.length - 1];

  doc.setFillColor(...LIGHT_BG);
  doc.setDrawColor(...GOLD);
  doc.setLineWidth(0.5);
  doc.roundedRect(margin, y, contentW, 18, 2, 2, 'FD');
  doc.setLineWidth(0.2);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...NAVY);
  doc.text('KEY PERFORMANCE HIGHLIGHTS', margin + 4, y + 5.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(45, 55, 72);
  const line1 = strongest
    ? `Strongest dimension: ${strongest.label} (${strongest.avg.toFixed(2)} / 5.00, ${((strongest.avg / 5) * 100).toFixed(1)}%).`
    : 'Dimension ratings recorded across student responses.';
  const line2 =
    opportunity && sortedDims.length > 1
      ? `Primary growth focus: ${opportunity.label} (${opportunity.avg.toFixed(2)} / 5.00, ${opportunity.avg - opportunity.bench >= 0 ? '+' : ''}${(opportunity.avg - opportunity.bench).toFixed(2)} vs benchmark).`
      : '';
  doc.text(line1, margin + 4, y + 10.8);
  if (line2) doc.text(line2, margin + 4, y + 15.3);

  // Dimension Breakdown Table with visual score bar
  y += 24;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...NAVY);
  doc.text('1. Lecturer Evaluation Criteria Breakdown', margin, y);

  const dimTableRows = LEAD_DIM_LABELS.map((label, i) => {
    const avg = getSessionDimAvg(session, i);
    const bench = courseBenchmark.dimAvgs[i] || 0;
    const dist = session.leadDistFlat.slice(i * 5, i * 5 + 5);
    const distTotal = dist.reduce((a, b) => a + b, 0);
    const pct5 = distTotal > 0 ? Math.round((dist[4] / distTotal) * 100) : 0;
    const pct4Plus = distTotal > 0 ? Math.round(((dist[4] + dist[3]) / distTotal) * 100) : 0;
    return [
      label,
      avg !== null ? avg.toFixed(2) : 'N/A',
      avg !== null ? `${((avg / 5) * 100).toFixed(1)}%` : '-',
      '', // visual bar drawn in didDrawCell
      avg !== null && bench > 0 ? `${avg - bench >= 0 ? '+' : ''}${(avg - bench).toFixed(2)}` : '-',
      distTotal > 0 ? `${pct4Plus}% (${pct5}% 5★)` : '-',
    ];
  });

  autoTable(doc, {
    startY: y + 3,
    margin: { left: margin, right: margin },
    head: [['Evaluation Criterion', 'Mean', 'Score %', 'Visual Score', 'vs Avg', '4–5★ Share']],
    body: dimTableRows,
    theme: 'grid',
    headStyles: { fillColor: NAVY, textColor: 255, fontSize: 8.5, fontStyle: 'bold' },
    bodyStyles: { fontSize: 8.5, textColor: [30, 41, 59], cellPadding: 2.6 },
    columnStyles: {
      0: { cellWidth: 50, fontStyle: 'bold' },
      1: { cellWidth: 16, halign: 'center' },
      2: { cellWidth: 18, halign: 'center' },
      3: { cellWidth: 42 },
      4: { cellWidth: 18, halign: 'center' },
      5: { cellWidth: 36, halign: 'center' },
    },
    didDrawCell: (data) => {
      if (data.section === 'body' && data.column.index === 3) {
        const avg = getSessionDimAvg(session, data.row.index);
        if (avg !== null) {
          const barX = data.cell.x + 2.5;
          const barY = data.cell.y + data.cell.height / 2 - 1.8;
          const barW = data.cell.width - 5;
          const fillW = Math.max(0, Math.min(barW, (avg / 5) * barW));
          doc.setFillColor(232, 234, 239);
          doc.roundedRect(barX, barY, barW, 3.6, 1, 1, 'F');
          if (avg >= 4.3) doc.setFillColor(...GREEN);
          else if (avg >= 3.8) doc.setFillColor(...NAVY);
          else doc.setFillColor(...GOLD);
          doc.roundedRect(barX, barY, fillW, 3.6, 1, 1, 'F');
        }
      }
    },
  });

  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;

  // Facilities section (optional if data exists)
  const hasFacData = session.facCnts.some((c) => c > 0);
  if (opts.includeFacilities !== false && hasFacData) {
    if (y > pageH - 55) {
      doc.addPage();
      y = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(...NAVY);
    doc.text(
      `2. Learning Environment & Support Facilities${facPct !== null ? ` (Overall ${facPct.toFixed(1)}%)` : ''}`,
      margin,
      y
    );

    const facRows = FAC_DIM_LABELS.map((label, i) => {
      const cnt = session.facCnts[i] || 0;
      const avg = cnt > 0 ? session.facSums[i] / cnt : null;
      return [
        label,
        avg !== null ? `${avg.toFixed(2)} / 5.00` : 'N/A',
        avg !== null ? `${((avg / 5) * 100).toFixed(1)}%` : '-',
        String(cnt),
      ];
    });

    autoTable(doc, {
      startY: y + 3,
      margin: { left: margin, right: margin },
      head: [['Facility / Platform', 'Mean Score', 'Score %', 'Responses']],
      body: facRows,
      theme: 'striped',
      headStyles: { fillColor: [51, 65, 85], textColor: 255, fontSize: 8.5 },
      bodyStyles: { fontSize: 8.5, textColor: [30, 41, 59], cellPadding: 2.3 },
      columnStyles: {
        0: { cellWidth: 74, fontStyle: 'bold' },
        1: { cellWidth: 36, halign: 'center' },
        2: { cellWidth: 35, halign: 'center' },
        3: { cellWidth: 35, halign: 'center' },
      },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;
  }

  // Student Comments for Lecturer
  const secNumComments = opts.includeFacilities !== false && hasFacData ? 3 : 2;
  if (y > pageH - 45) {
    doc.addPage();
    y = 20;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...NAVY);
  doc.text(`${secNumComments}. Student Comments for the Lecturer (${session.comments.length})`, margin, y);

  if (session.comments.length > 0) {
    autoTable(doc, {
      startY: y + 3,
      margin: { left: margin, right: margin },
      head: [['#', 'Student Feedback']],
      body: session.comments.map((c, idx) => [String(idx + 1), c]),
      theme: 'grid',
      headStyles: { fillColor: NAVY, textColor: 255, fontSize: 8.5 },
      bodyStyles: { fontSize: 8.5, textColor: [30, 41, 59], cellPadding: 2.6 },
      columnStyles: { 0: { cellWidth: 12, halign: 'center' }, 1: { cellWidth: contentW - 12 } },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;
  } else {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9);
    doc.setTextColor(...SLATE);
    doc.text('No written comments submitted for this evaluation.', margin, y + 6);
    y += 14;
  }

  // Suggestions for Improvement
  if (y > pageH - 45) {
    doc.addPage();
    y = 20;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...NAVY);
  doc.text(`${secNumComments + 1}. Suggestions for Improvement (${session.suggestions.length})`, margin, y);

  if (session.suggestions.length > 0) {
    autoTable(doc, {
      startY: y + 3,
      margin: { left: margin, right: margin },
      head: [['#', 'Student Suggestion']],
      body: session.suggestions.map((c, idx) => [String(idx + 1), c]),
      theme: 'grid',
      headStyles: { fillColor: [146, 98, 22], textColor: 255, fontSize: 8.5 },
      bodyStyles: { fontSize: 8.5, textColor: [30, 41, 59], cellPadding: 2.6 },
      columnStyles: { 0: { cellWidth: 12, halign: 'center' }, 1: { cellWidth: contentW - 12 } },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;
  } else {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9);
    doc.setTextColor(...SLATE);
    doc.text('No improvement suggestions submitted for this evaluation.', margin, y + 6);
    y += 12;
  }

  // Optional Other Comments
  if (opts.includeOtherComments && session.otherComments.length > 0) {
    if (y > pageH - 45) {
      doc.addPage();
      y = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(...NAVY);
    doc.text(`${secNumComments + 2}. Additional Programme Comments (${session.otherComments.length})`, margin, y);
    autoTable(doc, {
      startY: y + 3,
      margin: { left: margin, right: margin },
      head: [['#', 'Comment']],
      body: session.otherComments.map((c, idx) => [String(idx + 1), c]),
      theme: 'striped',
      headStyles: { fillColor: [71, 85, 105], textColor: 255, fontSize: 8.5 },
      bodyStyles: { fontSize: 8.5, textColor: [30, 41, 59], cellPadding: 2.4 },
      columnStyles: { 0: { cellWidth: 12, halign: 'center' }, 1: { cellWidth: contentW - 12 } },
    });
  }

  // Footer with page numbers
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...BORDER);
    doc.line(margin, pageH - 12, pageW - margin, pageH - 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...SLATE);
    doc.text(`${orgName} — Confidential Lecturer Evaluation Summary`, margin, pageH - 7.5);
    doc.text(`Page ${p} of ${totalPages}`, pageW - margin, pageH - 7.5, { align: 'right' });
  }

  const filename = `Evaluation_${safeFileSegment(session.lecturer)}_${safeFileSegment(session.subject)}_${safeFileSegment(session.intakeLabel)}.pdf`;
  const dataUri = doc.output('datauristring');
  const base64 = dataUri.split(',')[1] || '';
  const blob = doc.output('blob');
  const blobUrl = URL.createObjectURL(blob);

  return {
    doc,
    filename,
    base64,
    blobUrl,
    sizeKb: Math.max(1, Math.round(blob.size / 1024)),
  };
}
