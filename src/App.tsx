/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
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
import { generateSampleSeccFolder } from './utils/sampleLogs';
import { exportAnalysisToExcel, exportAnalysisToPdf } from './utils/reportExporter';
import { processLogFilesBatch } from './utils/logBatchProcessor';
import LogParserWorker from './workers/logParser.worker?worker';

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

  const workerRef = useRef<Worker | null>(null);
  const abortRef = useRef<AbortController | null>(null);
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

  useEffect(() => {
    return () => terminateWorker();
  }, [terminateWorker]);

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
      setErrorMessage(null);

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
    [terminateWorker, runMainThreadFallback],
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
                    selectedFileId={selectedFileId ?? dataset.files[0]?.fileId ?? null}
                    onSelectFile={(id) => handleSelectFile(id)}
                    anomalies={dataset.anomalies}
                    focusTarget={profileFocus}
                    onSelectPoint={handleSelectChartPoint}
                    onClearFocus={() => setProfileFocus(null)}
                  />

                  <DataFrameExplorer
                    rows={dataset.rows}
                    files={dataset.files}
                    selectedFileId={selectedFileId ?? dataset.files[0]?.fileId ?? null}
                    rowsTruncated={dataset.rowsTruncated}
                    focusTarget={profileFocus}
                    onSelectRow={handleSelectDataFrameRow}
                    onSelectFile={(id) => handleSelectFile(id)}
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
    </div>
  );
}
