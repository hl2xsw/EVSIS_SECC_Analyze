import {
  AnalysisDataset,
  FileKind,
  FileSummaryReport,
  SeccAnomaly,
  SeccLogRow,
  WorkerProgress,
} from '../types/secc';
import {
  classifyFileKind,
  formatTimestamp,
  parseSeccLine,
  summarizeAndDiagnoseFile,
} from './seccParser';
import { clearExiDecoderCache } from './iso15118ExiDecoder';

export interface BatchInputItem {
  file: File;
  relativePath: string;
}

const CHUNK_SIZE = 2 * 1024 * 1024; // 2MB streaming chunks
const MAX_DATAFRAME_ROWS = 250_000;

export async function processLogFilesBatch(
  folderName: string,
  items: BatchInputItem[],
  onProgress: (progress: WorkerProgress) => void,
  options?: { yieldToMainThread?: boolean; signal?: AbortSignal },
): Promise<AnalysisDataset> {
  clearExiDecoderCache();
  const startTime = performance.now();
  const shouldYield = options?.yieldToMainThread ?? false;
  const signal = options?.signal;

  const validItems: Array<{ file: File; relativePath: string; fileKind: FileKind }> = [];
  for (const item of items) {
    const kind = classifyFileKind(item.file.name);
    if (kind !== null) {
      validItems.push({ ...item, fileKind: kind });
    }
  }

  if (validItems.length === 0) {
    throw new Error('분석 가능한 로그(.log, .error, .txt) 파일이 폴더 내에 없습니다.');
  }

  validItems.sort((a, b) => a.relativePath.localeCompare(b.relativePath));

  const totalBytes = validItems.reduce((acc, it) => acc + it.file.size, 0);
  let bytesProcessed = 0;
  let totalLinesParsed = 0;
  let globalRowId = 0;
  let rowsTruncated = false;

  const allSummaries: FileSummaryReport[] = [];
  const allAnomalies: SeccAnomaly[] = [];
  const globalRows: SeccLogRow[] = [];

  let lastProgressPost = 0;
  const emitProgress = (
    phase: WorkerProgress['phase'],
    filesDone: number,
    currentFileName: string,
    force = false,
  ) => {
    const now = performance.now();
    if (!force && now - lastProgressPost < 80) return;
    lastProgressPost = now;
    onProgress({
      phase,
      filesDone,
      totalFiles: validItems.length,
      bytesProcessed,
      totalBytes,
      linesParsed: totalLinesParsed,
      currentFileName,
      elapsedMs: Math.round(now - startTime),
    });
  };

  emitProgress('reading', 0, validItems[0].file.name, true);

  for (let fileIdx = 0; fileIdx < validItems.length; fileIdx++) {
    if (signal?.aborted) throw new Error('분석이 사용자에 의해 중단되었습니다.');

    const { file, relativePath, fileKind } = validItems[fileIdx];
    const fileId = `F${String(fileIdx + 1).padStart(3, '0')}`;
    const fallbackDateMs = file.lastModified || Date.now();

    const fileRows: SeccLogRow[] = [];
    let detectedFirmware = 'v0.0.12';
    let lineNumber = 0;
    let lastTimestampMs = 0;

    const decoder = new TextDecoder('utf-8');
    let leftover = '';
    let offset = 0;

    while (offset < file.size) {
      if (signal?.aborted) throw new Error('분석이 사용자에 의해 중단되었습니다.');

      const slice = file.slice(offset, offset + CHUNK_SIZE);
      const buf = await slice.arrayBuffer();
      const isLastChunk = offset + CHUNK_SIZE >= file.size;
      const text = decoder.decode(buf, { stream: !isLastChunk });
      offset += buf.byteLength;
      bytesProcessed += buf.byteLength;

      const combined = leftover + text;
      const lines = combined.split(/\r\n|\n|\r/);
      leftover = isLastChunk ? '' : (lines.pop() ?? '');

      for (let i = 0; i < lines.length; i++) {
        lineNumber++;
        totalLinesParsed++;
        const parsed = parseSeccLine(
          lines[i],
          lineNumber,
          ++globalRowId,
          fileId,
          file.name,
          fileKind,
          fallbackDateMs,
          lastTimestampMs,
        );
        if (parsed) {
          lastTimestampMs = parsed.row.timestampMs;
          if (parsed.detectedFirmware) {
            detectedFirmware = parsed.detectedFirmware;
          }
          fileRows.push(parsed.row);
        }
      }

      emitProgress('reading', fileIdx, file.name);
      if (shouldYield) {
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }

    if (leftover.trim()) {
      lineNumber++;
      totalLinesParsed++;
      const parsed = parseSeccLine(
        leftover,
        lineNumber,
        ++globalRowId,
        fileId,
        file.name,
        fileKind,
        fallbackDateMs,
        lastTimestampMs,
      );
      if (parsed) {
        if (parsed.detectedFirmware) detectedFirmware = parsed.detectedFirmware;
        fileRows.push(parsed.row);
      }
    }

    // Backfill leading header/banner lines that lacked a timestamp so file.lastModified doesn't skew log duration
    if (fileRows.length > 1) {
      let firstRealIdx = -1;
      for (let k = 0; k < Math.min(fileRows.length, 20); k++) {
        if (fileRows[k].timestampMs !== fallbackDateMs) {
          firstRealIdx = k;
          break;
        }
      }
      if (firstRealIdx > 0) {
        const anchorMs = fileRows[firstRealIdx].timestampMs;
        const anchorStr = fileRows[firstRealIdx].timestampStr;
        for (let k = 0; k < firstRealIdx; k++) {
          fileRows[k].timestampMs = anchorMs;
          fileRows[k].timestampStr = anchorStr;
        }
      }
    }

    emitProgress('analyzing', fileIdx, file.name, true);
    if (shouldYield) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }

    const { summary, anomalies } = summarizeAndDiagnoseFile(
      {
        fileId,
        fileName: file.name,
        relativePath,
        fileKind,
        fileSizeBytes: file.size,
        firmwareVersion: detectedFirmware,
        totalLines: lineNumber,
      },
      fileRows,
    );

    allSummaries.push(summary);
    allAnomalies.push(...anomalies);

    if (globalRows.length < MAX_DATAFRAME_ROWS) {
      const remaining = MAX_DATAFRAME_ROWS - globalRows.length;
      if (fileRows.length <= remaining) {
        for (let k = 0; k < fileRows.length; k++) {
          globalRows.push(fileRows[k]);
        }
      } else {
        for (let k = 0; k < remaining; k++) {
          globalRows.push(fileRows[k]);
        }
        rowsTruncated = true;
      }
    } else {
      rowsTruncated = true;
    }

    emitProgress('downsampling', fileIdx + 1, file.name, true);
  }

  const sevRank = { critical: 0, warning: 1, info: 2 };
  allAnomalies.sort((a, b) => {
    if (sevRank[a.severity] !== sevRank[b.severity]) {
      return sevRank[a.severity] - sevRank[b.severity];
    }
    return a.timestampMs - b.timestampMs;
  });

  const logFileCount = allSummaries.filter((f) => f.fileKind !== 'error').length;
  const errorFileCount = allSummaries.filter((f) => f.fileKind === 'error').length;
  const totalChargingDurationSec = allSummaries.reduce((acc, f) => acc + f.chargeDurationSec, 0);
  const totalEnergyKwh = Number(
    allSummaries.reduce((acc, f) => acc + (f.energyKwh ?? 0), 0).toFixed(3),
  );
  const validSocDeltas = allSummaries
    .map((f) => f.socDelta)
    .filter((v): v is number => v !== null && v > 0);
  const avgSocDelta =
    validSocDeltas.length > 0
      ? Number(
          (validSocDeltas.reduce((acc, v) => acc + v, 0) / validSocDeltas.length).toFixed(1),
        )
      : null;

  const dataset: AnalysisDataset = {
    folderName,
    analyzedAt: formatTimestamp(Date.now()),
    processingTimeMs: Math.round(performance.now() - startTime),
    totalFiles: allSummaries.length,
    logFileCount,
    errorFileCount,
    totalBytes,
    totalLines: totalLinesParsed,
    totalChargingDurationSec,
    totalEnergyKwh,
    avgSocDelta,
    files: allSummaries,
    rows: globalRows,
    anomalies: allAnomalies,
    rowsTruncated,
  };

  emitProgress('complete', validItems.length, '', true);
  return dataset;
}

