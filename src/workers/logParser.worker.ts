import { AnalysisDataset, FileKind, SeccLogRow, WorkerProgress } from '../types/secc';
import {
  BatchInputItem,
  parseSingleLogFileRows,
  processLogFilesBatch,
} from '../utils/logBatchProcessor';

type WorkerRequest =
  | {
      type: 'PARSE_FILES';
      folderName: string;
      items: BatchInputItem[];
    }
  | {
      type: 'PARSE_SINGLE_FILE';
      requestId: number;
      file: File;
      fileId: string;
      fileKind: FileKind;
    };

type WorkerResponse =
  | { type: 'PROGRESS'; progress: WorkerProgress }
  | { type: 'COMPLETE'; dataset: AnalysisDataset }
  | { type: 'ERROR'; message: string }
  | { type: 'SINGLE_PROGRESS'; requestId: number; fileId: string; percent: number }
  | { type: 'SINGLE_COMPLETE'; requestId: number; fileId: string; rows: SeccLogRow[] }
  | { type: 'SINGLE_ERROR'; requestId: number; fileId: string; message: string };

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const data = event.data;

  if (data.type === 'PARSE_FILES') {
    try {
      const dataset = await processLogFilesBatch(data.folderName, data.items, (progress) => {
        const msg: WorkerResponse = { type: 'PROGRESS', progress };
        self.postMessage(msg);
      });
      const completeResp: WorkerResponse = { type: 'COMPLETE', dataset };
      self.postMessage(completeResp);
    } catch (err) {
      const errResp: WorkerResponse = {
        type: 'ERROR',
        message:
          err instanceof Error ? err.message : '로그 파싱 중 알 수 없는 오류가 발생했습니다.',
      };
      self.postMessage(errResp);
    }
    return;
  }

  if (data.type === 'PARSE_SINGLE_FILE') {
    try {
      const rows = await parseSingleLogFileRows(
        data.file,
        { fileId: data.fileId, fileKind: data.fileKind },
        (percent) => {
          const msg: WorkerResponse = {
            type: 'SINGLE_PROGRESS',
            requestId: data.requestId,
            fileId: data.fileId,
            percent,
          };
          self.postMessage(msg);
        },
      );
      const completeResp: WorkerResponse = {
        type: 'SINGLE_COMPLETE',
        requestId: data.requestId,
        fileId: data.fileId,
        rows,
      };
      self.postMessage(completeResp);
    } catch (err) {
      const errResp: WorkerResponse = {
        type: 'SINGLE_ERROR',
        requestId: data.requestId,
        fileId: data.fileId,
        message:
          err instanceof Error ? err.message : '파일 로그 행을 불러오는 중 오류가 발생했습니다.',
      };
      self.postMessage(errResp);
    }
  }
};
