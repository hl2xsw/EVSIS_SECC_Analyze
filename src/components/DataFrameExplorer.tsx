import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Search,
  ChevronLeft,
  ChevronRight,
  ArrowUpDown,
  X,
  Crosshair,
  FileCode2,
  Loader2,
} from 'lucide-react';
import { FileSummaryReport, LogLevel, ProfileFocusTarget, SeccLogRow } from '../types/secc';
import { exportDataFrameToCsv } from '../utils/reportExporter';

interface DataFrameExplorerProps {
  rows: SeccLogRow[];
  files: FileSummaryReport[];
  selectedFileId: string | null;
  rowsTruncated: boolean;
  focusTarget?: ProfileFocusTarget | null;
  onSelectRow?: (row: SeccLogRow) => void;
  onSelectFile?: (fileId: string) => void;
  activeFileRows?: SeccLogRow[] | null;
  isLoadingActiveFile?: boolean;
  loadingPercent?: number;
  loadingFileName?: string;
  canOpenRawFile?: boolean;
  onOpenRawFile?: (fileId: string, lineNumber?: number | null) => void;
}

type SortKey = 'id' | 'timestampMs' | 'soc' | 'voltage' | 'current' | 'powerKw';

function rowHasTelemetry(r: SeccLogRow): boolean {
  return (
    r.soc !== null ||
    r.voltage !== null ||
    r.current !== null ||
    r.targetCurrent !== null ||
    r.batteryTemp !== null ||
    r.cpVoltage !== null ||
    r.v2gLatencyMs !== null
  );
}

function rowMatchesSearch(r: SeccLogRow, q: string): boolean {
  return (
    r.message.toLowerCase().includes(q) ||
    r.module.toLowerCase().includes(q) ||
    (r.v2gState !== null && r.v2gState.toLowerCase().includes(q)) ||
    (r.errorCode !== null && r.errorCode.toLowerCase().includes(q)) ||
    r.fileName.toLowerCase().includes(q)
  );
}

function findMatchingRow(rows: SeccLogRow[], target: ProfileFocusTarget): SeccLogRow | null {
  let bestRow: SeccLogRow | null = null;
  let bestDiff = Infinity;
  let bestHasTelemetry = false;

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r.fileId !== target.fileId) continue;

    if (target.rowId !== undefined && r.id === target.rowId) {
      return r;
    }
    if (target.lineNumber !== undefined && r.lineNumber === target.lineNumber) {
      return r;
    }

    const diff = Math.abs(r.timestampMs - target.timestampMs);
    const hasTel = rowHasTelemetry(r);

    if (
      diff < bestDiff - 15 ||
      (Math.abs(diff - bestDiff) <= 15 && hasTel && !bestHasTelemetry) ||
      (diff < bestDiff && hasTel === bestHasTelemetry)
    ) {
      bestDiff = diff;
      bestRow = r;
      bestHasTelemetry = hasTel;
    }
  }

  return bestRow;
}

