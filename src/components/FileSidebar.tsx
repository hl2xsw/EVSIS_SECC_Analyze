import React, { useMemo, useState } from 'react';
import { FileSpreadsheet, FileText, RotateCcw, Search } from 'lucide-react';
import { AnalysisDataset, FileSummaryReport } from '../types/secc';

interface FileSidebarProps {
  dataset: AnalysisDataset;
  selectedFileId: string | null;
  onSelectFile: (fileId: string | null) => void;
  onExportExcel: () => void;
  onExportPdf: () => void;
  onResetWorkspace: () => void;
}

export const FileSidebar: React.FC<FileSidebarProps> = ({
  dataset,
  selectedFileId,
  onSelectFile,
  onExportExcel,
  onExportPdf,
  onResetWorkspace,
}) => {
  const [filterKind, setFilterKind] = useState<'all' | 'log' | 'error' | 'anomaly'>('all');
  const [query, setQuery] = useState('');

  const filteredFiles = useMemo(() => {
    const q = query.trim().toLowerCase();
    return dataset.files.filter((f) => {
      if (filterKind === 'log' && f.fileKind === 'error') return false;
      if (filterKind === 'error' && f.fileKind !== 'error') return false;
      if (filterKind === 'anomaly' && f.anomalyCount === 0) return false;
      if (q && !f.fileName.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [dataset.files, filterKind, query]);

  const statusIndicator = (status: FileSummaryReport['healthStatus']) => {
    if (status === 'critical') return { text: '✖ 이상', cls: 'text-rose-700' };
    if (status === 'warning') return { text: '▲ 주의', cls: 'text-amber-700' };
    return { text: '● 정상', cls: 'text-emerald-700' };
  };

  return (
    <aside className="w-full md:w-64 lg:w-72 shrink-0 bg-white border-b md:border-b-0 md:border-r border-slate-200 flex flex-col max-h-[38vh] md:max-h-none md:h-full min-h-0 overflow-hidden">
      {/* Folder Summary Header */}
      <div className="p-4 border-b border-slate-200 shrink-0">
        <div className="text-xs text-slate-500 mb-0.5">업로드된 현장 데이터</div>
        <div
          className="text-sm font-semibold font-mono text-slate-900 truncate"
          title={dataset.folderName}
        >
          {dataset.folderName}
        </div>
        <div className="text-xs font-mono tabular-nums text-slate-500 mt-1">
          총 {dataset.totalFiles}개 (.log {dataset.logFileCount} · .error {dataset.errorFileCount})
        </div>
      </div>

      {/* Filter & Search */}
      <div className="p-3 border-b border-slate-200 space-y-2.5 shrink-0">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="파일명 검색..."
            className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:bg-white focus:border-sky-500"
          />
        </div>

        <div className="grid grid-cols-4 gap-1 p-1 bg-slate-100 rounded-md text-xs">
          {(
            [
              { id: 'all', label: '전체' },
              { id: 'log', label: '.log' },
              { id: 'error', label: '.error' },
              { id: 'anomaly', label: '이상' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterKind(tab.id)}
              className={`py-1 font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                filterKind === tab.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Independent Scrollable File List */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain scroll-pane divide-y divide-slate-100">
        <button
          type="button"
          onClick={() => onSelectFile(null)}
          className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
            selectedFileId === null ? 'bg-sky-50 text-sky-900' : 'hover:bg-slate-50 text-slate-800'
          }`}
        >
          <div className="text-xs font-semibold">전체 파일 통합 보기</div>
          <div className="text-xs font-mono tabular-nums text-slate-500 mt-0.5">
            {dataset.totalLines.toLocaleString()}행 · {dataset.totalEnergyKwh.toFixed(2)} kWh
          </div>
        </button>

        {filteredFiles.map((f) => {
          const st = statusIndicator(f.healthStatus);
          const active = selectedFileId === f.fileId;
          return (
            <button
              key={f.fileId}
              type="button"
              onClick={() => onSelectFile(f.fileId)}
              className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
                active ? 'bg-sky-50' : 'hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`text-xs font-mono font-medium truncate ${
                    active ? 'text-sky-900' : 'text-slate-900'
                  }`}
                  title={f.fileName}
                >
                  {f.fileName}
                </span>
                <span className={`text-xs font-semibold shrink-0 whitespace-nowrap ${st.cls}`}>
                  {st.text}
                </span>
              </div>

              <div className="text-xs font-mono tabular-nums text-slate-500 mt-1 flex items-center justify-between gap-2">
                <span>
                  {f.fileKind === 'error' ? '.error' : '.log'} ·{' '}
                  {f.socDelta !== null ? `Δ+${f.socDelta}%` : 'SOC -'}
                </span>
                <span>
                  {f.energyKwh !== null ? `${f.energyKwh.toFixed(1)}kWh` : '-'}
                </span>
              </div>
            </button>
          );
        })}

        {filteredFiles.length === 0 && (
          <div className="p-6 text-center text-xs text-slate-400">일치하는 파일이 없습니다.</div>
        )}
      </div>

      {/* Bottom Report Actions */}
      <div className="p-4 border-t border-slate-200 bg-slate-50/70 space-y-2 shrink-0">
        <button
          type="button"
          onClick={onExportExcel}
          className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-emerald-800 bg-white border border-slate-300 hover:bg-emerald-50 rounded-md transition-colors whitespace-nowrap cursor-pointer"
        >
          <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
          엑셀(.xlsx) 보고서 저장
        </button>

        <button
          type="button"
          onClick={onExportPdf}
          className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-white bg-sky-700 hover:bg-sky-800 rounded-md transition-colors whitespace-nowrap cursor-pointer"
        >
          <FileText className="w-3.5 h-3.5" />
          PDF 보고서 저장
        </button>

        <button
          type="button"
          onClick={onResetWorkspace}
          className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors whitespace-nowrap cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          새 폴더 분석 화면으로
        </button>
      </div>
    </aside>
  );
};
