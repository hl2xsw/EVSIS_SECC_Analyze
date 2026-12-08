import React from 'react';
import { Loader2 } from 'lucide-react';
import { WorkerProgress } from '../types/secc';

interface ProcessingOverlayProps {
  progress: WorkerProgress;
  onCancel: () => void;
}

const PHASE_LABELS: Record<WorkerProgress['phase'], string> = {
  reading: '2MB 비동기 청크 스트리밍 파싱 중...',
  analyzing: 'ISO 15118-2 / VAS 이상 징후 진단 중...',
  downsampling: 'LTTB 시계열 최적화 중...',
  complete: '분석 완료',
};

export const ProcessingOverlay: React.FC<ProcessingOverlayProps> = ({ progress, onCancel }) => {
  const pct =
    progress.totalBytes > 0
      ? Math.min(100, Math.round((progress.bytesProcessed / progress.totalBytes) * 100))
      : progress.totalFiles > 0
        ? Math.round((progress.filesDone / progress.totalFiles) * 100)
        : 0;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[1px] flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-6 shadow-lg">
        <div className="flex items-center gap-3 mb-4">
          <Loader2 className="w-5 h-5 text-sky-700 animate-spin shrink-0" />
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              현장 로그 비동기 분석 진행 중
            </h2>
            <p className="text-xs text-slate-500">{PHASE_LABELS[progress.phase]}</p>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden mb-3">
          <div
            className="h-full bg-sky-700 transition-all duration-150"
            style={{ width: `${pct}%` }}
          />
        </div>

        <div className="grid grid-cols-2 gap-y-2 text-xs font-mono tabular-nums text-slate-600 mb-4">
          <span>진행률</span>
          <span className="text-right font-semibold text-slate-900">{pct}%</span>

          <span>처리 파일</span>
          <span className="text-right">
            {progress.filesDone} / {progress.totalFiles}개
          </span>

          <span>파싱된 라인</span>
          <span className="text-right">{progress.linesParsed.toLocaleString()}행</span>

          <span>처리 용량</span>
          <span className="text-right">
            {(progress.bytesProcessed / (1024 * 1024)).toFixed(2)} /{' '}
            {(progress.totalBytes / (1024 * 1024)).toFixed(2)} MB
          </span>
        </div>

        {progress.currentFileName && (
          <div className="text-xs font-mono text-slate-500 bg-slate-50 border border-slate-200 rounded px-3 py-2 truncate mb-4">
            현재 파일: {progress.currentFileName}
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="button"
            onClick={onCancel}
            className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors cursor-pointer"
          >
            분석 중단
          </button>
        </div>
      </div>
    </div>
  );
};