export interface SingleFileParseMeta {
  fileId: string;
  fileKind: FileKind;
}

/**
 * On-demand streaming parser for a single uploaded File.
 * Used when a large folder exceeds MAX_DATAFRAME_ROWS so any of the N files
 * can still display 100% of its structured DataFrame rows without OOM.
 */
export async function parseSingleLogFileRows(
  file: File,
  meta: SingleFileParseMeta,
  onProgress?: (percent: number) => void,
  options?: { yieldToMainThread?: boolean; signal?: AbortSignal },
): Promise<SeccLogRow[]> {
  clearExiDecoderCache();
  const shouldYield = options?.yieldToMainThread ?? false;
  const signal = options?.signal;

  const fallbackDateMs = file.lastModified || Date.now();
  const fileNum = parseInt(meta.fileId.replace(/\D/g, ''), 10) || 1;
  const rowIdBase = fileNum * 10_000_000;

  const fileRows: SeccLogRow[] = [];
  let lineNumber = 0;
  let lastTimestampMs = 0;

  const decoder = new TextDecoder('utf-8');
  let leftover = '';
  let offset = 0;
  let lastProgressAt = 0;

  const emitPct = (force = false) => {
    if (!onProgress) return;
    const now = performance.now();
    if (!force && now - lastProgressAt < 60) return;
    lastProgressAt = now;
    const pct = file.size > 0 ? Math.min(100, Math.round((offset / file.size) * 100)) : 100;
    onProgress(pct);
  };

  emitPct(true);

  while (offset < file.size) {
    if (signal?.aborted) throw new Error('파일 로드가 취소되었습니다.');

    const slice = file.slice(offset, offset + CHUNK_SIZE);
    const buf = await slice.arrayBuffer();
    const isLastChunk = offset + CHUNK_SIZE >= file.size;
    const text = decoder.decode(buf, { stream: !isLastChunk });
    offset += buf.byteLength;

    const combined = leftover + text;
    const lines = combined.split(/\r\n|\n|\r/);
    leftover = isLastChunk ? '' : (lines.pop() ?? '');

    for (let i = 0; i < lines.length; i++) {
      lineNumber++;
      const parsed = parseSeccLine(
        lines[i],
        lineNumber,
        rowIdBase + lineNumber,
        meta.fileId,
        file.name,
        meta.fileKind,
        fallbackDateMs,
        lastTimestampMs,
      );
      if (parsed) {
        lastTimestampMs = parsed.row.timestampMs;
        fileRows.push(parsed.row);
      }
    }

    emitPct();
    if (shouldYield) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  if (leftover.trim()) {
    lineNumber++;
    const parsed = parseSeccLine(
      leftover,
      lineNumber,
      rowIdBase + lineNumber,
      meta.fileId,
      file.name,
      meta.fileKind,
      fallbackDateMs,
      lastTimestampMs,
    );
    if (parsed) {
      fileRows.push(parsed.row);
    }
  }

  // Backfill leading banner lines without timestamps so timestamps match batch summary
  if (fileRows.length > 1) {
    let firstRealIdx = -1;
    for (let k = 0; k < Math.min(fileRows.length, 20); k++) {
      if (fileRows[k].timestampMs !== fallbackDateMs) {
        firstRealIdx = k;
        break;
      }
    }
    if (firstRealIdx > 0) {
      const anchorMs = fileRows[firstRealIdx].timestampMs;
      const anchorStr = fileRows[firstRealIdx].timestampStr;
      for (let k = 0; k < firstRealIdx; k++) {
        fileRows[k].timestampMs = anchorMs;
        fileRows[k].timestampStr = anchorStr;
      }
    }
  }

  emitPct(true);
  return fileRows;
}