export const DataFrameExplorer: React.FC<DataFrameExplorerProps> = ({
  rows,
  files,
  selectedFileId,
  rowsTruncated,
  focusTarget,
  onSelectRow,
  onSelectFile,
  activeFileRows,
  isLoadingActiveFile = false,
  loadingPercent = 0,
  loadingFileName,
  canOpenRawFile = false,
  onOpenRawFile,
}) => {
  const [fileFilter, setFileFilter] = useState<string>(selectedFileId || 'all');
  const [fileKindFilter, setFileKindFilter] = useState<'all' | 'log' | 'error'>('all');
  const [levelFilter, setLevelFilter] = useState<LogLevel | 'all'>('all');
  const [telemetryOnly, setTelemetryOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('id');
  const [sortAsc, setSortAsc] = useState(true);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [inspectedRow, setInspectedRow] = useState<SeccLogRow | null>(null);
  const [pendingJump, setPendingJump] = useState<{ rowId: number; nonce: number } | null>(null);
  const [pendingScrollRowId, setPendingScrollRowId] = useState<number | null>(null);

  const tableScrollRef = useRef<HTMLDivElement>(null);
  const lastHandledNonceRef = useRef<number | null>(null);

  // Keep synced when user switches file from sidebar or chart selector
  useEffect(() => {
    setFileFilter(selectedFileId || 'all');
    if (
      focusTarget &&
      focusTarget.source === 'dataframe' &&
      focusTarget.rowId !== undefined &&
      focusTarget.fileId === selectedFileId
    ) {
      setPendingJump({ rowId: focusTarget.rowId, nonce: focusTarget.nonce });
    } else {
      setPage(1);
    }
  }, [selectedFileId]);

  // Clear inspected row when focusTarget is explicitly cleared
  useEffect(() => {
    if (focusTarget === null) {
      setInspectedRow(null);
      lastHandledNonceRef.current = null;
    }
  }, [focusTarget]);

  // Use on-demand full rows for the active file when loaded; fall back to global batch rows
  const usingActiveFileRows =
    fileFilter !== 'all' &&
    fileFilter === selectedFileId &&
    activeFileRows !== null &&
    activeFileRows !== undefined;

  const sourceRows = useMemo(() => {
    if (usingActiveFileRows && activeFileRows) return activeFileRows;
    return rows;
  }, [usingActiveFileRows, activeFileRows, rows]);

  const showLoadingPlaceholder =
    isLoadingActiveFile && fileFilter !== 'all' && fileFilter === selectedFileId;

  // Step 1: When chart or anomaly sets focusTarget, find matching row and ensure filters don't hide it
  useEffect(() => {
    if (!focusTarget) return;
    if (focusTarget.source === 'dataframe') return;
    if (lastHandledNonceRef.current === focusTarget.nonce) return;

    const searchPool =
      focusTarget.fileId === selectedFileId && activeFileRows ? activeFileRows : rows;
    const matched = findMatchingRow(searchPool, focusTarget);
    if (!matched) return;

    // Mark handled only after a matching row is actually available (supports async on-demand loading)
    lastHandledNonceRef.current = focusTarget.nonce;

    if (fileFilter !== matched.fileId) {
      setFileFilter(matched.fileId);
    }
    if (
      (fileKindFilter === 'error' && matched.fileKind !== 'error') ||
      (fileKindFilter === 'log' && matched.fileKind === 'error')
    ) {
      setFileKindFilter('all');
    }
    if (levelFilter !== 'all' && matched.level !== levelFilter) {
      setLevelFilter('all');
    }
    if (telemetryOnly && !rowHasTelemetry(matched)) {
      setTelemetryOnly(false);
    }
    const q = searchQuery.trim().toLowerCase();
    if (q && !rowMatchesSearch(matched, q)) {
      setSearchQuery('');
    }

    setInspectedRow(matched);
    setPendingJump({ rowId: matched.id, nonce: focusTarget.nonce });
  }, [
    focusTarget,
    rows,
    activeFileRows,
    selectedFileId,
    fileFilter,
    fileKindFilter,
    levelFilter,
    telemetryOnly,
    searchQuery,
  ]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const out: SeccLogRow[] = [];

    for (let i = 0; i < sourceRows.length; i++) {
      const r = sourceRows[i];
      if (!usingActiveFileRows && fileFilter !== 'all' && r.fileId !== fileFilter) continue;
      if (fileKindFilter === 'error' && r.fileKind !== 'error') continue;
      if (fileKindFilter === 'log' && r.fileKind === 'error') continue;
      if (levelFilter !== 'all' && r.level !== levelFilter) continue;
      if (telemetryOnly && !rowHasTelemetry(r)) continue;
      if (q && !rowMatchesSearch(r, q)) continue;
      out.push(r);
    }

    if (sortKey !== 'id' || !sortAsc) {
      out.sort((a, b) => {
        const va = a[sortKey] ?? -Infinity;
        const vb = b[sortKey] ?? -Infinity;
        if (va === vb) return a.id - b.id;
        return sortAsc ? (va > vb ? 1 : -1) : va < vb ? 1 : -1;
      });
    }

    return out;
  }, [
    sourceRows,
    usingActiveFileRows,
    fileFilter,
    fileKindFilter,
    levelFilter,
    telemetryOnly,
    searchQuery,
    sortKey,
    sortAsc,
  ]);

  // Step 2: Once filteredRows reflects cleared filters, jump to the page containing pendingJump.rowId
  useEffect(() => {
    if (!pendingJump) return;
    const idx = filteredRows.findIndex((r) => r.id === pendingJump.rowId);
    if (idx < 0) return;

    const targetPage = Math.floor(idx / pageSize) + 1;
    setPage(targetPage);
    setPendingScrollRowId(pendingJump.rowId);
    setPendingJump(null);
  }, [pendingJump, filteredRows, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageSlice = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredRows.slice(start, start + pageSize);
  }, [filteredRows, safePage, pageSize]);

  // Step 3: Once the target <tr> is rendered in pageSlice, center it inside the table scroll box
  useEffect(() => {
    if (pendingScrollRowId === null) return;
    const scrollBox = tableScrollRef.current;
    if (!scrollBox) return;

    const rowEl = scrollBox.querySelector<HTMLTableRowElement>(
      `tr[data-row-id="${pendingScrollRowId}"]`,
    );
    if (!rowEl) return;

    const targetTop = rowEl.offsetTop - scrollBox.clientHeight / 2 + rowEl.clientHeight / 2;
    scrollBox.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
    setPendingScrollRowId(null);
  }, [pendingScrollRowId, pageSlice]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc(!sortAsc);
    } else {
      setSortKey(key);
      setSortAsc(key === 'id' || key === 'timestampMs');
    }
    setPage(1);
  };

  const handleRowClick = (row: SeccLogRow) => {
    setInspectedRow(row);
    onSelectRow?.(row);
  };

  const levelColor = (lvl: LogLevel) => {
    if (lvl === 'FATAL' || lvl === 'ERROR') return 'text-rose-700 font-semibold';
    if (lvl === 'WARN') return 'text-amber-700 font-semibold';
    if (lvl === 'DEBUG') return 'text-slate-400';
    return 'text-slate-700';
  };

  const targetRawFileId =
    fileFilter !== 'all' ? fileFilter : (selectedFileId ?? files[0]?.fileId ?? null);

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              변환된 로그 데이터프레임 (Structured DataFrame)
            </h2>
            <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
              {showLoadingPlaceholder ? (
                <>
                  {loadingFileName ?? '선택 파일'} 전체 로그 행 불러오는 중 ({loadingPercent}%)...
                </>
              ) : usingActiveFileRows ? (
                <>
                  필터 결과 {filteredRows.length.toLocaleString()}행 / 현재 파일 전체{' '}
                  {sourceRows.length.toLocaleString()}행 · 행 클릭 시 상단 통합 충전 프로필 위치
                  자동 표시
                </>
              ) : (
                <>
                  필터 결과 {filteredRows.length.toLocaleString()}행 / 전체 적재{' '}
                  {rows.length.toLocaleString()}행 · 행 클릭 시 상단 통합 충전 프로필 위치 자동 표시
                  {rowsTruncated
                    ? ' (전체 파일 보기 시 상위 250,000행 표시 · 개별 파일 선택 시 전체 행 자동 로드)'
                    : ''}
                </>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onOpenRawFile && targetRawFileId && (
              <button
                type="button"
                onClick={() =>
                  onOpenRawFile(
                    targetRawFileId,
                    inspectedRow && inspectedRow.fileId === targetRawFileId
                      ? inspectedRow.lineNumber
                      : null,
                  )
                }
                disabled={!canOpenRawFile}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-sky-800 bg-sky-50 hover:bg-sky-100 border border-sky-200 disabled:opacity-40 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                title="선택된 로그/에러 파일의 원본 텍스트 전체를 확인합니다"
              >
                <FileCode2 className="w-3.5 h-3.5" />
                원본 파일 보기
              </button>
            )}

            <button
              type="button"
              onClick={() => exportDataFrameToCsv(filteredRows, 'EVSIS_SECC_DataFrame')}
              disabled={filteredRows.length === 0 || showLoadingPlaceholder}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              필터 결과 CSV 저장
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-100">
          <select
            aria-label="파일 필터"
            value={fileFilter}
            onChange={(e) => {
              const val = e.target.value;
              setFileFilter(val);
              setPage(1);
              if (val !== 'all') {
                onSelectFile?.(val);
              }
            }}
            className="text-xs font-mono text-slate-700 bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1.5 focus:outline-none focus:border-sky-500 max-w-[240px]"
          >
            <option value="all">전체 파일 ({files.length})</option>
            {files.map((f) => (
              <option key={f.fileId} value={f.fileId}>
                {f.fileName}
              </option>
            ))}
          </select>

          <select
            aria-label="확장자 유형 필터"
            value={fileKindFilter}
            onChange={(e) => {
              setFileKindFilter(e.target.value as 'all' | 'log' | 'error');
              setPage(1);
            }}
            className="text-xs font-mono text-slate-700 bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1.5 focus:outline-none focus:border-sky-500"
          >
            <option value="all">모든 유형 (.log + .error)</option>
            <option value="log">.log 파일만</option>
            <option value="error">.error 파일만</option>
          </select>

          <select
            aria-label="로그 레벨 필터"
            value={levelFilter}
            onChange={(e) => {
              setLevelFilter(e.target.value as LogLevel | 'all');
              setPage(1);
            }}
            className="text-xs font-mono text-slate-700 bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1.5 focus:outline-none focus:border-sky-500"
          >
            <option value="all">모든 레벨</option>
            <option value="FATAL">FATAL</option>
            <option value="ERROR">ERROR</option>
            <option value="WARN">WARN</option>
            <option value="INFO">INFO</option>
            <option value="DEBUG">DEBUG</option>
          </select>

          <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-md cursor-pointer select-none">
            <input
              type="checkbox"
              checked={telemetryOnly}
              onChange={(e) => {
                setTelemetryOnly(e.target.checked);
                setPage(1);
              }}
              className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
            />
            계측값(SOC·V·A·CP·V2G) 포함 행만
          </label>

          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="메시지, V2G 단계, 모듈, 에러코드 검색..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:bg-white focus:border-sky-500"
            />
          </div>
        </div>
      </div>

      {/* DataFrame Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div
          ref={tableScrollRef}
          className="overflow-x-auto max-h-[460px] overflow-y-auto overscroll-contain scroll-pane relative"
        >
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 z-10 bg-slate-50 shadow-[inset_0_-1px_0_#e2e8f0]">
              <tr className="text-xs font-medium text-slate-600">
                <th className="py-2.5 px-3 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSort('id')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                  >
                    # <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-2.5 px-3 whitespace-nowrap">파일</th>
                <th className="py-2.5 px-3 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSort('timestampMs')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                  >
                    타임스탬프 <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-2.5 px-2.5 whitespace-nowrap">레벨</th>
                <th className="py-2.5 px-2.5 whitespace-nowrap">모듈</th>
                <th className="py-2.5 px-2.5 whitespace-nowrap">CP</th>
                <th className="py-2.5 px-2.5 whitespace-nowrap">V2G 단계</th>
                <th className="py-2.5 px-2.5 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSort('soc')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                  >
                    SOC(%) <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-2.5 px-2.5 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSort('voltage')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                  >
                    전압(V) <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-2.5 px-2.5 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSort('current')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                  >
                    전류(A) <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-2.5 px-2.5 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSort('powerKw')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                  >
                    전력(kW) <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-2.5 px-2.5 text-right whitespace-nowrap">온도(°C)</th>
                <th className="py-2.5 px-3 whitespace-nowrap">원본 메시지</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono text-xs tabular-nums">
              {showLoadingPlaceholder ? (
                <tr>
                  <td colSpan={13} className="py-14 text-center font-sans text-sm text-slate-600">
                    <div className="inline-flex flex-col items-center gap-2.5">
                      <div className="inline-flex items-center gap-2 font-medium text-slate-800">
                        <Loader2 className="w-4 h-4 animate-spin text-sky-600" />
                        <span>
                          {loadingFileName ?? '선택한 파일'}의 전체 데이터프레임 행을 불러오는
                          중입니다... ({loadingPercent}%)
                        </span>
                      </div>
                      <div className="w-56 h-1.5 bg-slate-200 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-sky-600 transition-all duration-150"
                          style={{ width: `${Math.max(4, loadingPercent)}%` }}
                        />
                      </div>
                    </div>
                  </td>
                </tr>
              ) : pageSlice.length === 0 ? (
                <tr>
                  <td colSpan={13} className="py-12 text-center font-sans text-sm text-slate-500">
                    조건에 일치하는 데이터프레임 행이 없습니다.
                  </td>
                </tr>
              ) : (
                pageSlice.map((r) => {
                  const isSelected = inspectedRow?.id === r.id;
                  return (
                    <tr
                      key={r.id}
                      data-row-id={r.id}
                      onClick={() => handleRowClick(r)}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-sky-100/90 ring-1 ring-inset ring-sky-400'
                          : r.level === 'ERROR' || r.level === 'FATAL'
                            ? 'bg-rose-50/40 hover:bg-rose-50/80'
                            : 'hover:bg-slate-50'
                      }`}
                    >
                      <td
                        className={`py-2 px-3 whitespace-nowrap ${
                          isSelected
                            ? 'text-sky-800 font-bold border-l-4 border-l-sky-600'
                            : 'text-slate-400'
                        }`}
                      >
                        <span className="inline-flex items-center gap-1">
                          {isSelected && <Crosshair className="w-3 h-3 text-sky-600 shrink-0" />}
                          {r.lineNumber}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-slate-700 max-w-[160px] truncate" title={r.fileName}>
                        {r.fileName}
                      </td>
                      <td className="py-2 px-3 text-slate-600 whitespace-nowrap">{r.timestampStr}</td>
                      <td className={`py-2 px-2.5 whitespace-nowrap ${levelColor(r.level)}`}>
                        {r.level}
                      </td>
                      <td className="py-2 px-2.5 text-slate-700 whitespace-nowrap">{r.module}</td>
                      <td className="py-2 px-2.5 text-slate-800 font-semibold whitespace-nowrap">
                        {r.cpState ?? '-'}
                      </td>
                      <td className="py-2 px-2.5 text-slate-700 whitespace-nowrap max-w-[140px] truncate">
                        {r.v2gState ?? '-'}
                      </td>
                      <td className="py-2 px-2.5 text-right text-sky-700 font-medium">
                        {r.soc !== null ? r.soc.toFixed(1) : '-'}
                      </td>
                      <td className="py-2 px-2.5 text-right text-slate-800">
                        {r.voltage !== null
                          ? r.voltage.toFixed(1)
                          : r.targetVoltage !== null
                            ? `${r.targetVoltage.toFixed(1)}`
                            : '-'}
                      </td>
                      <td className="py-2 px-2.5 text-right whitespace-nowrap">
                        {r.current !== null ? (
                          <span className="text-emerald-700 font-medium">{r.current.toFixed(1)}</span>
                        ) : r.targetCurrent !== null ? (
                          <span className="text-rose-700" title="요청/제한 전류 (TargetCurrent)">
                            {r.targetCurrent.toFixed(1)}
                            <span className="text-[10px] text-rose-500 ml-0.5">T</span>
                          </span>
                        ) : (
                          <span className="text-slate-400">-</span>
                        )}
                      </td>
                      <td className="py-2 px-2.5 text-right text-amber-700">
                        {r.powerKw !== null ? r.powerKw.toFixed(2) : '-'}
                      </td>
                      <td className="py-2 px-2.5 text-right text-slate-700">
                        {r.batteryTemp !== null ? r.batteryTemp.toFixed(1) : '-'}
                      </td>
                      <td className="py-2 px-3 text-slate-500 max-w-[340px] truncate">
                        {r.message}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
          <div className="flex items-center gap-2">
            <span>페이지당 행:</span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="bg-white border border-slate-300 rounded px-2 py-1 font-mono text-xs"
            >
              <option value={50}>50</option>
              <option value={100}>100</option>
              <option value={250}>250</option>
            </select>
          </div>

          <div className="flex items-center gap-3 font-mono tabular-nums">
            <span>
              Page {safePage.toLocaleString()} / {totalPages.toLocaleString()}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="p-1.5 rounded border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                aria-label="이전 페이지"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="p-1.5 rounded border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                aria-label="다음 페이지"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Row Inspector Panel */}
      {inspectedRow && (
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-100">
            <div className="text-xs font-mono text-slate-800 font-semibold">
              행 상세 검사 · {inspectedRow.fileName} (Line #{inspectedRow.lineNumber}) ·{' '}
              {inspectedRow.timestampStr}
            </div>
            <div className="flex items-center gap-2">
              {onOpenRawFile && canOpenRawFile && (
                <button
                  type="button"
                  onClick={() => onOpenRawFile(inspectedRow.fileId, inspectedRow.lineNumber)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded transition-colors cursor-pointer"
                >
                  <FileCode2 className="w-3.5 h-3.5" />
                  원본에서 이 위치 보기 (Line #{inspectedRow.lineNumber})
                </button>
              )}
              <button
                type="button"
                onClick={() => setInspectedRow(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label="닫기"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-6 gap-3 text-xs font-mono tabular-nums mb-3">
            <div>
              <span className="text-slate-400 block">레벨 / 모듈</span>
              <span className="text-slate-900">
                {inspectedRow.level} / {inspectedRow.module}
              </span>
            </div>
            <div>
              <span className="text-slate-400 block">CP / PWM</span>
              <span className="text-slate-900">
                {inspectedRow.cpState ?? '-'} /{' '}
                {inspectedRow.pwmDuty !== null ? `${inspectedRow.pwmDuty}%` : '-'}
              </span>
            </div>
            <div>
              <span className="text-slate-400 block">V2G / 응답코드</span>
              <span className="text-slate-900">
                {inspectedRow.v2gState ?? '-'} / {inspectedRow.responseCode ?? '-'}
              </span>
            </div>
            <div>
              <span className="text-slate-400 block">SOC / SOH</span>
              <span className="text-sky-700">
                {inspectedRow.soc ?? '-'}% / {inspectedRow.soh ?? '-'}%
              </span>
            </div>
            <div>
              <span className="text-slate-400 block">전압 / 전류 (요청)</span>
              <span className="text-slate-900">
                {inspectedRow.voltage ?? inspectedRow.targetVoltage ?? '-'}V /{' '}
                {inspectedRow.current ?? '-'}A
                {inspectedRow.targetCurrent !== null ? ` (T:${inspectedRow.targetCurrent}A)` : ''}
              </span>
            </div>
            <div>
              <span className="text-slate-400 block">전력 / 온도</span>
              <span className="text-slate-900">
                {inspectedRow.powerKw ?? '-'}kW / {inspectedRow.batteryTemp ?? '-'}°C
              </span>
            </div>
          </div>

          <div className="p-3 bg-slate-900 text-slate-100 rounded-md font-mono text-xs overflow-x-auto whitespace-pre-wrap break-all">
            {inspectedRow.message}
          </div>
        </div>
      )}
    </div>
  );
};
