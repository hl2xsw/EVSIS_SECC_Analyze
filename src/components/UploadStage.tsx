import React, { useRef, useState } from 'react';
import { FolderOpen, FileText, Upload, Play, AlertCircle } from 'lucide-react';

export interface UploadedFileEntry {
  file: File;
  relativePath: string;
}

interface UploadStageProps {
  onFilesSelected: (folderName: string, items: UploadedFileEntry[]) => void;
  onLoadSample: () => void;
  errorMessage: string | null;
}

async function traverseEntry(
  entry: FileSystemEntry,
  parentPath = '',
): Promise<UploadedFileEntry[]> {
  if (entry.isFile) {
    return new Promise((resolve) => {
      (entry as FileSystemFileEntry).file(
        (file) => {
          const rel = parentPath ? `${parentPath}/${file.name}` : file.name;
          resolve([{ file, relativePath: rel }]);
        },
        () => resolve([]),
      );
    });
  }

  if (entry.isDirectory) {
    const dirReader = (entry as FileSystemDirectoryEntry).createReader();
    const results: UploadedFileEntry[] = [];

    const readBatch = (): Promise<FileSystemEntry[]> =>
      new Promise((resolve) => {
        dirReader.readEntries(
          (entries) => resolve(entries),
          () => resolve([]),
        );
      });

    let batch = await readBatch();
    while (batch.length > 0) {
      for (const child of batch) {
        const subPath = parentPath ? `${parentPath}/${entry.name}` : entry.name;
        const nested = await traverseEntry(child, subPath);
        results.push(...nested);
      }
      batch = await readBatch();
    }
    return results;
  }

  return [];
}

