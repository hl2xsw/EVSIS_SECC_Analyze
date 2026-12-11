/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FolderOpen } from 'lucide-react';
import {
  ActiveView,
  AnalysisDataset,
  FileSummaryReport,
  ProfileFocusTarget,
  SeccAnomaly,
  SeccLogRow,
  TelemetryPoint,
  WorkerProgress,
} from './types/secc';
import { UploadStage, UploadedFileEntry } from './components/UploadStage';
import { FileSidebar } from './components/FileSidebar';
import { OverviewDashboard } from './components/OverviewDashboard';
import { ChargingProfileCharts } from './components/ChargingProfileCharts';
import { AnomalyPanel } from './components/AnomalyPanel';
import { DataFrameExplorer } from './components/DataFrameExplorer';
import { FileSummaryReports } from './components/FileSummaryReports';
import { ProcessingOverlay } from './components/ProcessingOverlay';
import { RawFileViewerModal } from './components/RawFileViewerModal';
import { generateSampleSeccFolder } from './utils/sampleLogs';
import { exportAnalysisToExcel, exportAnalysisToPdf } from './utils/reportExporter';
import { parseSingleLogFileRows, processLogFilesBatch } from './utils/logBatchProcessor';
import LogParserWorker from './workers/logParser.worker?worker';

const MAX_CACHED_ON_DEMAND_FILES = 6;

const NAV_ITEMS: Array<{ id: ActiveView; label: string }> = [
  { id: 'overview', label: '개요' },
  { id: 'profile', label: '충전 프로필 · 로그' },
  { id: 'anomalies', label: '이상 진단' },
  { id: 'reports', label: '파일 리포트' },
];

