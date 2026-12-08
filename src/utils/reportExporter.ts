import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import { AnalysisDataset, FileSummaryReport, SeccLogRow } from '../types/secc';
import { formatDuration } from './seccParser';

function getExportStamp(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(
    d.getHours(),
  )}${pad(d.getMinutes())}`;
}

function triggerDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const HEALTH_LABEL: Record<string, string> = {
  normal: '정상',
  warning: '주의',
  critical: '이상',
};

const SEV_LABEL: Record<string, string> = {
  critical: '심각 (Critical)',
  warning: '주의 (Warning)',
  info: '정보 (Info)',
};

const CAT_LABEL: Record<string, string> = {
  protocol: 'ISO 15118-2 통신',
  vas: 'VAS BatteryData',
  electrical: '전압/전류 계통',
  hardware: 'CP/하드웨어 보호',
  error_file: '.error / 시스템 로그',
};

// -----------------------------------------------------------------------------
// 1. Excel (.xlsx) Multi-Sheet Export
// -----------------------------------------------------------------------------
export function exportAnalysisToExcel(dataset: AnalysisDataset): void {
  const wb = XLSX.utils.book_new();

  // Sheet 1: 종합 요약 및 파일별 리포트
  const overviewHeader = [
    ['EVSIS SECC v0.0.12 (AC 완속 ISO 15118-2 + VAS BatteryData) 현장 로그 분석 보고서'],
    ['분석 대상 폴더', dataset.folderName, '분석 시각', dataset.analyzedAt],
    [
      '총 파일 수',
      `${dataset.totalFiles}개 (.log ${dataset.logFileCount} / .error ${dataset.errorFileCount})`,
      '총 로그 행 수',
      dataset.totalLines,
    ],
    [
      '누적 충전 시간',
      formatDuration(dataset.totalChargingDurationSec),
      '누적 공급 전력량(kWh)',
      dataset.totalEnergyKwh,
    ],
    [
      '평균 SOC 증가량(%)',
      dataset.avgSocDelta !== null ? `+${dataset.avgSocDelta}%` : '-',
      '감지된 이상 징후',
      `${dataset.anomalies.length}건`,
    ],
    [],
    [
      '파일명',
      '파일유형',
      '상태',
      '펌웨어',
      'EVCC ID',
      '총 라인',
      '로그 시작',
      '로그 종료',
      '실제 충전 시작',
      '실제 충전 종료',
      '충전 시간',
      '시작 SOC(%)',
      '종료 SOC(%)',
      'ΔSOC(%)',
      '평균 SOH(%)',
      '배터리 최대온도(°C)',
      '전압 최소(V)',
      '전압 평균(V)',
      '전압 최대(V)',
      '전류 평균(A)',
      '전류 최대(A)',
      '평균 전력(kW)',
      '최대 전력(kW)',
      '충전량(kWh)',
      'VAS 수신(건)',
      '이상 징후(건)',
    ],
  ];

  const fileRows = dataset.files.map((f) => [
    f.fileName,
    f.fileKind === 'error' ? '.error' : '.log',
    HEALTH_LABEL[f.healthStatus],
    f.firmwareVersion,
    f.evccId ?? '-',
    f.totalLines,
    f.logStartStr,
    f.logEndStr,
    f.chargeStartStr,
    f.chargeEndStr,
    formatDuration(f.chargeDurationSec),
    f.socStart ?? '-',
    f.socEnd ?? '-',
    f.socDelta ?? '-',
    f.sohAvg ?? '-',
    f.battTempMax ?? '-',
    f.voltageMin ?? '-',
    f.voltageAvg ?? '-',
    f.voltageMax ?? '-',
    f.currentAvg ?? '-',
    f.currentMax ?? '-',
    f.powerAvgKw ?? '-',
    f.powerPeakKw ?? '-',
    f.energyKwh ?? '-',
    f.vasPacketCount,
    f.anomalyCount,
  ]);

  const ws1 = XLSX.utils.aoa_to_sheet([...overviewHeader, ...fileRows]);
  ws1['!cols'] = [
    { wch: 32 },
    { wch: 9 },
    { wch: 8 },
    { wch: 10 },
    { wch: 19 },
    { wch: 10 },
    { wch: 23 },
    { wch: 23 },
    { wch: 23 },
    { wch: 23 },
    { wch: 15 },
    { wch: 12 },
    { wch: 12 },
    { wch: 10 },
    { wch: 12 },
    { wch: 16 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 13 },
    { wch: 13 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
  ];
  XLSX.utils.book_append_sheet(wb, ws1, '01_종합요약');

  // Sheet 2: 이상 징후 및 원인 분석
  const anomalyRows = dataset.anomalies.map((a, idx) => ({
    번호: idx + 1,
    심각도: SEV_LABEL[a.severity],
    분류: CAT_LABEL[a.category],
    파일명: a.fileName,
    파일유형: a.fileKind === 'error' ? '.error' : '.log',
    발생시각: a.timestampStr,
    라인번호: a.lineNumber,
    코드: a.code,
    이상징후: a.title,
    계측근거: a.metricEvidence,
    추정원인: a.rootCause,
    권장조치: a.recommendation,
    원본로그: a.rawSnippet,
  }));
  const ws2 = XLSX.utils.json_to_sheet(
    anomalyRows.length > 0
      ? anomalyRows
      : [{ 안내: '감지된 이상 징후가 없습니다.' }],
  );
  ws2['!cols'] = [
    { wch: 6 },
    { wch: 16 },
    { wch: 18 },
    { wch: 28 },
    { wch: 9 },
    { wch: 23 },
    { wch: 9 },
    { wch: 22 },
    { wch: 36 },
    { wch: 32 },
    { wch: 48 },
    { wch: 48 },
    { wch: 52 },
  ];
  XLSX.utils.book_append_sheet(wb, ws2, '02_이상징후_원인분석');

  // Sheet 3: 충전 프로필 시계열 데이터
  const profileRows: Record<string, string | number | null>[] = [];
  for (const f of dataset.files) {
    for (const pt of f.chartSeries) {
      profileRows.push({
        파일명: f.fileName,
        시각: pt.fullTimeStr,
        충전여부: pt.isCharging ? '충전중' : '대기/종료',
        CP상태: pt.cpState ?? '-',
        V2G단계: pt.v2gState ?? '-',
        'SOC(%)': pt.soc,
        'SOH(%)': pt.soh,
        '전압(V)': pt.voltage,
        '전류(A)': pt.current,
        '전력(kW)': pt.powerKw,
        '누적전력량(kWh)': pt.energyKwh,
        '배터리온도(°C)': pt.batteryTemp,
        이상감지: pt.hasAnomaly ? pt.anomalyLabel || '이상' : '',
      });
    }
  }
  const ws3 = XLSX.utils.json_to_sheet(
    profileRows.length > 0 ? profileRows : [{ 안내: '시계열 텔레메트리 데이터가 없습니다.' }],
  );
  XLSX.utils.book_append_sheet(wb, ws3, '03_충전프로필_시계열');

  // Sheet 4: 변환된 데이터프레임 (최대 50,000행)
  const MAX_XLSX_DF_ROWS = 50_000;
  const dfExport = dataset.rows.slice(0, MAX_XLSX_DF_ROWS).map((r) => ({
    RowID: r.id,
    파일명: r.fileName,
    유형: r.fileKind === 'error' ? '.error' : '.log',
    라인: r.lineNumber,
    타임스탬프: r.timestampStr,
    레벨: r.level,
    모듈: r.module,
    CP: r.cpState ?? '',
    V2G: r.v2gState ?? '',
    응답코드: r.responseCode ?? '',
    'SOC(%)': r.soc ?? '',
    'SOH(%)': r.soh ?? '',
    '전압(V)': r.voltage ?? '',
    '전류(A)': r.current ?? '',
    '전력(kW)': r.powerKw ?? '',
    '전력량(kWh)': r.energyKwh ?? '',
    '온도(°C)': r.batteryTemp ?? '',
    에러코드: r.errorCode ?? '',
    메시지: r.message,
  }));
  const ws4 = XLSX.utils.json_to_sheet(dfExport);
  XLSX.utils.book_append_sheet(wb, ws4, '04_데이터프레임');

  const outBuf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([outBuf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerDownload(blob, `EVSIS_SECC_Analysis_${getExportStamp()}.xlsx`);
}

// -----------------------------------------------------------------------------
// 2. Filtered DataFrame CSV Export (UTF-8 BOM for Excel Korean compatibility)
// -----------------------------------------------------------------------------
export function exportDataFrameToCsv(rows: SeccLogRow[], fileNamePrefix = 'EVSIS_SECC_DataFrame'): void {
  const headers = [
    'RowID',
    'FileName',
    'FileType',
    'Line',
    'Timestamp',
    'Level',
    'Module',
    'CP_State',
    'V2G_State',
    'ResponseCode',
    'SOC_Pct',
    'SOH_Pct',
    'Voltage_V',
    'Current_A',
    'Power_kW',
    'Energy_kWh',
    'BattTemp_C',
    'ErrorCode',
    'RawMessage',
  ];

  const escapeCsv = (val: unknown) => {
    const s = val === null || val === undefined ? '' : String(val);
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  const lines = [headers.join(',')];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    lines.push(
      [
        r.id,
        r.fileName,
        r.fileKind,
        r.lineNumber,
        r.timestampStr,
        r.level,
        r.module,
        r.cpState,
        r.v2gState,
        r.responseCode,
        r.soc,
        r.soh,
        r.voltage,
        r.current,
        r.powerKw,
        r.energyKwh,
        r.batteryTemp,
        r.errorCode,
        r.message,
      ]
        .map(escapeCsv)
        .join(','),
    );
  }

  const blob = new Blob(['\uFEFF' + lines.join('\n')], {
    type: 'text/csv;charset=utf-8;',
  });
  triggerDownload(blob, `${fileNamePrefix}_${getExportStamp()}.csv`);
}

// -----------------------------------------------------------------------------
// 3. Crisp High-DPI Korean PDF Export (Canvas-backed jsPDF for flawless Hangul)
// -----------------------------------------------------------------------------
const PAGE_W = 1240; // A4 @ 150 DPI
const PAGE_H = 1754;
const MARGIN = 64;
const FONT_SANS = '"Plus Jakarta Sans", "Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
const FONT_MONO = '"JetBrains Mono", ui-monospace, monospace';

function createReportCanvas(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = PAGE_W;
  canvas.height = PAGE_H;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, PAGE_W, PAGE_H);
  return { canvas, ctx };
}

function drawPageHeader(
  ctx: CanvasRenderingContext2D,
  subtitle: string,
  pageNum: number,
  folderName: string,
) {
  // Subtle top bar line
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(MARGIN, 44, PAGE_W - MARGIN * 2, 3);

  ctx.fillStyle = '#0F172A';
  ctx.font = `700 22px ${FONT_SANS}`;
  ctx.fillText('EVSIS SECC v0.0.12 현장 로그 진단 보고서', MARGIN, 84);

  ctx.fillStyle = '#64748B';
  ctx.font = `500 14px ${FONT_SANS}`;
  ctx.fillText(`ISO 15118-2 AC 완속 + VAS BatteryData  ·  ${subtitle}`, MARGIN, 108);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#475569';
  ctx.font = `500 13px ${FONT_MONO}`;
  ctx.fillText(`${folderName}  |  Page ${pageNum}`, PAGE_W - MARGIN, 84);
  ctx.textAlign = 'left';

  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(MARGIN, 124);
  ctx.lineTo(PAGE_W - MARGIN, 124);
  ctx.stroke();
}

function drawWrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines = 3,
): number {
  const chars = Array.from(text);
  let line = '';
  let currY = y;
  let lineCount = 0;

  for (let i = 0; i < chars.length; i++) {
    const testLine = line + chars[i];
    if (ctx.measureText(testLine).width > maxWidth && line.length > 0) {
      lineCount++;
      if (lineCount >= maxLines) {
        ctx.fillText(line.slice(0, -1) + '…', x, currY);
        return currY + lineHeight;
      }
      ctx.fillText(line, x, currY);
      line = chars[i];
      currY += lineHeight;
    } else {
      line = testLine;
    }
  }
  if (line) {
    ctx.fillText(line, x, currY);
    currY += lineHeight;
  }
  return currY;
}

function drawChargingChartOnCanvas(
  ctx: CanvasRenderingContext2D,
  file: FileSummaryReport,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  // Border container
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1;
  ctx.strokeRect(x, y, w, h);

  ctx.fillStyle = '#0F172A';
  ctx.font = `700 16px ${FONT_SANS}`;
  ctx.fillText(`충전 프로필 그래프 — ${file.fileName}`, x + 20, y + 32);

  // Legend
  const legendItems = [
    { label: 'SOC (%)', color: '#0284C7' },
    { label: '전압 (V)', color: '#7C3AED' },
    { label: '전류 (A)', color: '#059669' },
    { label: '전력 (kW)', color: '#D97706' },
    { label: '이상 이벤트', color: '#DC2626' },
  ];
  let lx = x + w - 470;
  ctx.font = `500 12px ${FONT_SANS}`;
  for (const item of legendItems) {
    ctx.fillStyle = item.color;
    ctx.fillRect(lx, y + 20, 12, 4);
    ctx.fillStyle = '#334155';
    ctx.fillText(item.label, lx + 18, y + 27);
    lx += 92;
  }

  const plotX = x + 64;
  const plotY = y + 54;
  const plotW = w - 128;
  const plotH = h - 104;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(plotX, plotY, plotW, plotH);
  ctx.strokeStyle = '#E2E8F0';
  ctx.strokeRect(plotX, plotY, plotW, plotH);

  const pts = file.chartSeries;
  if (pts.length < 2) {
    ctx.fillStyle = '#64748B';
    ctx.font = `500 14px ${FONT_SANS}`;
    ctx.fillText('시각화할 시계열 데이터가 충분하지 않습니다.', plotX + 24, plotY + plotH / 2);
    return;
  }

  const minTs = pts[0].timestampMs;
  const maxTs = Math.max(minTs + 1, pts[pts.length - 1].timestampMs);
  const mapX = (ts: number) => plotX + ((ts - minTs) / (maxTs - minTs)) * plotW;

  // Horizontal grid lines
  ctx.strokeStyle = '#F1F5F9';
  ctx.lineWidth = 1;
  ctx.font = `500 11px ${FONT_MONO}`;
  for (let i = 0; i <= 4; i++) {
    const gy = plotY + (plotH * i) / 4;
    ctx.beginPath();
    ctx.moveTo(plotX, gy);
    ctx.lineTo(plotX + plotW, gy);
    ctx.stroke();

    // Left axis: SOC 0-100%
    ctx.fillStyle = '#0284C7';
    ctx.textAlign = 'right';
    ctx.fillText(`${100 - i * 25}%`, plotX - 8, gy + 4);

    // Right axis: Voltage 180-260V
    ctx.fillStyle = '#7C3AED';
    ctx.textAlign = 'left';
    ctx.fillText(`${260 - i * 20}V`, plotX + plotW + 8, gy + 4);
  }
  ctx.textAlign = 'left';

  // Shade active charging window
  if (file.chargeStartMs !== null && file.chargeEndMs !== null) {
    const cx1 = mapX(file.chargeStartMs);
    const cx2 = mapX(file.chargeEndMs);
    ctx.fillStyle = 'rgba(2, 132, 199, 0.06)';
    ctx.fillRect(cx1, plotY, Math.max(2, cx2 - cx1), plotH);
  }

  // Helper to draw series
  const drawSeries = (
    getter: (p: (typeof pts)[number]) => number | null,
    minVal: number,
    maxVal: number,
    color: string,
    lineWidth = 2.2,
  ) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    let started = false;
    for (let i = 0; i < pts.length; i++) {
      const val = getter(pts[i]);
      if (val === null) continue;
      const px = mapX(pts[i].timestampMs);
      const clamped = Math.max(minVal, Math.min(maxVal, val));
      const py = plotY + plotH - ((clamped - minVal) / (maxVal - minVal)) * plotH;
      if (!started) {
        ctx.moveTo(px, py);
        started = true;
      } else {
        ctx.lineTo(px, py);
      }
    }
    ctx.stroke();
  };

  drawSeries((p) => p.voltage, 180, 260, '#7C3AED', 1.8);
  drawSeries((p) => p.current, 0, 40, '#059669', 2.2);
  drawSeries((p) => p.powerKw, 0, 10, '#D97706', 1.8);
  drawSeries((p) => p.soc, 0, 100, '#0284C7', 2.8);

  // Draw anomaly vertical markers
  ctx.strokeStyle = 'rgba(220, 38, 38, 0.55)';
  ctx.setLineDash([4, 4]);
  ctx.lineWidth = 1.5;
  for (const pt of pts) {
    if (pt.hasAnomaly) {
      const ax = mapX(pt.timestampMs);
      ctx.beginPath();
      ctx.moveTo(ax, plotY);
      ctx.lineTo(ax, plotY + plotH);
      ctx.stroke();
    }
  }
  ctx.setLineDash([]);

  // X-axis time ticks
  ctx.fillStyle = '#64748B';
  ctx.font = `500 11px ${FONT_MONO}`;
  ctx.textAlign = 'center';
  const ticks = 5;
  for (let i = 0; i <= ticks; i++) {
    const idx = Math.min(pts.length - 1, Math.round((pts.length - 1) * (i / ticks)));
    const tx = mapX(pts[idx].timestampMs);
    ctx.fillText(pts[idx].timeLabel, tx, plotY + plotH + 22);
  }
  ctx.textAlign = 'left';
}

export function exportAnalysisToPdf(
  dataset: AnalysisDataset,
  focusedFile?: FileSummaryReport | null,
): void {
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  let pageCount = 0;

  const commitPage = (canvas: HTMLCanvasElement) => {
    if (pageCount > 0) pdf.addPage();
    pageCount++;
    const imgData = canvas.toDataURL('image/png', 0.95);
    pdf.addImage(imgData, 'PNG', 0, 0, 210, 297, undefined, 'FAST');
  };

  // ===========================================================================
  // PAGE 1: Executive Summary & Per-File Summary Table
  // ===========================================================================
  {
    const { canvas, ctx } = createReportCanvas();
    drawPageHeader(ctx, '종합 분석 및 파일별 핵심 요약', 1, dataset.folderName);

    // KPI Cards Row (6 metrics)
    const kpis = [
      {
        label: '분석 파일 수',
        value: `${dataset.totalFiles}개`,
        sub: `.log ${dataset.logFileCount} / .error ${dataset.errorFileCount}`,
      },
      {
        label: '총 파싱 라인',
        value: dataset.totalLines.toLocaleString(),
        sub: `처리 시간 ${(dataset.processingTimeMs / 1000).toFixed(2)}초`,
      },
      {
        label: '누적 충전 시간',
        value: formatDuration(dataset.totalChargingDurationSec),
        sub: '실제 전력 공급 구간',
      },
      {
        label: '누적 공급 전력량',
        value: `${dataset.totalEnergyKwh.toFixed(2)} kWh`,
        sub: '계량/적산 합계',
      },
      {
        label: '평균 ΔSOC',
        value: dataset.avgSocDelta !== null ? `+${dataset.avgSocDelta}%` : '-',
        sub: 'VAS BatteryData 기준',
      },
      {
        label: '감지된 이상 징후',
        value: `${dataset.anomalies.length}건`,
        sub: `심각 ${dataset.anomalies.filter((a) => a.severity === 'critical').length} · 주의 ${
          dataset.anomalies.filter((a) => a.severity === 'warning').length
        }`,
      },
    ];

    const kpiW = (PAGE_W - MARGIN * 2 - 20 * 2) / 3;
    const kpiH = 92;
    kpis.forEach((k, idx) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      const bx = MARGIN + col * (kpiW + 20);
      const by = 148 + row * (kpiH + 16);

      ctx.fillStyle = '#F8FAFC';
      ctx.fillRect(bx, by, kpiW, kpiH);
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 1;
      ctx.strokeRect(bx, by, kpiW, kpiH);

      ctx.fillStyle = '#64748B';
      ctx.font = `600 13px ${FONT_SANS}`;
      ctx.fillText(k.label, bx + 16, by + 28);

      ctx.fillStyle = '#0F172A';
      ctx.font = `700 24px ${FONT_MONO}`;
      ctx.fillText(k.value, bx + 16, by + 60);

      ctx.fillStyle = '#64748B';
      ctx.font = `400 12px ${FONT_SANS}`;
      ctx.fillText(k.sub, bx + 16, by + 80);
    });

    // Section 2: Per-file summary table
    let tableY = 386;
    ctx.fillStyle = '#0F172A';
    ctx.font = `700 18px ${FONT_SANS}`;
    ctx.fillText('1. 로그 파일별 핵심 요약 (.log 및 .error 통합)', MARGIN, tableY);
    tableY += 20;

    const cols = [
      { label: '파일명', w: 280 },
      { label: '상태', w: 68 },
      { label: '실제 충전 구간', w: 175 },
      { label: 'SOC 변화', w: 135 },
      { label: '전압 평균/최대', w: 130 },
      { label: '전류 평균/최대', w: 120 },
      { label: '전력량', w: 96 },
      { label: '이상', w: 108 },
    ];

    // Header row
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(MARGIN, tableY, PAGE_W - MARGIN * 2, 36);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `600 12px ${FONT_SANS}`;
    let cx = MARGIN + 10;
    for (const c of cols) {
      ctx.fillText(c.label, cx, tableY + 23);
      cx += c.w;
    }
    tableY += 36;

    const maxFilesOnP1 = Math.min(dataset.files.length, 16);
    for (let i = 0; i < maxFilesOnP1; i++) {
      const f = dataset.files[i];
      const rowH = 44;
      ctx.fillStyle = i % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
      ctx.fillRect(MARGIN, tableY, PAGE_W - MARGIN * 2, rowH);
      ctx.strokeStyle = '#E2E8F0';
      ctx.beginPath();
      ctx.moveTo(MARGIN, tableY + rowH);
      ctx.lineTo(PAGE_W - MARGIN, tableY + rowH);
      ctx.stroke();

      cx = MARGIN + 10;
      ctx.fillStyle = '#0F172A';
      ctx.font = `600 12px ${FONT_MONO}`;
      const shortName = f.fileName.length > 31 ? f.fileName.slice(0, 29) + '…' : f.fileName;
      ctx.fillText(shortName, cx, tableY + 20);
      ctx.fillStyle = '#64748B';
      ctx.font = `400 11px ${FONT_MONO}`;
      ctx.fillText(`${f.fileKind === 'error' ? '.error' : '.log'} · ${f.totalLines.toLocaleString()} lines`, cx, tableY + 36);
      cx += cols[0].w;

      ctx.fillStyle =
        f.healthStatus === 'critical'
          ? '#DC2626'
          : f.healthStatus === 'warning'
            ? '#D97706'
            : '#059669';
      ctx.font = `700 12px ${FONT_SANS}`;
      ctx.fillText(HEALTH_LABEL[f.healthStatus], cx, tableY + 27);
      cx += cols[1].w;

      ctx.fillStyle = '#334155';
      ctx.font = `500 11px ${FONT_MONO}`;
      ctx.fillText(
        f.chargeDurationSec > 0 ? formatDuration(f.chargeDurationSec) : '미충전',
        cx,
        tableY + 20,
      );
      ctx.fillStyle = '#64748B';
      ctx.fillText(
        f.chargeStartStr !== '-' ? `${f.chargeStartStr.slice(11, 19)}~${f.chargeEndStr.slice(11, 19)}` : '-',
        cx,
        tableY + 36,
      );
      cx += cols[2].w;

      ctx.fillStyle = '#0F172A';
      ctx.font = `600 12px ${FONT_MONO}`;
      ctx.fillText(
        f.socStart !== null && f.socEnd !== null ? `${f.socStart}% → ${f.socEnd}%` : '-',
        cx,
        tableY + 20,
      );
      ctx.fillStyle = '#0284C7';
      ctx.font = `500 11px ${FONT_MONO}`;
      ctx.fillText(f.socDelta !== null ? `Δ${f.socDelta >= 0 ? '+' : ''}${f.socDelta}%` : 'VAS 없음', cx, tableY + 36);
      cx += cols[3].w;

      ctx.fillStyle = '#334155';
      ctx.font = `500 12px ${FONT_MONO}`;
      ctx.fillText(
        f.voltageAvg !== null ? `${f.voltageAvg} / ${f.voltageMax}V` : '-',
        cx,
        tableY + 27,
      );
      cx += cols[4].w;

      ctx.fillText(
        f.currentAvg !== null ? `${f.currentAvg} / ${f.currentMax}A` : '-',
        cx,
        tableY + 27,
      );
      cx += cols[5].w;

      ctx.fillText(f.energyKwh !== null ? `${f.energyKwh.toFixed(2)} kWh` : '-', cx, tableY + 27);
      cx += cols[6].w;

      ctx.fillStyle = f.anomalyCount > 0 ? '#DC2626' : '#64748B';
      ctx.font = `600 12px ${FONT_MONO}`;
      ctx.fillText(`${f.anomalyCount}건`, cx, tableY + 27);

      tableY += rowH;
    }

    // Draw primary chart at bottom of page 1 if space allows, else on page 2
    const chartTarget =
      focusedFile ||
      dataset.files.find((f) => f.chartSeries.length > 5) ||
      dataset.files[0];

    if (chartTarget && tableY + 460 < PAGE_H - MARGIN) {
      drawChargingChartOnCanvas(
        ctx,
        chartTarget,
        MARGIN,
        tableY + 34,
        PAGE_W - MARGIN * 2,
        410,
      );
    }

    commitPage(canvas);

    // If multiple files exist or chart didn't fit on P1, render dedicated Charging Profile page
    const profileFiles = focusedFile
      ? [focusedFile]
      : dataset.files.filter((f) => f.chartSeries.length > 2).slice(0, 3);

    if (profileFiles.length > 0 && (tableY + 460 >= PAGE_H - MARGIN || profileFiles.length > 1)) {
      const p2 = createReportCanvas();
      drawPageHeader(p2.ctx, '충전 프로필 시각화 (SOC · 전압 · 전류 · 전력)', 2, dataset.folderName);
      let cy = 152;
      const chartH = profileFiles.length === 1 ? 520 : profileFiles.length === 2 ? 480 : 440;
      for (const pf of profileFiles) {
        if (cy + chartH > PAGE_H - MARGIN) break;
        drawChargingChartOnCanvas(p2.ctx, pf, MARGIN, cy, PAGE_W - MARGIN * 2, chartH);
        cy += chartH + 28;
      }
      commitPage(p2.canvas);
    }
  }

  // ===========================================================================
  // PAGE 3+: Anomaly & Root Cause Analysis Report
  // ===========================================================================
  const anomalies = dataset.anomalies;
  const itemsPerPage = 7;
  const totalAnomalyPages = Math.max(1, Math.ceil(anomalies.length / itemsPerPage));

  for (let p = 0; p < totalAnomalyPages; p++) {
    const { canvas, ctx } = createReportCanvas();
    drawPageHeader(
      ctx,
      `주요 이상 징후 및 원인 분석 (${p + 1}/${totalAnomalyPages})`,
      pageCount + 1,
      dataset.folderName,
    );

    let y = 160;
    ctx.fillStyle = '#0F172A';
    ctx.font = `700 18px ${FONT_SANS}`;
    ctx.fillText(`감지된 이상 징후 상세 진단 (총 ${anomalies.length}건)`, MARGIN, y);
    y += 28;

    if (anomalies.length === 0) {
      ctx.fillStyle = '#059669';
      ctx.font = `600 15px ${FONT_SANS}`;
      ctx.fillText('모든 업로드된 로그 파일에서 주요 이상 징후가 감지되지 않았습니다.', MARGIN, y + 20);
      commitPage(canvas);
      break;
    }

    const slice = anomalies.slice(p * itemsPerPage, (p + 1) * itemsPerPage);
    for (const a of slice) {
      const cardH = 196;
      ctx.fillStyle = '#F8FAFC';
      ctx.fillRect(MARGIN, y, PAGE_W - MARGIN * 2, cardH);
      ctx.strokeStyle =
        a.severity === 'critical'
          ? '#FCA5A5'
          : a.severity === 'warning'
            ? '#FCD34D'
            : '#CBD5E1';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(MARGIN, y, PAGE_W - MARGIN * 2, cardH);

      // Top metadata row
      ctx.fillStyle =
        a.severity === 'critical'
          ? '#DC2626'
          : a.severity === 'warning'
            ? '#B45309'
            : '#0369A1';
      ctx.font = `700 13px ${FONT_SANS}`;
      ctx.fillText(`[${SEV_LABEL[a.severity]}]  ${a.title}`, MARGIN + 18, y + 28);

      ctx.fillStyle = '#64748B';
      ctx.font = `500 12px ${FONT_MONO}`;
      ctx.fillText(
        `${a.fileName} (Line #${a.lineNumber})  ·  ${a.timestampStr}  ·  ${CAT_LABEL[a.category]}`,
        MARGIN + 18,
        y + 50,
      );

      ctx.fillStyle = '#0F172A';
      ctx.font = `600 12px ${FONT_MONO}`;
      ctx.fillText(`계측 근거: ${a.metricEvidence}`, MARGIN + 18, y + 74);

      ctx.fillStyle = '#334155';
      ctx.font = `500 12.5px ${FONT_SANS}`;
      const nextY = drawWrappedText(
        ctx,
        `추정 원인: ${a.rootCause}`,
        MARGIN + 18,
        y + 102,
        PAGE_W - MARGIN * 2 - 36,
        19,
        2,
      );

      ctx.fillStyle = '#0369A1';
      ctx.font = `500 12.5px ${FONT_SANS}`;
      drawWrappedText(
        ctx,
        `권장 조치: ${a.recommendation}`,
        MARGIN + 18,
        Math.max(nextY + 4, y + 144),
        PAGE_W - MARGIN * 2 - 36,
        19,
        2,
      );

      y += cardH + 16;
    }

    commitPage(canvas);
  }

  pdf.save(`EVSIS_SECC_Report_${getExportStamp()}.pdf`);
}