export const UploadStage: React.FC<UploadStageProps> = ({
  onFilesSelected,
  onLoadSample,
  errorMessage,
}) => {
  const folderInputRef = useRef<HTMLInputElement>(null);
  const filesInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleFolderInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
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
    onFilesSelected(detectedFolder, items);
    e.target.value = '';
  };

  const handleFilesInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const items: UploadedFileEntry[] = [];
    for (let i = 0; i < fileList.length; i++) {
      const f = fileList[i];
      items.push({ file: f, relativePath: f.name });
    }
    onFilesSelected(`선택_파일_${items.length}건`, items);
    e.target.value = '';
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);

    const dataItems = e.dataTransfer.items;
    const collected: UploadedFileEntry[] = [];
    let folderName = '드래그_업로드_데이터';

    if (dataItems && dataItems.length > 0) {
      const entries: FileSystemEntry[] = [];
      for (let i = 0; i < dataItems.length; i++) {
        const entry = dataItems[i].webkitGetAsEntry?.();
        if (entry) {
          if (entries.length === 0 && entry.isDirectory) {
            folderName = entry.name;
          }
          entries.push(entry);
        }
      }

      if (entries.length > 0) {
        for (const entry of entries) {
          const nested = await traverseEntry(entry);
          collected.push(...nested);
        }
      }
    }

    if (collected.length === 0 && e.dataTransfer.files.length > 0) {
      for (let i = 0; i < e.dataTransfer.files.length; i++) {
        const f = e.dataTransfer.files[i];
        collected.push({ file: f, relativePath: f.name });
      }
    }

    if (collected.length > 0) {
      onFilesSelected(folderName, collected);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-6 py-12">
      {/* Hidden inputs for folder and multi-file selection */}
      <input
        ref={folderInputRef}
        type="file"
        multiple
        webkitdirectory=""
        className="hidden"
        onChange={handleFolderInputChange}
      />
      <input
        ref={filesInputRef}
        type="file"
        multiple
        accept=".log,.error,.err,.txt,.out,.csv,text/plain"
        className="hidden"
        onChange={handleFilesInputChange}
      />

      <div className="mb-8">
        <p className="text-xs font-mono text-sky-700 mb-2">
          EVSIS SECC v0.0.12 · AC 완속 ISO 15118-2 · VAS BatteryData
        </p>
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 text-balance mb-3">
          현장 SECC 로그 폴더 일괄 분석 및 충전 진단
        </h1>
        <p className="text-sm text-slate-600 max-w-2xl leading-relaxed">
          현장에서 수집된 충전기 로그 폴더를 업로드하면{' '}
          <span className="font-mono text-slate-800">.log</span> 파일과{' '}
          <span className="font-mono text-slate-800">*.error</span> 파일을 동일 엔진으로 비동기
          파싱하여 구조화된 데이터프레임 변환, 충전 프로필 그래프 시각화, 이상 징후 원인 분석,
          엑셀·PDF 보고서 자동 생성을 수행합니다.
        </p>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="mb-6 flex items-start gap-3 p-4 bg-rose-50 border border-rose-200 rounded-lg text-sm text-rose-800"
        >
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">로그 처리 오류</p>
            <p className="text-rose-700 mt-0.5">{errorMessage}</p>
          </div>
        </div>
      )}

      {/* Primary Drag-and-Drop & Action Surface */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`bg-white border rounded-lg p-10 transition-colors ${
          isDragging ? 'border-sky-500 bg-sky-50/40' : 'border-slate-200'
        }`}
      >
        <div className="flex flex-col items-center text-center max-w-xl mx-auto">
          <div className="w-12 h-12 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center mb-5">
            <Upload className="w-5 h-5 text-sky-700" />
          </div>
          <h2 className="text-lg font-semibold text-slate-900 mb-2">
            현장 데이터 폴더를 여기에 끌어다 놓거나 선택하세요
          </h2>
          <p className="text-xs text-slate-500 mb-7 leading-relaxed">
            지원 형식: <span className="font-mono text-slate-700">*.log</span> ·{' '}
            <span className="font-mono text-slate-700">*.error</span> ·{' '}
            <span className="font-mono text-slate-700">*.err</span> ·{' '}
            <span className="font-mono text-slate-700">*.txt</span> · 하위 디렉터리 자동 탐색 ·
            Web Worker 2MB 청크 비동기 스트리밍
          </p>

          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => folderInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-sky-700 hover:bg-sky-800 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FolderOpen className="w-4 h-4" />
              현장 데이터 폴더 업로드
            </button>

            <button
              type="button"
              onClick={() => filesInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileText className="w-4 h-4" />
              개별 .log / .error 파일 선택
            </button>

            <button
              type="button"
              onClick={onLoadSample}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-sky-800 bg-sky-50 border border-sky-200 hover:bg-sky-100 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="w-4 h-4" />
              샘플 현장 데이터 불러오기
            </button>
          </div>
        </div>
      </div>

      {/* Technical Specification Grid (Flat hairline dividers, no card-within-card) */}
      <div className="mt-10 pt-8 border-t border-slate-200 grid grid-cols-1 md:grid-cols-3 gap-8">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 mb-2">
            01. 통합 파싱 &amp; 데이터프레임 변환
          </h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            일반 <span className="font-mono">.log</span>와{' '}
            <span className="font-mono">*.error</span> 로그를 구분 없이 동일 스키마로 파싱하여
            타임스탬프, CP 상태, V2G 단계, SOC/SOH, 전압·전류·전력, 배터리 온도를 컬럼화합니다.
          </p>
        </div>

        <div>
          <h3 className="text-sm font-semibold text-slate-900 mb-2">
            02. 충전 프로필 &amp; 이상 징후 진단
          </h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            LTTB 다운샘플링으로 대용량 시계열을 60fps로 시각화하고 SLAC/TLS 실패, V2G 타임아웃,
            VAS 수신 공백, 과·저전압, 전류 Derating, CP/RCMU 차단의 원인을 자동 도출합니다.
          </p>
        </div>

        <div>
          <h3 className="text-sm font-semibold text-slate-900 mb-2">
            03. 엑셀(.xlsx) &amp; PDF 자동 보고서
          </h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            파일별 핵심 요약, 이상 징후 원인/권장 조치, 시계열 프로필 그래프, 전체 데이터프레임을
            다중 시트 엑셀 파일 및 한글 고해상도 PDF 보고서로 즉시 저장할 수 있습니다.
          </p>
        </div>
      </div>
    </div>
  );
};
