import React, { useMemo, useState } from 'react';
import { Search, ChevronDown, ChevronRight, ArrowUpRight } from 'lucide-react';
import { AnomalyCategory, AnomalySeverity, SeccAnomaly } from '../types/secc';

interface AnomalyPanelProps {
  anomalies: SeccAnomaly[];
  selectedFileId: string | null;
  onJumpToProfile: (fileId: string) => void;
}

const CATEGORY_LABELS: Record<AnomalyCategory | 'all', string> = {
  all: '전체 분류',
  protocol: 'ISO 15118-2 통신',
  vas: 'VAS BatteryData',
  electrical: '전압/전류 계통',
  hardware: 'CP/하드웨어 보호',
  error_file: '.error / 시스템 로그',
};

const SEVERITY_META: Record<
  AnomalySeverity,
  { label: string; glyph: string; textClass: string }
> = {
  critical: { label: '심각', glyph: '✖', textClass: 'text-rose-700' },
  warning: { label: '주의', glyph: '▲', textClass: 'text-amber-700' },
  info: { label: '정보', glyph: '●', textClass: 'text-sky-700' },
};

export const AnomalyPanel: React.FC<AnomalyPanelProps> = ({
  anomalies,
  selectedFileId,
  onJumpToProfile,
}) => {
  const [severityFilter, setSeverityFilter] = useState<AnomalySeverity | 'all'>('all');
  const [categoryFilter, setCategoryFilter] = useState<AnomalyCategory | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const scopedAnomalies = useMemo(() => {
    if (!selectedFileId) return anomalies;
    return anomalies.filter((a) => a.fileId === selectedFileId);
  }, [anomalies, selectedFileId]);

  const counts = useMemo(() => {
    let critical = 0;
    let warning = 0;
    let info = 0;
    let errorFileRelated = 0;
    for (const a of scopedAnomalies) {
      if (a.severity === 'critical') critical++;
      else if (a.severity === 'warning') warning++;
      else info++;
      if (a.fileKind === 'error') errorFileRelated++;
    }
    return { critical, warning, info, errorFileRelated };
  }, [scopedAnomalies]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedAnomalies.filter((a) => {
      if (severityFilter !== 'all' && a.severity !== severityFilter) return false;
      if (categoryFilter !== 'all' && a.category !== categoryFilter) return false;
      if (q) {
        const hay =
          `${a.title} ${a.code} ${a.fileName} ${a.rootCause} ${a.metricEvidence} ${a.rawSnippet}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedAnomalies, severityFilter, categoryFilter, searchQuery]);

  return (
    <div className="space-y-6">
      {/* Top Diagnostic Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">심각 이상 (Critical)</div>
          <div className="text-2xl font-mono font-bold tabular-nums text-rose-700 mt-1">
            {counts.critical}
            <span className="text-xs font-normal text-slate-400 ml-1">건</span>
          </div>
          <div className="text-xs text-slate-500 mt-1">충전 중단·보호차단·통신 실패</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">주의 징후 (Warning)</div>
          <div className="text-2xl font-mono font-bold tabular-nums text-amber-700 mt-1">
            {counts.warning}
            <span className="text-xs font-normal text-slate-400 ml-1">건</span>
          </div>
          <div className="text-xs text-slate-500 mt-1">VAS 지연·전류 저감·저전압</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">참고 정보 (Info)</div>
          <div className="text-2xl font-mono font-bold tabular-nums text-sky-700 mt-1">
            {counts.info}
            <span className="text-xs font-normal text-slate-400 ml-1">건</span>
          </div>
          <div className="text-xs text-slate-500 mt-1">SOC 정체·비정상 패턴 참고</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">.error 파일 감지 건수</div>
          <div className="text-2xl font-mono font-bold tabular-nums text-slate-900 mt-1">
            {counts.errorFileRelated}
            <span className="text-xs font-normal text-slate-400 ml-1">건</span>
          </div>
          <div className="text-xs text-slate-500 mt-1">*.error 통합 파싱 기반 진단</div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          {/* Severity Segmented Buttons */}
          <div className="inline-flex items-center p-1 bg-slate-100 rounded-md">
            {(
              [
                { id: 'all', label: '전체' },
                { id: 'critical', label: '심각' },
                { id: 'warning', label: '주의' },
                { id: 'info', label: '정보' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSeverityFilter(opt.id)}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  severityFilter === opt.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Category Dropdown */}
          <select
            aria-label="이상 분류 필터"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as AnomalyCategory | 'all')}
            className="text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-sky-500"
          >
            {(Object.keys(CATEGORY_LABELS) as Array<AnomalyCategory | 'all'>).map((cat) => (
              <option key={cat} value={cat}>
                {CATEGORY_LABELS[cat]}
              </option>
            ))}
          </select>
        </div>

        <div className="relative min-w-[240px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="코드, 원인, 파일명, 로그 내용 검색..."
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:bg-white focus:border-sky-500"
          />
        </div>
      </div>

      {/* Diagnostic List */}
      <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            조건에 해당하는 이상 징후가 없습니다.
          </div>
        ) : (
          filtered.map((item) => {
            const sev = SEVERITY_META[item.severity];
            const isExpanded = expandedId === item.id;

            return (
              <div key={item.id} className="p-5 hover:bg-slate-50/60 transition-colors">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1.5 flex-1 min-w-[280px]">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                      <span className={`font-semibold ${sev.textClass}`}>
                        {sev.glyph} {sev.label}
                      </span>
                      <span className="text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-slate-600">{CATEGORY_LABELS[item.category]}</span>
                      <span className="text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-mono text-slate-500">{item.code}</span>
                      <span className="text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-mono tabular-nums text-slate-500">
                        {item.timestampStr}
                      </span>
                    </div>

                    <h3 className="text-sm font-semibold text-slate-900">{item.title}</h3>

                    <div className="text-xs font-mono text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span>
                        {item.fileName} ({item.fileKind === 'error' ? '.error' : '.log'})
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>Line #{item.lineNumber}</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-slate-800">{item.metricEvidence}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onJumpToProfile(item.fileId)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-sky-700 bg-sky-50 hover:bg-sky-100 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      프로필 보기
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : item.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {isExpanded ? (
                        <>
                          접기 <ChevronDown className="w-3.5 h-3.5" />
                        </>
                      ) : (
                        <>
                          원본 로그 <ChevronRight className="w-3.5 h-3.5" />
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Root Cause & Recommended Action Grid */}
                <div className="mt-4 pt-3 border-t border-slate-100 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs leading-relaxed">
                  <div>
                    <span className="font-semibold text-slate-800 block mb-0.5">추정 원인 분석</span>
                    <p className="text-slate-600">{item.rootCause}</p>
                  </div>
                  <div>
                    <span className="font-semibold text-sky-800 block mb-0.5">권장 현장 조치</span>
                    <p className="text-slate-700">{item.recommendation}</p>
                  </div>
                </div>

                {isExpanded && (
                  <div className="mt-3 p-3 bg-slate-900 text-slate-100 rounded-md font-mono text-xs overflow-x-auto">
                    <div className="text-slate-400 mb-1">
                      {item.fileName}:{item.lineNumber}
                    </div>
                    <div className="whitespace-pre-wrap break-all">{item.rawSnippet}</div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
