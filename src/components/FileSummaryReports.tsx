import React, { useState } from 'react';
import { FileSpreadsheet, FileText, ArrowUpRight, ChevronDown, ChevronRight } from 'lucide-react';
import { AnalysisDataset, FileSummaryReport } from '../types/secc';
import { formatDuration } from '../utils/seccParser';

interface FileSummaryReportsProps {
  dataset: AnalysisDataset;
  onSelectProfile: (fileId: string) => void;
  onExportExcel: () => void;
  onExportPdf: (file?: FileSummaryReport | null) => void;
}

const HEALTH_TEXT: Record<FileSummaryReport['healthStatus'], { label: string; cls: string }> = {
  normal: { label: '● 정상', cls: 'text-emerald-700' },
  warning: { label: '▲ 주의', cls: 'text-amber-700' },
  critical: { label: '✖ 이상', cls: 'text-rose-700' },
};

export const FileSummaryReports: React.FC<FileSummaryReportsProps> = ({
  dataset,
  onSelectProfile,
  onExportExcel,
  onExportPdf,
}) => {
  const [expandedFileId, setExpandedFileId] = useState<string | null>(
    dataset.files[0]?.fileId ?? null,
  );

  return (
    <div className="space-y-6">
      {/* Header & Export Bar */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            로그 파일별 핵심 요약 리포트 ({dataset.files.length}개 파일)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            로그 시간, 실제 충전 구간, 차량 SOC 변화, AC 전압·전류·전력, VAS BatteryData 수신율 및
            ISO 15118-2 프로토콜 단계를 파일별로 요약합니다.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onExportExcel}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            전체 엑셀(.xlsx) 자동 저장
          </button>

          <button
            type="button"
            onClick={() => onExportPdf(null)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-sky-700 hover:bg-sky-800 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            전체 PDF 보고서 자동 저장
          </button>
        </div>
      </div>

      {/* Comprehensive Summary Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                <th className="py-3 px-4">파일명 / 유형</th>
                <th className="py-3 px-3 whitespace-nowrap">진단 상태</th>
                <th className="py-3 px-3 whitespace-nowrap">로그 기록 시간</th>
                <th className="py-3 px-3 whitespace-nowrap">실제 충전 구간</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">SOC 변화</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">전압 (평균/최대)</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">전류 (평균/최대)</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">충전량</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">이상</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">작업</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {dataset.files.map((f) => {
                const health = HEALTH_TEXT[f.healthStatus];
                const isOpen = expandedFileId === f.fileId;

                return (
                  <React.Fragment key={f.fileId}>
                    <tr className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => setExpandedFileId(isOpen ? null : f.fileId)}
                          className="flex items-start gap-2 text-left cursor-pointer group"
                        >
                          {isOpen ? (
                            <ChevronDown className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0" />
                          )}
                          <div>
                            <div className="font-mono font-semibold text-slate-900 group-hover:text-sky-700">
                              {f.fileName}
                            </div>
                            <div className="font-mono text-slate-500 mt-0.5">
                              {f.fileKind === 'error' ? '.error 로그' : '.log 로그'} ·{' '}
                              {f.firmwareVersion} · {f.totalLines.toLocaleString()}행
                            </div>
                          </div>
                        </button>
                      </td>

                      <td className={`py-3 px-3 font-semibold whitespace-nowrap ${health.cls}`}>
                        {health.label}
                      </td>

                      <td className="py-3 px-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        <div>{f.logStartStr !== '-' ? f.logStartStr.slice(0, 19) : '-'}</div>
                        <div className="text-slate-400">
                          ~ {f.logEndStr !== '-' ? f.logEndStr.slice(11, 19) : '-'} (
                          {formatDuration(f.logDurationSec)})
                        </div>
                      </td>

                      <td className="py-3 px-3 font-mono tabular-nums text-slate-800 whitespace-nowrap">
                        <div className="font-semibold">
                          {f.chargeDurationSec > 0 ? formatDuration(f.chargeDurationSec) : '미충전'}
                        </div>
                        <div className="text-slate-400">
                          {f.chargeStartStr !== '-'
                            ? `${f.chargeStartStr.slice(11, 19)} ~ ${f.chargeEndStr.slice(11, 19)}`
                            : '-'}
                        </div>
                      </td>

                      <td className="py-3 px-3 font-mono tabular-nums text-right whitespace-nowrap">
                        <div className="font-semibold text-slate-900">
                          {f.socStart !== null && f.socEnd !== null
                            ? `${f.socStart.toFixed(1)}% → ${f.socEnd.toFixed(1)}%`
                            : '-'}
                        </div>
                        <div className="text-sky-700">
                          {f.socDelta !== null
                            ? `Δ${f.socDelta >= 0 ? '+' : ''}${f.socDelta.toFixed(1)}%`
                            : 'VAS 미수신'}
                        </div>
                      </td>

                      <td className="py-3 px-3 font-mono tabular-nums text-right text-slate-800 whitespace-nowrap">
                        <div>
                          {f.voltageAvg !== null ? `${f.voltageAvg.toFixed(1)} V` : '-'} /{' '}
                          {f.voltageMax !== null ? `${f.voltageMax.toFixed(1)} V` : '-'}
                        </div>
                        <div className="text-slate-400">
                          최소 {f.voltageMin !== null ? `${f.voltageMin.toFixed(1)}V` : '-'}
                        </div>
                      </td>

                      <td className="py-3 px-3 font-mono tabular-nums text-right text-slate-800 whitespace-nowrap">
                        <div>
                          {f.currentAvg !== null ? `${f.currentAvg.toFixed(1)} A` : '-'} /{' '}
                          {f.currentMax !== null ? `${f.currentMax.toFixed(1)} A` : '-'}
                        </div>
                        <div className="text-slate-400">
                          최대 전력 {f.powerPeakKw !== null ? `${f.powerPeakKw.toFixed(2)}kW` : '-'}
                        </div>
                      </td>

                      <td className="py-3 px-3 font-mono tabular-nums text-right font-semibold text-slate-900 whitespace-nowrap">
                        {f.energyKwh !== null ? `${f.energyKwh.toFixed(2)} kWh` : '-'}
                      </td>

                      <td className="py-3 px-3 font-mono tabular-nums text-right whitespace-nowrap">
                        <span
                          className={
                            f.criticalCount > 0
                              ? 'text-rose-700 font-semibold'
                              : f.warningCount > 0
                                ? 'text-amber-700 font-semibold'
                                : 'text-slate-500'
                          }
                        >
                          {f.anomalyCount}건
                        </span>
                      </td>

                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onSelectProfile(f.fileId)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-sky-700 bg-sky-50 hover:bg-sky-100 rounded transition-colors cursor-pointer"
                          >
                            프로필 <ArrowUpRight className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onExportPdf(f)}
                            className="px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded transition-colors cursor-pointer"
                          >
                            PDF
                          </button>
                        </div>
                      </td>
                    </tr>

                    {isOpen && (
                      <tr className="bg-slate-50/70">
                        <td colSpan={10} className="px-6 py-4">
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-xs">
                            <div className="space-y-1.5">
                              <div className="font-semibold text-slate-800">
                                세션 및 프로토콜 상세
                              </div>
                              <div className="font-mono text-slate-600 space-y-1">
                                <div>EVCC ID: {f.evccId ?? '미확인'}</div>
                                <div>
                                  CP 상태 전이:{' '}
                                  {f.cpTransitions.length > 0 ? f.cpTransitions.join(' / ') : '-'}
                                </div>
                                <div>
                                  V2G 도달 단계:{' '}
                                  {f.v2gStagesReached.length > 0
                                    ? f.v2gStagesReached.join(' → ')
                                    : '-'}
                                </div>
                              </div>
                            </div>

                            <div className="space-y-1.5">
                              <div className="font-semibold text-slate-800">
                                VAS BatteryData 텔레메트리
                              </div>
                              <div className="font-mono tabular-nums text-slate-600 space-y-1">
                                <div>
                                  수신 패킷: {f.vasPacketCount.toLocaleString()}건 (수신율:{' '}
                                  {f.vasReceptionRatePct !== null
                                    ? `${f.vasReceptionRatePct}%`
                                    : '-'}
                                  )
                                </div>
                                <div>
                                  평균 SOH: {f.sohAvg !== null ? `${f.sohAvg.toFixed(1)}%` : '-'}
                                </div>
                                <div>
                                  배터리 온도 범위:{' '}
                                  {f.battTempMin !== null
                                    ? `${f.battTempMin.toFixed(1)}°C ~ ${f.battTempMax?.toFixed(1)}°C`
                                    : '-'}
                                </div>
                              </div>
                            </div>

                            <div className="space-y-1.5">
                              <div className="font-semibold text-slate-800">
                                로그 품질 및 오류 집계
                              </div>
                              <div className="font-mono tabular-nums text-slate-600 space-y-1">
                                <div>경로: {f.relativePath}</div>
                                <div>
                                  ERROR/FATAL 행: {f.errorLineCount.toLocaleString()}건 · WARN 행:{' '}
                                  {f.warnLineCount.toLocaleString()}건
                                </div>
                                <div>
                                  진단 이상: 심각 {f.criticalCount}건 · 주의 {f.warningCount}건
                                </div>
                              </div>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
