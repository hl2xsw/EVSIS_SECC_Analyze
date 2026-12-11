import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Search,
  ChevronUp,
  ChevronDown,
  Download,
  Copy,
  Check,
  FileCode2,
  Loader2,
  CornerDownLeft,
} from 'lucide-react';
import { FileKind } from '../types/secc';

interface RawFileViewerModalProps {
  file: File;
  fileName: string;
  fileKind: FileKind;
  initialLineNumber?: number | null;
  onClose: () => void;
}

const ROW_HEIGHT = 22;
const OVERSCAN = 24;
const MAX_SEARCH_MATCHES = 5000;

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

export const RawFileViewerModal: React.FC<RawFileViewerModalProps> = ({
  file,
  fileName,
  fileKind,
  initialLineNumber,
  onClose,
}) => {
  const [lines, setLines] = useState<string[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(520);
  const [activeLine, setActiveLine] = useState<number | null>(initialLineNumber ?? null);
  const [jumpInput, setJumpInput] = useState(initialLineNumber ? String(initialLineNumber) : '');
  const [searchQuery, setSearchQuery] = useState('');
  const [matchCursor, setMatchCursor] = useState(0);
  const [copiedState, setCopiedState] = useState<'none' | 'line' | 'window'>('none');

  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // Close on Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  // Load raw text from the File handle
  useEffect(() => {
    let cancelled = false;
    setLines(null);
    setLoadError(null);

    const loadRaw = async () => {
      try {
        const text = await file.text();
        if (cancelled) return;
        const split = text.split(/\r\n|\n|\r/);
        setLines(split);
      } catch (err) {
        if (cancelled) return;
        setLoadError(
          err instanceof Error ? err.message : '원본 파일을 읽는 중 오류가 발생했습니다.',
        );
      }
    };

    void loadRaw();
    return () => {
      cancelled = true;
    };
  }, [file]);

  // Measure viewport height of virtualized scroll container
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const updateHeight = () => {
      if (el.clientHeight > 0) setViewportHeight(el.clientHeight);
    };
    updateHeight();
    const ro = new ResizeObserver(updateHeight);
    ro.observe(el);
    return () => ro.disconnect();
  }, [lines]);

  const scrollToLine = useCallback(
    (lineNum: number) => {
      if (!lines || lines.length === 0) return;
      const clamped = Math.max(1, Math.min(lines.length, lineNum));
      setActiveLine(clamped);
      setJumpInput(String(clamped));
      const el = scrollContainerRef.current;
      if (!el) return;
      const targetTop = Math.max(0, (clamped - 1) * ROW_HEIGHT - el.clientHeight / 2 + ROW_HEIGHT / 2);
      el.scrollTop = targetTop;
      setScrollTop(targetTop);
    },
    [lines],
  );

  // Auto-jump to initialLineNumber once raw lines finish loading
  useEffect(() => {
    if (!lines || !initialLineNumber) return;
    const timer = window.setTimeout(() => {
      scrollToLine(initialLineNumber);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [lines, initialLineNumber, scrollToLine]);

  // Search matching line numbers (1-indexed)
  const searchMatches = useMemo(() => {
    if (!lines) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const found: number[] = [];
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].toLowerCase().includes(q)) {
        found.push(i + 1);
        if (found.length >= MAX_SEARCH_MATCHES) break;
      }
    }
    return found;
  }, [lines, searchQuery]);

  // Jump to first match when search query changes
  useEffect(() => {
    if (searchMatches.length > 0) {
      setMatchCursor(0);
      scrollToLine(searchMatches[0]);
    } else {
      setMatchCursor(0);
    }
  }, [searchMatches, scrollToLine]);

  const handleStepMatch = (delta: 1 | -1) => {
    if (searchMatches.length === 0) return;
    const next = (matchCursor + delta + searchMatches.length) % searchMatches.length;
    setMatchCursor(next);
    scrollToLine(searchMatches[next]);
  };

  const handleJumpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const num = parseInt(jumpInput, 10);
    if (Number.isFinite(num)) {
      scrollToLine(num);
    }
  };

  const handleDownloadRaw = () => {
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleCopyText = async () => {
    if (!lines || lines.length === 0) return;
    try {
      if (activeLine && lines[activeLine - 1] !== undefined) {
        await navigator.clipboard.writeText(lines[activeLine - 1]);
        setCopiedState('line');
      } else {
        const start = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT));
        const end = Math.min(lines.length, start + 100);
        await navigator.clipboard.writeText(lines.slice(start, end).join('\n'));
        setCopiedState('window');
      }
      window.setTimeout(() => setCopiedState('none'), 1600);
    } catch {
      // Clipboard API unavailable in restricted iframe
    }
  };

  const totalLines = lines?.length ?? 0;
  const totalHeight = totalLines * ROW_HEIGHT;
  const startIndex = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const visibleCount = Math.ceil(viewportHeight / ROW_HEIGHT) + OVERSCAN * 2;
  const endIndex = Math.min(totalLines, startIndex + visibleCount);

  const visibleSlice = useMemo(() => {
    if (!lines) return [];
    const out: Array<{ lineNum: number; text: string }> = [];
    for (let i = startIndex; i < endIndex; i++) {
      out.push({ lineNum: i + 1, text: lines[i] });
    }
    return out;
  }, [lines, startIndex, endIndex]);

  const matchSet = useMemo(() => new Set(searchMatches), [searchMatches]);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`${fileName} 원본 파일 보기`}
    >
      <div
        className="w-full max-w-6xl h-[86vh] bg-white border border-slate-300 rounded-lg shadow-xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="shrink-0 px-5 py-3.5 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileCode2 className="w-4 h-4 text-sky-400 shrink-0" />
            <div className="min-w-0">
              <div className="font-mono text-sm font-semibold truncate">{fileName}</div>
              <div className="text-[11px] font-mono text-slate-400 tabular-nums">
                {fileKind === 'error' ? '.error 원본 로그' : '.log 원본 로그'} ·{' '}
                {formatFileSize(file.size)} ·{' '}
                {lines ? `${totalLines.toLocaleString()}줄` : '읽는 중...'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyText}
              disabled={!lines}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 rounded border border-slate-700 transition-colors cursor-pointer"
            >
              {copiedState !== 'none' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  {copiedState === 'line' ? '선택 줄 복사됨' : '화면 복사됨'}
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  {activeLine ? `Line #${activeLine} 복사` : '현재 구간 복사'}
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleDownloadRaw}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded border border-slate-700 transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              원본 저장
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-white rounded hover:bg-slate-800 transition-colors cursor-pointer"
              aria-label="닫기"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Search & Line-Jump Toolbar */}
        <div className="shrink-0 px-5 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
            <div className="relative flex-1 max-w-md">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleStepMatch(e.shiftKey ? -1 : 1);
                  }
                }}
                placeholder="원본 텍스트 검색 (Enter: 다음 일치, Shift+Enter: 이전)..."
                className="w-full pl-8 pr-3 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:border-sky-500"
              />
            </div>

            {searchQuery.trim() && (
              <div className="flex items-center gap-1.5 text-xs font-mono tabular-nums text-slate-600">
                <span>
                  {searchMatches.length === 0
                    ? '0건'
                    : `${matchCursor + 1} / ${searchMatches.length.toLocaleString()}${
                        searchMatches.length >= MAX_SEARCH_MATCHES ? '+' : ''
                      }`}
                </span>
                <button
                  type="button"
                  disabled={searchMatches.length === 0}
                  onClick={() => handleStepMatch(-1)}
                  className="p-1 rounded border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                  aria-label="이전 검색 결과"
                >
                  <ChevronUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={searchMatches.length === 0}
                  onClick={() => handleStepMatch(1)}
                  className="p-1 rounded border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                  aria-label="다음 검색 결과"
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          <form onSubmit={handleJumpSubmit} className="flex items-center gap-1.5 text-xs">
            <label htmlFor="raw-line-jump" className="text-slate-600 whitespace-nowrap">
              라인 이동:
            </label>
            <input
              id="raw-line-jump"
              type="number"
              min={1}
              max={totalLines || undefined}
              value={jumpInput}
              onChange={(e) => setJumpInput(e.target.value)}
              placeholder="Line #"
              className="w-24 px-2 py-1 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-md focus:outline-none focus:border-sky-500"
            />
            <button
              type="submit"
              disabled={!lines}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 disabled:bg-slate-300 rounded-md cursor-pointer"
            >
              이동
              <CornerDownLeft className="w-3 h-3" />
            </button>
          </form>
        </div>

        {/* Virtualized Raw Code Body */}
        <div className="flex-1 min-h-0 bg-slate-950 text-slate-100 relative">
          {loadError ? (
            <div className="h-full flex items-center justify-center p-8 text-sm text-rose-400">
              원본 파일을 열 수 없습니다: {loadError}
            </div>
          ) : !lines ? (
            <div className="h-full flex items-center justify-center gap-2.5 text-sm text-slate-300">
              <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
              원본 파일 읽는 중 ({formatFileSize(file.size)})...
            </div>
          ) : (
            <div
              ref={scrollContainerRef}
              onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
              className="h-full overflow-auto font-mono text-xs leading-[22px] scroll-pane"
            >
              <div
                className="relative min-w-max"
                style={{ height: `${totalHeight}px` }}
              >
                <div
                  className="absolute left-0 right-0 top-0"
                  style={{ transform: `translateY(${startIndex * ROW_HEIGHT}px)` }}
                >
                  {visibleSlice.map(({ lineNum, text }) => {
                    const isActive = activeLine === lineNum;
                    const isMatch = matchSet.has(lineNum);
                    return (
                      <div
                        key={lineNum}
                        onClick={() => {
                          setActiveLine(lineNum);
                          setJumpInput(String(lineNum));
                        }}
                        className={`flex items-stretch h-[22px] cursor-pointer select-text ${
                          isActive
                            ? 'bg-sky-900/75 text-white'
                            : isMatch
                              ? 'bg-amber-900/40 text-amber-100'
                              : 'hover:bg-slate-900/80 text-slate-200'
                        }`}
                      >
                        <span
                          className={`w-16 shrink-0 pr-3 pl-2 text-right select-none tabular-nums border-r ${
                            isActive
                              ? 'border-sky-400 text-sky-300 font-semibold bg-sky-950/80'
                              : 'border-slate-800 text-slate-500 bg-slate-950/60'
                          }`}
                        >
                          {lineNum}
                        </span>
                        <span className="pl-3 pr-6 whitespace-pre">{text}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
