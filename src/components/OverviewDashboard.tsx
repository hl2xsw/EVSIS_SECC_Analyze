import React, { useMemo } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Area,
} from 'recharts';
import { ArrowUpRight, FileSpreadsheet, FileText } from 'lucide-react';
import { AnalysisDataset, FileSummaryReport, SeccAnomaly } from '../types/secc';
import { formatDuration } from '../utils/seccParser';

interface OverviewDashboardProps {
  dataset: AnalysisDataset;
  selectedFileId: string | null;
  onSelectFile: (fileId: string | null) => void;
  onNavigate: (view: 'profile' | 'anomalies' | 'reports', fileId?: string) => void;
  onJumpToAnomaly: (anomaly: SeccAnomaly) => void;
  onExportExcel: () => void;
  onExportPdf: () => void;
}

export const OverviewDashboard: React.FC<OverviewDashboardProps> = ({
  dataset,
  selectedFileId,
  onSelectFile,
  onNavigate,
  onJumpToAnomaly,
  onExportExcel,
  onExportPdf,
}) => {
  const criticalTotal = useMemo(
    () => dataset.anomalies.filter((a) => a.severity === 'critical').length,
    [dataset.anomalies],
  );
  const warningTotal = useMemo(
    () => dataset.anomalies.filter((a) => a.severity === 'warning').length,
    [dataset.anomalies],
  );

  const comparisonData = useMemo(
    () =>
      dataset.files.map((f) => ({
        fileId: f.fileId,
        shortName: f.fileName.length > 18 ? `${f.fileName.slice(0, 16)}…` : f.fileName,
        fullName: f.fileName,
        energyKwh: f.energyKwh ?? 0,
        socDelta: f.socDelta ?? 0,
        anomalyCount: f.anomalyCount,
        chargeMin: Math.round(f.chargeDurationSec / 60),
        v2gMaxLatencyMs: f.v2gMaxLatencyMs ?? 0,
      })),
    [dataset.files],
  );

  const isExiComparisonMode = useMemo(
    () =>
      dataset.totalEnergyKwh === 0 &&
      dataset.avgSocDelta === null &&
      dataset.files.some((f) => (f.exiDecodedCount ?? 0) > 0 || f.chargeDurationSec > 0),
    [dataset],
  );

  const previewFile: FileSummaryReport | null = useMemo(() => {
    if (selectedFileId) {
      return dataset.files.find((f) => f.fileId === selectedFileId) ?? dataset.files[0] ?? null;
    }
    return dataset.files[0] ?? null;
  }, [dataset.files, selectedFileId]);

  const previewUsesExiMode = useMemo(() => {
    if (!previewFile) return false;
    const hasSocOrCurr = previewFile.chartSeries.some(
      (p) => p.soc !== null || p.current !== null,
    );
    const hasExiTelemetry = previewFile.chartSeries.some(
      (p) => p.cpVoltage !== null || p.v2gLatencyMs !== null,
    );
    return !hasSocOrCurr && hasExiTelemetry;
  }, [previewFile]);

  const conformanceSummary = useMemo(() => {
    const checks = previewFile?.conformanceChecks ?? [];
    return {
      checks,
      pass: checks.filter((c) => c.verdict === 'PASS').length,
      warn: checks.filter((c) => c.verdict === 'WARN').length,
      fail: checks.filter((c) => c.verdict === 'FAIL').length,
    };
  }, [previewFile]);

  const topAnomalies = useMemo(() => {
    const base = selectedFileId
      ? dataset.anomalies.filter((a) => a.fileId === selectedFileId)
      : dataset.anomalies;
    return base.slice(0, 6);
  }, [dataset.anomalies, selectedFileId]);

  return (
    <div className="space-y-6">
      {/* Context Header Bar */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-xs font-mono text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span>폴더: {dataset.folderName}</span>
            <span aria-hidden="true">·</span>
            <span>분석 시각: {dataset.analyzedAt}</span>
            <span aria-hidden="true">·</span>
            <span>비동기 처리: {(dataset.processingTimeMs / 1000).toFixed(2)}s</span>
          </div>
          <h1 className="text-xl font-bold text-slate-900 mt-1">
            EVSIS SECC v0.0.12 현장 충전 진단 개요
          </h1>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onExportExcel}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
            엑셀 저장 (.xlsx)
          </button>
          <button
            type="button"
            onClick={onExportPdf}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-sky-700 hover:bg-sky-800 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            PDF 보고서 저장
          </button>
        </div>
      </div>

      {/* 6-KPI Telemetry Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">분석 파일 수</div>
          <div className="text-2xl font-mono font-bold tabular-nums text-slate-900 mt-1">
            {dataset.totalFiles}
            <span className="text-xs font-normal text-slate-400 ml-1">개</span>
          </div>
          <div className="text-xs font-mono text-slate-500 mt-1">
            .log {dataset.logFileCount} / .error {dataset.errorFileCount}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">변환 로그 행</div>
          <div className="text-2xl font-mono font-bold tabular-nums text-slate-900 mt-1">
            {dataset.totalLines.toLocaleString()}
          </div>
          <div className="text-xs font-mono text-slate-500 mt-1">
            {dataset.totalBytes >= 1024 * 1024
              ? `${(dataset.totalBytes / (1024 * 1024)).toFixed(2)} MB 처리`
              : `${(dataset.totalBytes / 1024).toFixed(1)} KB 처리`}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">누적 실제 충전</div>
          <div className="text-xl font-mono font-bold tabular-nums text-slate-900 mt-1.5">
            {formatDuration(dataset.totalChargingDurationSec)}
          </div>
          <div className="text-xs text-slate-500 mt-1">유효 전력 공급 구간</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">
            {previewUsesExiMode ? 'EXI 디코딩 프레임' : '누적 충전 전력량'}
          </div>
          <div className="text-2xl font-mono font-bold tabular-nums text-sky-700 mt-1">
            {previewUsesExiMode ? (
              <>
                {(previewFile?.exiDecodedCount ?? 0).toLocaleString()}
                <span className="text-xs font-normal text-slate-400 ml-1">건</span>
              </>
            ) : (
              <>
                {dataset.totalEnergyKwh.toFixed(2)}
                <span className="text-xs font-normal text-slate-400 ml-1">kWh</span>
              </>
            )}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {previewUsesExiMode ? 'ISO 15118-2 EXI/SDP' : '계량/적산 합계'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">
            {previewUsesExiMode ? '최대 V2G 응답지연' : '평균 SOC 상승'}
          </div>
          <div
            className={`text-2xl font-mono font-bold tabular-nums mt-1 ${
              previewUsesExiMode
                ? (previewFile?.v2gMaxLatencyMs ?? 0) > 2000
                  ? 'text-rose-700'
                  : 'text-emerald-700'
                : 'text-emerald-700'
            }`}
          >
            {previewUsesExiMode ? (
              <>
                {previewFile?.v2gMaxLatencyMs !== null && previewFile?.v2gMaxLatencyMs !== undefined
                  ? previewFile.v2gMaxLatencyMs.toLocaleString()
                  : '-'}
                <span className="text-xs font-normal text-slate-400 ml-1">ms</span>
              </>
            ) : (
              <>
                {dataset.avgSocDelta !== null ? `+${dataset.avgSocDelta.toFixed(1)}` : '-'}
                <span className="text-xs font-normal text-slate-400 ml-1">%</span>
              </>
            )}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {previewUsesExiMode ? 'ISO 15118-21 상한 2,000ms' : 'VAS BatteryData 기준'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">감지된 이상 징후</div>
          <div
            className={`text-2xl font-mono font-bold tabular-nums mt-1 ${
              criticalTotal > 0
                ? 'text-rose-700'
                : warningTotal > 0
                  ? 'text-amber-700'
                  : 'text-emerald-700'
            }`}
          >
            {dataset.anomalies.length}
            <span className="text-xs font-normal text-slate-400 ml-1">건</span>
          </div>
          <div className="text-xs font-mono text-slate-500 mt-1">
            심각 {criticalTotal} · 주의 {warningTotal}
          </div>
        </div>
      </div>

      {/* 2-Column Visualization Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left: Multi-File Comparison Chart */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-6 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                {isExiComparisonMode
                  ? '파일별 실제 충전 시간(분) 및 최대 V2G 응답지연(ms)'
                  : '파일별 충전량(kWh) 및 ΔSOC(%) 비교'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                막대 클릭 시 해당 파일의 상세 충전 프로필을 미리봅니다.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="text-xs font-medium text-sky-700 hover:underline inline-flex items-center gap-0.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              전체 요약 <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="w-full flex-1">
            <ResponsiveContainer width="100%" height={260} minWidth={0}>
              <ComposedChart
                data={comparisonData}
                margin={{ top: 8, right: 12, left: -8, bottom: 4 }}
                onClick={(state) => {
                  const idx = state?.activeTooltipIndex;
                  if (typeof idx === 'number' && comparisonData[idx]) {
                    onSelectFile(comparisonData[idx].fileId);
                  }
                }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis
                  dataKey="shortName"
                  tick={{ fontSize: 10, fill: '#64748B', fontFamily: 'JetBrains Mono' }}
                />
                <YAxis
                  yAxisId="left"
                  tick={{ fontSize: 10, fill: '#0284C7', fontFamily: 'JetBrains Mono' }}
                />
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  tick={{ fontSize: 10, fill: isExiComparisonMode ? '#DC2626' : '#059669', fontFamily: 'JetBrains Mono' }}
                />
                <Tooltip
                  contentStyle={{
                    fontSize: '12px',
                    fontFamily: 'JetBrains Mono, Noto Sans KR',
                    borderColor: '#CBD5E1',
                    borderRadius: '6px',
                  }}
                />
                <Bar
                  yAxisId="left"
                  dataKey={isExiComparisonMode ? 'chargeMin' : 'energyKwh'}
                  name={isExiComparisonMode ? '실제 충전 (분)' : '충전량 (kWh)'}
                  fill="#0284C7"
                  radius={[3, 3, 0, 0]}
                  barSize={28}
                  cursor="pointer"
                />
                <Line
                  yAxisId="right"
                  type="monotone"
                  dataKey={isExiComparisonMode ? 'v2gMaxLatencyMs' : 'socDelta'}
                  name={isExiComparisonMode ? '최대 V2G 지연 (ms)' : 'ΔSOC (%)'}
                  stroke={isExiComparisonMode ? '#DC2626' : '#059669'}
                  strokeWidth={2.2}
                  dot={{ r: 3.5 }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Right: Selected File Charging Profile Quick Preview */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-6 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-slate-900 truncate">
                {previewUsesExiMode ? 'CP 파일럿 · V2G 지연 미리보기' : '충전 프로필 미리보기'} —{' '}
                {previewFile?.fileName ?? '-'}
              </h2>
              <p className="text-xs font-mono tabular-nums text-slate-500 mt-0.5 truncate">
                {previewFile
                  ? previewUsesExiMode
                    ? `EXI ${(previewFile.exiDecodedCount ?? 0).toLocaleString()}건 · SLAC ${
                        previewFile.slacAvgAttenDb ?? '-'
                      }dB · 최대지연 ${previewFile.v2gMaxLatencyMs ?? '-'}ms · EVSE ${
                        previewFile.voltageAvg ?? '-'
                      }V`
                    : `SOC ${previewFile.socStart ?? '-'}% → ${previewFile.socEnd ?? '-'}% · 평균 ${
                        previewFile.voltageAvg ?? '-'
                      }V / ${previewFile.currentAvg ?? '-'}A`
                  : '데이터 없음'}
              </p>
            </div>
            {previewFile && (
              <button
                type="button"
                onClick={() => onNavigate('profile', previewFile.fileId)}
                className="text-xs font-medium text-sky-700 hover:underline inline-flex items-center gap-0.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                상세 분석 <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="w-full flex-1">
            {previewFile && previewFile.chartSeries.length > 1 ? (
              <ResponsiveContainer width="100%" height={260} minWidth={0}>
                <ComposedChart
                  key={`preview-${previewFile.fileId}`}
                  data={previewFile.chartSeries}
                  margin={{ top: 8, right: 12, left: -8, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis
                    dataKey="pointIdx"
                    tickFormatter={(v) => previewFile.chartSeries[Number(v)]?.timeLabel ?? ''}
                    tick={{ fontSize: 10, fill: '#64748B', fontFamily: 'JetBrains Mono' }}
                    minTickGap={40}
                  />
                  {previewUsesExiMode ? (
                    <>
                      <YAxis
                        yAxisId="cp"
                        domain={[0, 14]}
                        tick={{ fontSize: 10, fill: '#0284C7', fontFamily: 'JetBrains Mono' }}
                      />
                      <YAxis
                        yAxisId="lat"
                        orientation="right"
                        domain={[0, 'auto']}
                        tick={{ fontSize: 10, fill: '#DC2626', fontFamily: 'JetBrains Mono' }}
                      />
                      <Tooltip
                        labelFormatter={(v) => previewFile.chartSeries[Number(v)]?.fullTimeStr ?? ''}
                        contentStyle={{
                          fontSize: '12px',
                          fontFamily: 'JetBrains Mono, Noto Sans KR',
                          borderColor: '#CBD5E1',
                          borderRadius: '6px',
                        }}
                      />
                      <Area
                        yAxisId="cp"
                        type="stepAfter"
                        dataKey="cpVoltage"
                        name="CP 전압 (V)"
                        stroke="#0284C7"
                        fill="#0284C7"
                        fillOpacity={0.09}
                        strokeWidth={2}
                        dot={false}
                        connectNulls
                        isAnimationActive={false}
                      />
                      <Line
                        yAxisId="lat"
                        type="monotone"
                        dataKey="v2gLatencyMs"
                        name="V2G 응답지연 (ms)"
                        stroke="#DC2626"
                        strokeWidth={1.6}
                        dot={false}
                        connectNulls
                        isAnimationActive={false}
                      />
                    </>
                  ) : (
                    <>
                      <YAxis
                        yAxisId="soc"
                        domain={[0, 100]}
                        tick={{ fontSize: 10, fill: '#0284C7', fontFamily: 'JetBrains Mono' }}
                      />
                      <YAxis
                        yAxisId="curr"
                        orientation="right"
                        domain={['auto', 'auto']}
                        tick={{ fontSize: 10, fill: '#059669', fontFamily: 'JetBrains Mono' }}
                      />
                      <Tooltip
                        labelFormatter={(v) => previewFile.chartSeries[Number(v)]?.fullTimeStr ?? ''}
                        contentStyle={{
                          fontSize: '12px',
                          fontFamily: 'JetBrains Mono, Noto Sans KR',
                          borderColor: '#CBD5E1',
                          borderRadius: '6px',
                        }}
                      />
                      <Area
                        yAxisId="soc"
                        type="monotone"
                        dataKey="soc"
                        name="SOC (%)"
                        stroke="#0284C7"
                        fill="#0284C7"
                        fillOpacity={0.1}
                        strokeWidth={2}
                        dot={false}
                        connectNulls
                        isAnimationActive={false}
                      />
                      <Line
                        yAxisId="curr"
                        type="monotone"
                        dataKey="current"
                        name="전류 (A)"
                        stroke="#059669"
                        strokeWidth={1.8}
                        dot={false}
                        connectNulls
                        isAnimationActive={false}
                      />
                    </>
                  )}
                </ComposedChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-[260px] flex items-center justify-center text-xs text-slate-400 border border-dashed border-slate-200 rounded">
                표시할 시계열 데이터가 없습니다.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ISO 15118-21:2025 SECC Conformance Verification Matrix */}
      {conformanceSummary.checks.length > 0 && previewFile && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                ISO 15118-21:2025 SECC 표준 적합성 검증 — {previewFile.fileName}
              </h2>
              <p className="text-xs font-mono text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                {previewFile.evseId && <span>EVSEID: {previewFile.evseId}</span>}
                {previewFile.evccId && <span>EVCCID: {previewFile.evccId}</span>}
                {previewFile.sessionId && <span>SessionID: {previewFile.sessionId}</span>}
                {previewFile.evParamsSummary && <span>EV: {previewFile.evParamsSummary}</span>}
              </p>
            </div>
            <div className="text-xs font-mono tabular-nums flex items-center gap-3">
              <span className="text-emerald-700 font-semibold">✔ PASS {conformanceSummary.pass}</span>
              <span className="text-amber-700 font-semibold">▲ WARN {conformanceSummary.warn}</span>
              <span className="text-rose-700 font-semibold">✖ FAIL {conformanceSummary.fail}</span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-medium">
                  <th className="py-2.5 px-4 whitespace-nowrap">판정</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">표준 조항 / 그룹</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">검증 항목</th>
                  <th className="py-2.5 px-3">실측 결과</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">표준 기준</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {conformanceSummary.checks.map((chk) => (
                  <tr key={chk.id} className="hover:bg-slate-50/60">
                    <td className="py-2.5 px-4 whitespace-nowrap font-mono font-semibold">
                      <span
                        className={
                          chk.verdict === 'FAIL'
                            ? 'text-rose-700'
                            : chk.verdict === 'WARN'
                              ? 'text-amber-700'
                              : chk.verdict === 'PASS'
                                ? 'text-emerald-700'
                                : 'text-sky-700'
                        }
                      >
                        {chk.verdict === 'FAIL'
                          ? '✖ FAIL'
                          : chk.verdict === 'WARN'
                            ? '▲ WARN'
                            : chk.verdict === 'PASS'
                              ? '✔ PASS'
                              : '● INFO'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                      <div className="text-slate-800 font-medium">{chk.clause}</div>
                      <div className="text-slate-400 text-[11px]">{chk.standardRef}</div>
                    </td>
                    <td className="py-2.5 px-3 font-medium text-slate-900 whitespace-nowrap">
                      {chk.name}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-800">
                      <div>{chk.measured}</div>
                      <div className="font-sans text-[11px] text-slate-500 mt-0.5">{chk.detail}</div>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-600 whitespace-nowrap">
                      {chk.threshold}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Priority Anomalies Summary Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              주요 이상 징후 및 추정 원인 요약
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              심각도 우선 순위로 정렬된 상위 이상 이벤트입니다.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('anomalies')}
            className="text-xs font-medium text-sky-700 hover:underline inline-flex items-center gap-0.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            전체 {dataset.anomalies.length}건 진단 보기 <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-medium">
                <th className="py-2.5 px-4 whitespace-nowrap">심각도</th>
                <th className="py-2.5 px-3 whitespace-nowrap">파일 / 발생시각</th>
                <th className="py-2.5 px-3">이상 징후</th>
                <th className="py-2.5 px-3">추정 원인</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">상세</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {topAnomalies.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500">
                    감지된 주요 이상 징후가 없습니다.
                  </td>
                </tr>
              ) : (
                topAnomalies.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50/60">
                    <td className="py-3 px-4 whitespace-nowrap font-semibold">
                      <span
                        className={
                          a.severity === 'critical'
                            ? 'text-rose-700'
                            : a.severity === 'warning'
                              ? 'text-amber-700'
                              : 'text-sky-700'
                        }
                      >
                        {a.severity === 'critical'
                          ? '✖ 심각'
                          : a.severity === 'warning'
                            ? '▲ 주의'
                            : '● 정보'}
                      </span>
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums whitespace-nowrap">
                      <div className="text-slate-800 font-medium">{a.fileName}</div>
                      <div className="text-slate-400">
                        {a.timestampStr} · Line #{a.lineNumber}
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-semibold text-slate-900">{a.title}</div>
                      <div className="font-mono text-slate-500 mt-0.5">{a.metricEvidence}</div>
                    </td>
                    <td className="py-3 px-3 text-slate-600 max-w-md">{a.rootCause}</td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onJumpToAnomaly(a)}
                        className="text-sky-700 hover:underline font-medium cursor-pointer"
                      >
                        프로필
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
