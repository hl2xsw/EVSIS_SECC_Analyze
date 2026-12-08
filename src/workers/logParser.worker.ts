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
} from '../utils/seccParser';

interface WorkerInputItem {
  file: File;
  relativePath: string;
}

interface WorkerRequest {
  type: 'PARSE_FILES';
  folderName: string;
  items: WorkerInputItem[];
}

type WorkerResponse =
  | { type: 'PROGRESS'; progress: WorkerProgress }
  | { type: 'COMPLETE'; dataset: AnalysisDataset }
  | { type: 'ERROR'; message: string };

const CHUNK_SIZE = 2 * 1024 * 1024; // 2MB streaming chunks for large-file memory safety
const MAX_DATAFRAME_ROWS = 250_000; // Guard browser heap for extreme multi-GB uploads while still summarizing 100% of lines

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  if (event.data.type !== 'PARSE_FILES') return;

  const startTime = performance.now();
  const { folderName, items } = event.data;

  try {
    // Filter supported .log, .error, .txt, etc.
    const validItems: Array<{ file: File; relativePath: string; fileKind: FileKind }> = [];
    for (const item of items) {
      const kind = classifyFileKind(item.file.name);
      if (kind !== null) {
        validItems.push({ ...item, fileKind: kind });
      }
    }

    if (validItems.length === 0) {
      const errResp: WorkerResponse = {
        type: 'ERROR',
        message: '분석 가능한 로그(.log, .error, .txt) 파일이 폴더 내에 없습니다.',
      };
      self.postMessage(errResp);
      return;
    }

    // Sort deterministically by path/name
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
    const postProgress = (
      phase: WorkerProgress['phase'],
      filesDone: number,
      currentFileName: string,
      force = false,
    ) => {
      const now = performance.now();
      if (!force && now - lastProgressPost < 80) return;
      lastProgressPost = now;
      const msg: WorkerResponse = {
        type: 'PROGRESS',
        progress: {
          phase,
          filesDone,
          totalFiles: validItems.length,
          bytesProcessed,
          totalBytes,
          linesParsed: totalLinesParsed,
          currentFileName,
          elapsedMs: Math.round(now - startTime),
        },
      };
      self.postMessage(msg);
    };

    postProgress('reading', 0, validItems[0].file.name, true);

    for (let fileIdx = 0; fileIdx < validItems.length; fileIdx++) {
      const { file, relativePath, fileKind } = validItems[fileIdx];
      const fileId = `F${String(fileIdx + 1).padStart(3, '0')}`;
      const fallbackDateMs = file.lastModified || Date.now();

      const fileRows: SeccLogRow[] = [];
      let detectedFirmware = 'v0.0.12';
      let lineNumber = 0;
      let lastTimestampMs = 0;

      // Stream file in 2MB chunks using TextDecoder to prevent OOM on large files
      const decoder = new TextDecoder('utf-8');
      let leftover = '';
      let offset = 0;

      while (offset < file.size) {
        const slice = file.slice(offset, offset + CHUNK_SIZE);
        const buf = await slice.arrayBuffer();
        const isLastChunk = offset + CHUNK_SIZE >= file.size;
        const text = decoder.decode(buf, { stream: !isLastChunk });
        offset += buf.byteLength;
        bytesProcessed += buf.byteLength;

        const combined = leftover + text;
        const lines = combined.split(/\r?\n/);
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

        postProgress('reading', fileIdx, file.name);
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

      postProgress('analyzing', fileIdx, file.name, true);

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

      // Append to global DataFrame up to heap-safe cap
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

      postProgress('downsampling', fileIdx + 1, file.name, true);
    }

    // Sort anomalies by severity (critical -> warning -> info) then timestamp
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

    postProgress('complete', validItems.length, '', true);
    const completeResp: WorkerResponse = { type: 'COMPLETE', dataset };
    self.postMessage(completeResp);
  } catch (err) {
    const errResp: WorkerResponse = {
      type: 'ERROR',
      message: err instanceof Error ? err.message : '로그 파싱 중 알 수 없는 오류가 발생했습니다.',
    };
    self.postMessage(errResp);
  }
};
