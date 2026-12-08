import { AnalysisDataset, WorkerProgress } from '../types/secc';
import { BatchInputItem, processLogFilesBatch } from '../utils/logBatchProcessor';

interface WorkerRequest {
  type: 'PARSE_FILES';
  folderName: string;
  items: BatchInputItem[];
}

type WorkerResponse =
  | { type: 'PROGRESS'; progress: WorkerProgress }
  | { type: 'COMPLETE'; dataset: AnalysisDataset }
  | { type: 'ERROR'; message: string };

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  if (event.data.type !== 'PARSE_FILES') return;

  try {
    const dataset = await processLogFilesBatch(
      event.data.folderName,
      event.data.items,
      (progress) => {
        const msg: WorkerResponse = { type: 'PROGRESS', progress };
        self.postMessage(msg);
      },
    );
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