export default function App() {
  const [dataset, setDataset] = useState<AnalysisDataset | null>(null);
  const [activeView, setActiveView] = useState<ActiveView>('overview');
  const [selectedFileId, setSelectedFileId] = useState<string | null>(null);
  const [profileFocus, setProfileFocus] = useState<ProfileFocusTarget | null>(null);
  const [progress, setProgress] = useState<WorkerProgress | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // On-demand single-file DataFrame cache (LRU) & loading state for large multi-file folders
  const [onDemandRowsMap, setOnDemandRowsMap] = useState<Record<string, SeccLogRow[]>>({});
  const [loadingFileRows, setLoadingFileRows] = useState<{
    fileId: string;
    fileName: string;
    percent: number;
  } | null>(null);
  const [rawViewerState, setRawViewerState] = useState<{
    fileId: string;
    lineNumber?: number | null;
  } | null>(null);

  const workerRef = useRef<Worker | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const singleFileWorkerRef = useRef<Worker | null>(null);
  const singleFileAbortRef = useRef<AbortController | null>(null);
  const singleFileReqIdRef = useRef(0);
  const rawFilesByPathRef = useRef<Map<string, File>>(new Map());
  const onDemandOrderRef = useRef<string[]>([]);
  const headerFolderInputRef = useRef<HTMLInputElement>(null);
  const mainScrollRef = useRef<HTMLElement>(null);
  const focusNonceRef = useRef(0);

  useEffect(() => {
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTo({ top: 0 });
    }
  }, [activeView]);

  const terminateWorker = useCallback(() => {
    if (workerRef.current) {
      workerRef.current.terminate();
      workerRef.current = null;
    }
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
  }, []);

  const cancelSingleFileLoad = useCallback(() => {
    if (singleFileWorkerRef.current) {
      singleFileWorkerRef.current.terminate();
      singleFileWorkerRef.current = null;
    }
    if (singleFileAbortRef.current) {
      singleFileAbortRef.current.abort();
      singleFileAbortRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      terminateWorker();
      cancelSingleFileLoad();
    };
  }, [terminateWorker, cancelSingleFileLoad]);

  // Map each parsed fileId back to its disk-backed File handle
  const fileHandleMap = useMemo(() => {
    const map = new Map<string, File>();
    if (!dataset) return map;
    for (const f of dataset.files) {
      const handle = rawFilesByPathRef.current.get(f.relativePath);
      if (handle) map.set(f.fileId, handle);
    }
    return map;
  }, [dataset]);

  // Pre-count how many rows dataset.rows already stores per fileId
  const datasetRowCountByFileId = useMemo(() => {
    const counts: Record<string, number> = {};
    if (!dataset) return counts;
    for (let i = 0; i < dataset.rows.length; i++) {
      const fid = dataset.rows[i].fileId;
      counts[fid] = (counts[fid] ?? 0) + 1;
    }
    return counts;
  }, [dataset]);

  const activeProfileFileId = useMemo(() => {
    if (!dataset) return null;
    return selectedFileId ?? dataset.files[0]?.fileId ?? null;
  }, [dataset, selectedFileId]);

  const storeOnDemandRows = useCallback((fileId: string, rows: SeccLogRow[]) => {
    const order = onDemandOrderRef.current.filter((id) => id !== fileId);
    order.push(fileId);
    const evicted: string[] = [];
    while (order.length > MAX_CACHED_ON_DEMAND_FILES) {
      const oldest = order.shift();
      if (oldest) evicted.push(oldest);
    }
    onDemandOrderRef.current = order;

    setOnDemandRowsMap((prev) => {
      const next = { ...prev, [fileId]: rows };
      for (const id of evicted) {
        delete next[id];
      }
      return next;
    });
  }, []);

  // Automatically load full DataFrame rows on demand when viewing a file excluded/truncated by the 250k global cap
  useEffect(() => {
    if (!dataset || activeView !== 'profile' || !activeProfileFileId) {
      cancelSingleFileLoad();
      setLoadingFileRows(null);
      return;
    }

    const summary = dataset.files.find((f) => f.fileId === activeProfileFileId);
    if (!summary || summary.parsedRows === 0) {
      setLoadingFileRows(null);
      return;
    }

    // Already cached on demand or already complete in dataset.rows
    if (onDemandRowsMap[activeProfileFileId]) {
      setLoadingFileRows(null);
      return;
    }
    const existingCount = datasetRowCountByFileId[activeProfileFileId] ?? 0;
    if (existingCount >= summary.parsedRows) {
      setLoadingFileRows(null);
      return;
    }

    const fileHandle = fileHandleMap.get(activeProfileFileId);
    if (!fileHandle) {
      setLoadingFileRows(null);
      return;
    }

    cancelSingleFileLoad();
    const requestId = ++singleFileReqIdRef.current;
    setLoadingFileRows({
      fileId: activeProfileFileId,
      fileName: summary.fileName,
      percent: 0,
    });

    const runFallback = async () => {
      const controller = new AbortController();
      singleFileAbortRef.current = controller;
      try {
        const parsedRows = await parseSingleLogFileRows(
          fileHandle,
          { fileId: activeProfileFileId, fileKind: summary.fileKind },
          (percent) => {
            if (singleFileReqIdRef.current === requestId) {
              setLoadingFileRows({
                fileId: activeProfileFileId,
                fileName: summary.fileName,
                percent,
              });
            }
          },
          { yieldToMainThread: true, signal: controller.signal },
        );
        if (singleFileReqIdRef.current === requestId) {
          storeOnDemandRows(activeProfileFileId, parsedRows);
          setLoadingFileRows(null);
        }
      } catch {
        if (singleFileReqIdRef.current === requestId) {
          setLoadingFileRows(null);
        }
      } finally {
        if (singleFileAbortRef.current === controller) {
          singleFileAbortRef.current = null;
        }
      }
    };

    try {
      const worker = new LogParserWorker();
      singleFileWorkerRef.current = worker;

      worker.onmessage = (
        event: MessageEvent<
          | { type: 'SINGLE_PROGRESS'; requestId: number; fileId: string; percent: number }
          | { type: 'SINGLE_COMPLETE'; requestId: number; fileId: string; rows: SeccLogRow[] }
          | { type: 'SINGLE_ERROR'; requestId: number; fileId: string; message: string }
        >,
      ) => {
        const msg = event.data;
        if (msg.requestId !== singleFileReqIdRef.current) return;

        if (msg.type === 'SINGLE_PROGRESS') {
          setLoadingFileRows({
            fileId: msg.fileId,
            fileName: summary.fileName,
            percent: msg.percent,
          });
        } else if (msg.type === 'SINGLE_COMPLETE') {
          storeOnDemandRows(msg.fileId, msg.rows);
          setLoadingFileRows(null);
          cancelSingleFileLoad();
        } else if (msg.type === 'SINGLE_ERROR') {
          setLoadingFileRows(null);
          cancelSingleFileLoad();
        }
      };

      worker.onerror = () => {
        if (singleFileReqIdRef.current !== requestId) return;
        cancelSingleFileLoad();
        void runFallback();
      };

      worker.postMessage({
        type: 'PARSE_SINGLE_FILE',
        requestId,
        file: fileHandle,
        fileId: activeProfileFileId,
        fileKind: summary.fileKind,
      });
    } catch {
      void runFallback();
    }

    return () => {
      cancelSingleFileLoad();
    };
  }, [
    dataset,
    activeView,
    activeProfileFileId,
    onDemandRowsMap,
    datasetRowCountByFileId,
    fileHandleMap,
    cancelSingleFileLoad,
    storeOnDemandRows,
  ]);

  const runMainThreadFallback = useCallback(
    async (folderName: string, items: UploadedFileEntry[]) => {
      const controller = new AbortController();
      abortRef.current = controller;
      try {
        const parsed = await processLogFilesBatch(
          folderName,
          items,
          (p) => setProgress(p),
          { yieldToMainThread: true, signal: controller.signal },
        );
        setDataset(parsed);
        setSelectedFileId(null);
        setProfileFocus(null);
        setActiveView('overview');
        setProgress(null);
      } catch (err) {
        if (!controller.signal.aborted) {
          setErrorMessage(
            err instanceof Error ? err.message : '로그 분석 중 오류가 발생했습니다.',
          );
        }
        setProgress(null);
      } finally {
        abortRef.current = null;
      }
    },
    [],
  );

  const runAsyncLogAnalysis = useCallback(
    (folderName: string, items: UploadedFileEntry[]) => {
      terminateWorker();
      cancelSingleFileLoad();
      setErrorMessage(null);
      setOnDemandRowsMap({});
      onDemandOrderRef.current = [];
      setLoadingFileRows(null);
      setRawViewerState(null);

      // Keep disk-backed File handles so any file can be inspected on demand (DataFrame & raw view)
      const pathMap = new Map<string, File>();
      for (const it of items) {
        pathMap.set(it.relativePath, it.file);
      }
      rawFilesByPathRef.current = pathMap;

      setProgress({
        phase: 'reading',
        filesDone: 0,
        totalFiles: items.length,
        bytesProcessed: 0,
        totalBytes: items.reduce((acc, it) => acc + it.file.size, 0),
        linesParsed: 0,
        currentFileName: items[0]?.file.name ?? '',
        elapsedMs: 0,
      });

      try {
        const worker = new LogParserWorker();
        workerRef.current = worker;

        worker.onmessage = (
          event: MessageEvent<
            | { type: 'PROGRESS'; progress: WorkerProgress }
            | { type: 'COMPLETE'; dataset: AnalysisDataset }
            | { type: 'ERROR'; message: string }
          >,
        ) => {
          const msg = event.data;
          if (msg.type === 'PROGRESS') {
            setProgress(msg.progress);
          } else if (msg.type === 'COMPLETE') {
            setDataset(msg.dataset);
            setSelectedFileId(null);
            setProfileFocus(null);
            setActiveView('overview');
            setProgress(null);
            terminateWorker();
          } else if (msg.type === 'ERROR') {
            setErrorMessage(msg.message);
            setProgress(null);
            terminateWorker();
          }
        };

        worker.onerror = () => {
          // Automatically fall back to async chunked main-thread parsing (e.g. strict CSP or file://)
          terminateWorker();
          void runMainThreadFallback(folderName, items);
        };

        worker.postMessage({
          type: 'PARSE_FILES',
          folderName,
          items,
        });
      } catch {
        void runMainThreadFallback(folderName, items);
      }
    },
    [terminateWorker, cancelSingleFileLoad, runMainThreadFallback],
  );

  const handleLoadSample = useCallback(() => {
    const sample = generateSampleSeccFolder();
    runAsyncLogAnalysis(sample.folderName, sample.items);
  }, [runAsyncLogAnalysis]);

  const handleHeaderFolderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const items: UploadedFileEntry[] = [];
    let detectedFolder = '현장_로그_폴더';
    for (let i = 0; i < fileList.length; i++) {
      const f = fileList[i];
      const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
      if (i === 0 && rel.includes('/')) {
        detectedFolder = rel.split('/')[0];
      }
      items.push({ file: f, relativePath: rel });
    }
    runAsyncLogAnalysis(detectedFolder, items);
    e.target.value = '';
  };

  const handleCancelProcessing = () => {
    terminateWorker();
    setProgress(null);
  };

  const handleSelectFile = useCallback((fileId: string | null) => {
    setSelectedFileId(fileId);
    setProfileFocus((prev) => (prev && fileId && prev.fileId !== fileId ? null : prev));
  }, []);

  const handleNavigate = (view: ActiveView, fileId?: string) => {
    if (fileId) {
      setSelectedFileId(fileId);
      setProfileFocus((prev) => (prev && prev.fileId !== fileId ? null : prev));
    }
    setActiveView(view);
  };

  const handleSelectChartPoint = useCallback((fileId: string, point: TelemetryPoint) => {
    focusNonceRef.current += 1;
    setProfileFocus({
      fileId,
      timestampMs: point.timestampMs,
      pointIdx: point.pointIdx,
      label: point.anomalyLabel ?? point.v2gState ?? undefined,
      source: 'chart',
      nonce: focusNonceRef.current,
    });
  }, []);

  const handleSelectDataFrameRow = useCallback((row: SeccLogRow) => {
    setSelectedFileId((prev) => (prev === row.fileId ? prev : row.fileId));
    focusNonceRef.current += 1;
    setProfileFocus({
      fileId: row.fileId,
      timestampMs: row.timestampMs,
      lineNumber: row.lineNumber,
      rowId: row.id,
      label: row.v2gState ?? row.module,
      source: 'dataframe',
      nonce: focusNonceRef.current,
    });
  }, []);

  const handleJumpToAnomalyProfile = useCallback((anomaly: SeccAnomaly) => {
    setSelectedFileId(anomaly.fileId);
    focusNonceRef.current += 1;
    setProfileFocus({
      fileId: anomaly.fileId,
      timestampMs: anomaly.timestampMs,
      lineNumber: anomaly.lineNumber,
      label: `${anomaly.title} (${anomaly.code})`,
      severity: anomaly.severity,
      source: 'anomaly',
      nonce: focusNonceRef.current,
    });
    setActiveView('profile');
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  const handleExportExcel = () => {
    if (!dataset) return;
    exportAnalysisToExcel(dataset);
  };

  const handleExportPdf = (targetFile?: FileSummaryReport | null) => {
    if (!dataset) return;
    const focused =
      targetFile !== undefined
        ? targetFile
        : selectedFileId
          ? dataset.files.find((f) => f.fileId === selectedFileId) ?? null
          : null;
    exportAnalysisToPdf(dataset, focused);
  };

  return (
    <div
      className={
        dataset
          ? 'h-screen overflow-hidden flex flex-col bg-slate-50 text-slate-900'
          : 'min-h-screen flex flex-col bg-slate-50 text-slate-900'
      }
    >
      {/* Hidden folder uploader for Top Bar CTA */}
      <input
        ref={headerFolderInputRef}
        type="file"
        multiple
        webkitdirectory=""
        className="hidden"
        onChange={handleHeaderFolderChange}
      />

      {/* Top Bar Contract: Strict 3-zone single row */}
      <header className="shrink-0 z-30 h-14 bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-8">
        {/* Zone 1: Single text element wordmark */}
        <button
          type="button"
          onClick={() => setActiveView('overview')}
          className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
        >
          EVSIS SECC Analyzer
        </button>

        {/* Zone 2: 5 concise single-line navigation links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
          {NAV_ITEMS.map((item) => {
            const isActive = dataset !== null && activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                disabled={!dataset}
                onClick={() => setActiveView(item.id)}
                className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  !dataset
                    ? 'border-transparent text-slate-300 cursor-not-allowed'
                    : isActive
                      ? 'border-sky-700 text-sky-800 cursor-pointer'
                      : 'border-transparent text-slate-600 hover:text-slate-900 cursor-pointer'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 primary CTA button */}
        <button
          type="button"
          onClick={() => headerFolderInputRef.current?.click()}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-sky-700 hover:bg-sky-800 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <FolderOpen className="w-3.5 h-3.5" />
          폴더 업로드
        </button>
      </header>

      {/* Mobile Navigation Strip when dataset loaded */}
      {dataset && (
        <div className="shrink-0 md:hidden bg-white border-b border-slate-200 px-4 py-2 flex items-center gap-2 overflow-x-auto">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveView(item.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                activeView === item.id
                  ? 'bg-sky-700 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}

      {/* Main Content */}
      {!dataset ? (
        <main className="flex-1">
          <UploadStage
            onFilesSelected={runAsyncLogAnalysis}
            onLoadSample={handleLoadSample}
            errorMessage={errorMessage}
          />
        </main>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
          <FileSidebar
            dataset={dataset}
            selectedFileId={selectedFileId}
            onSelectFile={handleSelectFile}
            onExportExcel={handleExportExcel}
            onExportPdf={() => handleExportPdf()}
            onResetWorkspace={() => {
              cancelSingleFileLoad();
              rawFilesByPathRef.current.clear();
              onDemandOrderRef.current = [];
              setOnDemandRowsMap({});
              setLoadingFileRows(null);
              setRawViewerState(null);
              setDataset(null);
              setSelectedFileId(null);
              setProfileFocus(null);
              setErrorMessage(null);
            }}
          />

          <main
            ref={mainScrollRef}
            className="flex-1 min-w-0 min-h-0 h-full overflow-y-auto overscroll-contain scroll-pane p-6"
          >
            <div className="max-w-[1360px] mx-auto pb-8">
              {activeView === 'overview' && (
                <OverviewDashboard
                  dataset={dataset}
                  selectedFileId={selectedFileId}
                  onSelectFile={handleSelectFile}
                  onNavigate={handleNavigate}
                  onJumpToAnomaly={handleJumpToAnomalyProfile}
                  onExportExcel={handleExportExcel}
                  onExportPdf={() => handleExportPdf()}
                />
              )}

              {activeView === 'profile' && (
                <div className="space-y-6">
                  <ChargingProfileCharts
                    files={dataset.files}
                    selectedFileId={activeProfileFileId}
                    onSelectFile={(id) => handleSelectFile(id)}
                    anomalies={dataset.anomalies}
                    focusTarget={profileFocus}
                    onSelectPoint={handleSelectChartPoint}
                    onClearFocus={() => setProfileFocus(null)}
                  />

                  <DataFrameExplorer
                    rows={dataset.rows}
                    files={dataset.files}
                    selectedFileId={activeProfileFileId}
                    rowsTruncated={dataset.rowsTruncated}
                    focusTarget={profileFocus}
                    onSelectRow={handleSelectDataFrameRow}
                    onSelectFile={(id) => handleSelectFile(id)}
                    activeFileRows={
                      activeProfileFileId ? (onDemandRowsMap[activeProfileFileId] ?? null) : null
                    }
                    isLoadingActiveFile={
                      loadingFileRows !== null && loadingFileRows.fileId === activeProfileFileId
                    }
                    loadingPercent={loadingFileRows?.percent ?? 0}
                    loadingFileName={loadingFileRows?.fileName}
                    canOpenRawFile={
                      activeProfileFileId !== null && fileHandleMap.has(activeProfileFileId)
                    }
                    onOpenRawFile={(fileId, lineNumber) =>
                      setRawViewerState({ fileId, lineNumber: lineNumber ?? null })
                    }
                  />
                </div>
              )}

              {activeView === 'anomalies' && (
                <AnomalyPanel
                  anomalies={dataset.anomalies}
                  selectedFileId={selectedFileId}
                  onJumpToProfile={handleJumpToAnomalyProfile}
                />
              )}

              {activeView === 'reports' && (
                <FileSummaryReports
                  dataset={dataset}
                  onSelectProfile={(fileId) => handleNavigate('profile', fileId)}
                  onExportExcel={handleExportExcel}
                  onExportPdf={(f) => handleExportPdf(f)}
                />
              )}
            </div>
          </main>
        </div>
      )}

      {progress && (
        <ProcessingOverlay progress={progress} onCancel={handleCancelProcessing} />
      )}

      {rawViewerState &&
        dataset &&
        (() => {
          const rawFile = fileHandleMap.get(rawViewerState.fileId);
          const rawMeta = dataset.files.find((f) => f.fileId === rawViewerState.fileId);
          if (!rawFile || !rawMeta) return null;
          return (
            <RawFileViewerModal
              file={rawFile}
              fileName={rawMeta.fileName}
              fileKind={rawMeta.fileKind}
              initialLineNumber={rawViewerState.lineNumber}
              onClose={() => setRawViewerState(null)}
            />
          );
        })()}
    </div>
  );
}
