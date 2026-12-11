export type LogLevel = 'INFO' | 'WARN' | 'ERROR' | 'DEBUG' | 'FATAL';

export type FileKind = 'log' | 'error' | 'other';

export type HealthStatus = 'normal' | 'warning' | 'critical';

export type AnomalySeverity = 'critical' | 'warning' | 'info';

export type AnomalyCategory =
  | 'protocol'
  | 'vas'
  | 'electrical'
  | 'hardware'
  | 'error_file';

export type ConformanceVerdict = 'PASS' | 'WARN' | 'FAIL' | 'INFO';

export interface IsoConformanceCheck {
  id: string;
  clause: string;
  standardRef: string;
  name: string;
  verdict: ConformanceVerdict;
  measured: string;
  threshold: string;
  detail: string;
}

export interface SeccLogRow {
  id: number;
  fileId: string;
  fileName: string;
  fileKind: FileKind;
  lineNumber: number;
  timestampMs: number;
  timestampStr: string;
  level: LogLevel;
  module: string;
  cpState: string | null;
  cpVoltage: number | null;
  v2gState: string | null;
  v2gDirection?: 'RX' | 'TX' | null;
  v2gLatencyMs?: number | null;
  responseCode: string | null;
  soc: number | null;
  soh: number | null;
  voltage: number | null;
  targetVoltage: number | null;
  current: number | null;
  targetCurrent: number | null;
  powerKw: number | null;
  energyKwh: number | null;
  batteryTemp: number | null;
  cellMaxV: number | null;
  cellMinV: number | null;
  pwmDuty: number | null;
  evccId: string | null;
  vasActive: boolean;
  errorCode: string | null;
  message: string;
}

export interface TelemetryPoint {
  pointIdx: number;
  timestampMs: number;
  timeLabel: string;
  fullTimeStr: string;
  soc: number | null;
  soh: number | null;
  voltage: number | null;
  targetVoltage: number | null;
  current: number | null;
  targetCurrent: number | null;
  powerKw: number | null;
  powerScaled: number | null;
  energyKwh: number | null;
  batteryTemp: number | null;
  cellMaxV: number | null;
  cellMinV: number | null;
  cpState: string | null;
  cpStateLevel: number | null;
  cpVoltage: number | null;
  pwmDuty: number | null;
  v2gLatencyMs: number | null;
  v2gState: string | null;
  isCharging: boolean;
  hasAnomaly: boolean;
  anomalyLabel?: string;
}

export interface SeccAnomaly {
  id: string;
  fileId: string;
  fileName: string;
  fileKind: FileKind;
  severity: AnomalySeverity;
  category: AnomalyCategory;
  code: string;
  title: string;
  timestampMs: number;
  timestampStr: string;
  lineNumber: number;
  metricEvidence: string;
  rawSnippet: string;
  rootCause: string;
  recommendation: string;
}

export interface FileSummaryReport {
  fileId: string;
  fileName: string;
  relativePath: string;
  fileKind: FileKind;
  fileSizeBytes: number;
  firmwareVersion: string;
  evccId: string | null;
  evseId?: string | null;
  sessionId?: string | null;
  totalLines: number;
  parsedRows: number;
  errorLineCount: number;
  warnLineCount: number;
  logStartMs: number | null;
  logEndMs: number | null;
  logStartStr: string;
  logEndStr: string;
  logDurationSec: number;
  chargeStartMs: number | null;
  chargeEndMs: number | null;
  chargeStartStr: string;
  chargeEndStr: string;
  chargeDurationSec: number;
  socStart: number | null;
  socEnd: number | null;
  socDelta: number | null;
  sohAvg: number | null;
  battTempMin: number | null;
  battTempMax: number | null;
  voltageMin: number | null;
  voltageAvg: number | null;
  voltageMax: number | null;
  currentMin: number | null;
  currentAvg: number | null;
  currentMax: number | null;
  powerAvgKw: number | null;
  powerPeakKw: number | null;
  energyKwh: number | null;
  vasPacketCount: number;
  vasReceptionRatePct: number | null;
  v2gStagesReached: string[];
  cpTransitions: string[];
  // ISO 15118-2 / 15118-3 / 15118-21 Protocol & Timing Metrics
  exiDecodedCount?: number;
  v2gParseDisabled?: boolean;
  slacAvgAttenDb?: number | null;
  slacLinkTimeMs?: number | null;
  sdpLatencyMs?: number | null;
  sdpSequenceMs?: number | null;
  v2gMaxLatencyMs?: number | null;
  v2gAvgLatencyMs?: number | null;
  v2gSlowRespCount?: number;
  v2gPerfViolationCount?: number;
  vasServiceInfo?: string | null;
  evParamsSummary?: string | null;
  conformanceChecks?: IsoConformanceCheck[];
  anomalyCount: number;
  criticalCount: number;
  warningCount: number;
  healthStatus: HealthStatus;
  chartSeries: TelemetryPoint[];
  sampleLines: string[];
}

export interface AnalysisDataset {
  folderName: string;
  analyzedAt: string;
  processingTimeMs: number;
  totalFiles: number;
  logFileCount: number;
  errorFileCount: number;
  totalBytes: number;
  totalLines: number;
  totalChargingDurationSec: number;
  totalEnergyKwh: number;
  avgSocDelta: number | null;
  files: FileSummaryReport[];
  rows: SeccLogRow[];
  anomalies: SeccAnomaly[];
  rowsTruncated: boolean;
}

export interface WorkerProgress {
  phase: 'reading' | 'analyzing' | 'downsampling' | 'complete';
  filesDone: number;
  totalFiles: number;
  bytesProcessed: number;
  totalBytes: number;
  linesParsed: number;
  currentFileName: string;
  elapsedMs: number;
}

export interface ProfileFocusTarget {
  fileId: string;
  timestampMs: number;
  pointIdx?: number;
  lineNumber?: number;
  rowId?: number;
  label?: string;
  severity?: AnomalySeverity;
  source: 'chart' | 'dataframe' | 'anomaly';
  nonce: number;
}

export type ActiveView = 'overview' | 'profile' | 'anomalies' | 'reports';
