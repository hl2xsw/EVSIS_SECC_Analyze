import React, { useEffect, useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  LineChart,
  Line,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  ReferenceArea,
  ReferenceDot,
  Brush,
} from 'recharts';
import { Crosshair, X } from 'lucide-react';
import {
  FileSummaryReport,
  ProfileFocusTarget,
  SeccAnomaly,
  TelemetryPoint,
} from '../types/secc';
import { formatDuration } from '../utils/seccParser';

interface ChargingProfileChartsProps {
  files: FileSummaryReport[];
  selectedFileId: string | null;
  onSelectFile: (fileId: string) => void;
  anomalies: SeccAnomaly[];
  focusTarget: ProfileFocusTarget | null;
  onSelectPoint: (fileId: string, point: TelemetryPoint) => void;
  onClearFocus: () => void;
}

interface ChannelState {
  soc: boolean;
  voltage: boolean;
  current: boolean;
  powerKw: boolean;
  batteryTemp: boolean;
  cpVoltage: boolean;
  v2gLatencyMs: boolean;
}

const CP_TICK_LABELS: Record<number, string> = {
  [-1]: 'F (Fault)',
  0: 'E (Error)',
  1: 'A (Standby)',
  2: 'B (Connected)',
  3: 'C (Charging)',
  4: 'D (Vent)',
};

const CustomTooltip = ({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload: TelemetryPoint }>;
}) => {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0].payload;

  return (
    <div className="bg-white border border-slate-300 rounded-md p-3 text-xs shadow-sm min-w-[250px]">
      <div className="font-mono font-semibold text-slate-900 pb-1.5 mb-2 border-b border-slate-100 flex items-center justify-between gap-4">
        <span>{pt.fullTimeStr}</span>
        <span className={pt.isCharging ? 'text-emerald-700' : 'text-slate-500'}>
          {pt.isCharging ? '충전 중' : '대기/종료'}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-x-4 gap-y-1 font-mono tabular-nums">
        {pt.soc !== null && (
          <>
            <span className="text-slate-500">SOC</span>
            <span className="text-right font-semibold text-sky-700">{pt.soc.toFixed(1)} %</span>
          </>
        )}

        <span className="text-slate-500">전압</span>
        <span className="text-right font-semibold text-violet-700">
          {pt.voltage !== null ? `${pt.voltage.toFixed(1)} V` : '-'}
        </span>

        <span className="text-slate-500">
          {pt.current !== null ? '실측 전류' : 'EVSE 제한전류'}
        </span>
        <span className="text-right font-semibold text-emerald-700">
          {pt.current !== null
            ? `${pt.current.toFixed(1)} A`
            : pt.targetCurrent !== null
              ? `${pt.targetCurrent.toFixed(1)} A`
              : '-'}
        </span>

        {pt.current !== null && pt.targetCurrent !== null && (
          <>
            <span className="text-slate-500">요청 전류 (Target)</span>
            <span className="text-right font-semibold text-rose-700">
              {pt.targetCurrent.toFixed(1)} A
            </span>
          </>
        )}

        {pt.powerKw !== null && (
          <>
            <span className="text-slate-500">전력</span>
            <span className="text-right font-semibold text-amber-700">
              {pt.powerKw.toFixed(2)} kW
            </span>
          </>
        )}

        {pt.energyKwh !== null && (
          <>
            <span className="text-slate-500">누적 전력량</span>
            <span className="text-right text-slate-800">{pt.energyKwh.toFixed(3)} kWh</span>
          </>
        )}

        {pt.batteryTemp !== null && (
          <>
            <span className="text-slate-500">배터리 온도</span>
            <span className="text-right text-rose-700">{pt.batteryTemp.toFixed(1)} °C</span>
          </>
        )}

        {pt.cpVoltage !== null && (
          <>
            <span className="text-slate-500">CP 파일럿</span>
            <span className="text-right font-semibold text-cyan-700">
              {pt.cpVoltage.toFixed(1)} V{pt.pwmDuty !== null ? ` (${pt.pwmDuty}%)` : ''}
            </span>
          </>
        )}

        {pt.v2gLatencyMs !== null && (
          <>
            <span className="text-slate-500">V2G 응답지연</span>
            <span
              className={`text-right font-semibold ${
                pt.v2gLatencyMs > 2000
                  ? 'text-rose-700'
                  : pt.v2gLatencyMs >= 50
                    ? 'text-amber-700'
                    : 'text-slate-800'
              }`}
            >
              {pt.v2gLatencyMs.toLocaleString()} ms
            </span>
          </>
        )}

        <span className="text-slate-500">CP / V2G</span>
        <span className="text-right text-slate-700 truncate">
          {pt.cpState ?? '-'} / {pt.v2gState ?? '-'}
        </span>
      </div>

      {pt.hasAnomaly && pt.anomalyLabel && (
        <div className="mt-2 pt-1.5 border-t border-rose-100 text-rose-700 font-medium">
          ✖ 이상 이벤트: {pt.anomalyLabel}
        </div>
      )}

      <div className="mt-2 pt-1.5 border-t border-slate-100 text-[11px] text-sky-700 font-sans">
        클릭하여 하단 데이터프레임 위치로 이동
      </div>
    </div>
  );
};

function computePaddedDomain(
  values: Array<number | null>,
  fallback: [number, number],
  padRatio = 0.12,
  minSpan = 10,
): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v !== null && Number.isFinite(v)) {
      if (v < min) min = v;
      if (v > max) max = v;
    }
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return fallback;
  const span = Math.max(minSpan, max - min);
  const pad = span * padRatio;
  return [Math.floor(min - pad), Math.ceil(max + pad)];
}

function findClosestTelemetryPoint(
  series: TelemetryPoint[],
  target: ProfileFocusTarget,
): TelemetryPoint | null {
  if (series.length === 0) return null;

  if (
    target.pointIdx !== undefined &&
    target.pointIdx >= 0 &&
    target.pointIdx < series.length &&
    series[target.pointIdx].pointIdx === target.pointIdx
  ) {
    return series[target.pointIdx];
  }

  let bestPoint: TelemetryPoint | null = null;
  let bestDiff = Infinity;

  // Prefer anomaly-tagged points within 1.5s when jumping from anomaly diagnostics
  let bestAnomalyPoint: TelemetryPoint | null = null;
  let bestAnomalyDiff = Infinity;

  for (let i = 0; i < series.length; i++) {
    const p = series[i];
    const diff = Math.abs(p.timestampMs - target.timestampMs);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestPoint = p;
    }
    if (target.source === 'anomaly' && p.hasAnomaly && diff < bestAnomalyDiff) {
      bestAnomalyDiff = diff;
      bestAnomalyPoint = p;
    }
  }

  if (bestAnomalyPoint && bestAnomalyDiff <= 1500) {
    return bestAnomalyPoint;
  }
  return bestPoint;
}

export const ChargingProfileCharts: React.FC<ChargingProfileChartsProps> = ({
  files,
  selectedFileId,
  onSelectFile,
  anomalies,
  focusTarget,
  onSelectPoint,
  onClearFocus,
}) => {
  const activeFile = useMemo(() => {
    if (selectedFileId) {
      const found = files.find((f) => f.fileId === selectedFileId);
      if (found) return found;
    }
    return files[0] ?? null;
  }, [files, selectedFileId]);

  const series = useMemo(() => activeFile?.chartSeries ?? [], [activeFile]);

  const channelStats = useMemo(() => {
    let soc = 0;
    let voltage = 0;
    let current = 0;
    let targetCurrent = 0;
    let power = 0;
    let temp = 0;
    let cp = 0;
    let cpVoltage = 0;
    let latency = 0;
    for (const p of series) {
      if (p.soc !== null) soc++;
      if (p.voltage !== null) voltage++;
      if (p.current !== null) current++;
      if (p.targetCurrent !== null) targetCurrent++;
      if (p.powerKw !== null) power++;
      if (p.batteryTemp !== null) temp++;
      if (p.cpStateLevel !== null) cp++;
      if (p.cpVoltage !== null) cpVoltage++;
      if (p.v2gLatencyMs !== null) latency++;
    }
    return {
      soc,
      voltage,
      current,
      targetCurrent,
      power,
      temp,
      cp,
      cpVoltage,
      latency,
      hasNumeric: soc + voltage + current + targetCurrent + power + temp + cpVoltage + latency > 0,
      isExiProtocolMode: soc === 0 && current === 0 && (cpVoltage > 0 || latency > 0),
    };
  }, [series]);

  const [channels, setChannels] = useState<ChannelState>({
    soc: true,
    voltage: true,
    current: true,
    powerKw: true,
    batteryTemp: false,
    cpVoltage: true,
    v2gLatencyMs: false,
  });

  // Controlled brush range so external jumps (DataFrame click / Anomaly jump) keep the pinned point visible
  const [brushRange, setBrushRange] = useState<{ startIndex: number; endIndex: number } | null>(
    null,
  );

  // Reset brush when switching files
  useEffect(() => {
    if (series.length > 0) {
      setBrushRange({ startIndex: 0, endIndex: series.length - 1 });
    } else {
      setBrushRange(null);
    }
  }, [activeFile?.fileId, series.length]);

  // Auto-adapt active channel toggles when switching between metered VAS/DC logs and EXI-only SECC logs
  useEffect(() => {
    if (channelStats.isExiProtocolMode) {
      setChannels({
        soc: false,
        voltage: channelStats.voltage > 0,
        current: channelStats.targetCurrent > 0,
        powerKw: false,
        batteryTemp: false,
        cpVoltage: channelStats.cpVoltage > 0,
        v2gLatencyMs: channelStats.latency > 0,
      });
    } else {
      setChannels((prev) => ({
        ...prev,
        soc: channelStats.soc > 0,
        voltage: channelStats.voltage > 0,
        current: channelStats.current > 0 || channelStats.targetCurrent > 0,
        powerKw: channelStats.power > 0,
        cpVoltage: channelStats.soc === 0 && channelStats.cpVoltage > 0,
        v2gLatencyMs: channelStats.soc === 0 && channelStats.latency > 0,
      }));
    }
  }, [
    activeFile?.fileId,
    channelStats.isExiProtocolMode,
    channelStats.soc,
    channelStats.voltage,
    channelStats.current,
    channelStats.targetCurrent,
    channelStats.power,
    channelStats.cpVoltage,
    channelStats.latency,
  ]);

  const activeFocusTarget = useMemo(() => {
    if (!focusTarget || !activeFile) return null;
    if (focusTarget.fileId !== activeFile.fileId) return null;
    return focusTarget;
  }, [focusTarget, activeFile]);

  const focusedPoint = useMemo(() => {
    if (!activeFocusTarget) return null;
    return findClosestTelemetryPoint(series, activeFocusTarget);
  }, [series, activeFocusTarget]);

  // Ensure focused point is inside current brush window when jumping from DataFrame or Anomaly panel
  useEffect(() => {
    if (!focusedPoint || !activeFocusTarget || series.length === 0) return;
    if (activeFocusTarget.source === 'chart') return;

    setBrushRange((prev) => {
      if (!prev) return { startIndex: 0, endIndex: series.length - 1 };
      if (focusedPoint.pointIdx >= prev.startIndex && focusedPoint.pointIdx <= prev.endIndex) {
        return prev;
      }
      const span = Math.max(20, prev.endIndex - prev.startIndex);
      const half = Math.floor(span / 2);
      let startIndex = Math.max(0, focusedPoint.pointIdx - half);
      let endIndex = Math.min(series.length - 1, startIndex + span);
      startIndex = Math.max(0, endIndex - span);
      return { startIndex, endIndex };
    });
  }, [activeFocusTarget?.nonce, focusedPoint, activeFocusTarget, series.length]);

  const toggleChannel = (key: keyof ChannelState) => {
    setChannels((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const fileAnomalies = useMemo(() => {
    if (!activeFile) return [];
    return anomalies.filter((a) => a.fileId === activeFile.fileId);
  }, [anomalies, activeFile]);

  const domains = useMemo(() => {
    const voltages = series.map((p) => p.voltage);
    const currents = series.map((p) => p.current ?? p.targetCurrent);
    const targetCurrents = series.map((p) => p.targetCurrent);
    const temps = series.map((p) => p.batteryTemp);
    const latencies = series.map((p) => p.v2gLatencyMs);

    const voltDomain = computePaddedDomain(voltages, [180, 260], 0.1, 20);
    const isSinglePhaseAc =
      channelStats.voltage > 0 && voltDomain[0] >= 100 && voltDomain[1] <= 290;
    const adjustedVoltDomain: [number, number] = isSinglePhaseAc
      ? [Math.min(190, voltDomain[0]), Math.max(250, voltDomain[1])]
      : voltDomain;

    const isDcHighPower = (activeFile?.powerPeakKw ?? 0) > 20;
    const leftCandidates: Array<number | null> = [];
    if (channels.soc) leftCandidates.push(...series.map((p) => p.soc));
    if (channels.current) {
      leftCandidates.push(...currents);
      if (channelStats.current > 0 && channelStats.targetCurrent > 0) {
        leftCandidates.push(...targetCurrents);
      }
    }
    if (channels.powerKw) {
      leftCandidates.push(...series.map((p) => (isDcHighPower ? p.powerKw : p.powerScaled)));
    }
    if (channels.batteryTemp) leftCandidates.push(...temps);
    if (channels.cpVoltage) leftCandidates.push(...series.map((p) => p.cpVoltage));

    const rawLeft = computePaddedDomain(leftCandidates, [0, 40], 0.12, 14);
    const leftDomain: [number, number] = [
      Math.min(0, rawLeft[0]),
      Math.max(channelStats.isExiProtocolMode ? 36 : 100, rawLeft[1]),
    ];

    const rightIsLatency = channels.v2gLatencyMs && channelStats.latency > 0 && !channels.voltage;
    const latDomain = computePaddedDomain(latencies, [0, 2200], 0.1, 200);
    const adjustedLatDomain: [number, number] = [0, Math.max(2200, latDomain[1])];

    return {
      leftDomain,
      rightIsLatency,
      rightDomain: rightIsLatency ? adjustedLatDomain : adjustedVoltDomain,
      isDcHighPower,
    };
  }, [
    series,
    channels,
    channelStats.voltage,
    channelStats.current,
    channelStats.targetCurrent,
    channelStats.latency,
    channelStats.isExiProtocolMode,
    activeFile?.powerPeakKw,
  ]);

  // Determine the best Y coordinate & axis for the highlighted ReferenceDot on the focused point
  const focusDotCoord = useMemo(() => {
    if (!focusedPoint) return null;
    if (channels.current && focusedPoint.current !== null) {
      return { yAxisId: 'left' as const, y: focusedPoint.current };
    }
    if (channels.current && focusedPoint.targetCurrent !== null) {
      return { yAxisId: 'left' as const, y: focusedPoint.targetCurrent };
    }
    if (channels.soc && focusedPoint.soc !== null) {
      return { yAxisId: 'left' as const, y: focusedPoint.soc };
    }
    if (channels.voltage && !domains.rightIsLatency && focusedPoint.voltage !== null) {
      return { yAxisId: 'right' as const, y: focusedPoint.voltage };
    }
    if (channels.powerKw && focusedPoint.powerKw !== null) {
      return {
        yAxisId: 'left' as const,
        y: domains.isDcHighPower ? focusedPoint.powerKw : (focusedPoint.powerScaled ?? focusedPoint.powerKw),
      };
    }
    if (channels.cpVoltage && focusedPoint.cpVoltage !== null) {
      return { yAxisId: 'left' as const, y: focusedPoint.cpVoltage };
    }
    if (channels.v2gLatencyMs && focusedPoint.v2gLatencyMs !== null) {
      return { yAxisId: 'right' as const, y: focusedPoint.v2gLatencyMs };
    }
    if (channels.batteryTemp && focusedPoint.batteryTemp !== null) {
      return { yAxisId: 'left' as const, y: focusedPoint.batteryTemp };
    }
    return null;
  }, [focusedPoint, channels, domains.rightIsLatency, domains.isDcHighPower]);

  const chargeWindowRange = useMemo(() => {
    if (series.length === 0) return null;
    let startIdx: number | null = null;
    let endIdx: number | null = null;
    for (const p of series) {
      if (p.isCharging) {
        if (startIdx === null) startIdx = p.pointIdx;
        endIdx = p.pointIdx;
      }
    }
    if (startIdx === null || endIdx === null || startIdx === endIdx) return null;
    return { startIdx, endIdx };
  }, [series]);

  const anomalyMarkers = useMemo(() => {
    return series.filter((p) => p.hasAnomaly).slice(0, 15);
  }, [series]);

  const showDots = series.length <= 24;

  const formatXTick = (val: string | number) => {
    const idx = Number(val);
    return series[idx]?.timeLabel ?? '';
  };

  const handleChartClick = (state: {
    activeLabel?: string | number;
    activeTooltipIndex?: number | string | null;
    isTooltipActive?: boolean;
  }) => {
    if (!activeFile || series.length === 0) return;
    if (state.activeLabel === undefined && !state.isTooltipActive) return;

    let idx =
      state.activeLabel !== undefined && state.activeLabel !== null && state.activeLabel !== ''
        ? Number(state.activeLabel)
        : NaN;

    if (!Number.isFinite(idx) && state.activeTooltipIndex !== undefined && state.activeTooltipIndex !== null) {
      const localIdx = Number(state.activeTooltipIndex);
      if (Number.isFinite(localIdx)) {
        idx = (brushRange?.startIndex ?? 0) + localIdx;
      }
    }

    if (!Number.isFinite(idx) || idx < 0 || idx >= series.length) return;
    const pt = series[idx];
    if (!pt) return;
    onSelectPoint(activeFile.fileId, pt);
  };

  if (!activeFile) {
    return (
      <div className="p-8 text-sm text-slate-500">
        시각화할 로그 파일이 없습니다.
      </div>
    );
  }

  const isAnomalyPin = activeFocusTarget?.source === 'anomaly';
  const pinColor = isAnomalyPin ? '#E11D48' : '#2563EB';
  const pinLabelText =
    activeFocusTarget?.source === 'anomaly'
      ? `이상 위치 (${focusedPoint?.timeLabel ?? ''})`
      : activeFocusTarget?.source === 'dataframe'
        ? `로그 #${activeFocusTarget.lineNumber ?? ''}`
        : `선택 (${focusedPoint?.timeLabel ?? ''})`;

  return (
    <div className="space-y-4">
      {/* Control Toolbar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-4">
            <div>
              <label htmlFor="profile-file-select" className="block text-xs text-slate-500 mb-1">
                분석 대상 로그 파일
              </label>
              <select
                id="profile-file-select"
                value={activeFile.fileId}
                onChange={(e) => onSelectFile(e.target.value)}
                className="text-sm font-mono font-medium text-slate-900 bg-slate-50 border border-slate-300 rounded-md px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-sky-500"
              >
                {files.map((f) => (
                  <option key={f.fileId} value={f.fileId}>
                    {f.fileName} ({f.fileKind === 'error' ? '.error' : '.log'}) —{' '}
                    {f.healthStatus === 'critical'
                      ? '이상'
                      : f.healthStatus === 'warning'
                        ? '주의'
                        : '정상'}
                  </option>
                ))}
              </select>
            </div>

            <div className="text-xs text-slate-500 font-mono tabular-nums flex flex-wrap items-center gap-x-3 gap-y-1 pt-4">
              <span>실제 충전: {formatDuration(activeFile.chargeDurationSec)}</span>
              <span aria-hidden="true">·</span>
              <span>
                SOC:{' '}
                {activeFile.socStart !== null && activeFile.socEnd !== null
                  ? `${activeFile.socStart}% → ${activeFile.socEnd}% (Δ${
                      (activeFile.socDelta ?? 0) >= 0 ? '+' : ''
                    }${activeFile.socDelta}%)`
                  : activeFile.vasServiceInfo
                    ? 'VAS TCP 분리전송'
                    : '미수신'}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {activeFile.energyKwh !== null
                  ? `충전량: ${activeFile.energyKwh.toFixed(2)} kWh`
                  : activeFile.v2gMaxLatencyMs !== null && activeFile.v2gMaxLatencyMs !== undefined
                    ? `최대 V2G 지연: ${activeFile.v2gMaxLatencyMs.toLocaleString()} ms`
                    : '충전량: -'}
              </span>
            </div>
          </div>

          {/* Channel Toggle Controls */}
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { key: 'soc', label: 'SOC (%)', dot: '#0284C7', count: channelStats.soc },
                { key: 'voltage', label: '전압 (V)', dot: '#7C3AED', count: channelStats.voltage },
                {
                  key: 'current',
                  label: channelStats.current > 0 ? '전류 (A)' : '제한전류 (A)',
                  dot: '#059669',
                  count: channelStats.current + channelStats.targetCurrent,
                },
                { key: 'powerKw', label: '전력 (kW)', dot: '#D97706', count: channelStats.power },
                { key: 'batteryTemp', label: '온도 (°C)', dot: '#E11D48', count: channelStats.temp },
                { key: 'cpVoltage', label: 'CP 전압 (V)', dot: '#0891B2', count: channelStats.cpVoltage },
                { key: 'v2gLatencyMs', label: 'V2G 지연 (ms)', dot: '#DC2626', count: channelStats.latency },
              ] as const
            ).map((ch) => {
              const active = channels[ch.key];
              return (
                <button
                  key={ch.key}
                  type="button"
                  onClick={() => toggleChannel(ch.key)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5 ${
                    active
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <span
                    className="inline-block w-2.5 h-0.5 rounded-none"
                    style={{ backgroundColor: active ? '#FFFFFF' : ch.dot }}
                  />
                  {ch.label}
                  {ch.count === 0 && <span className="text-slate-400">(없음)</span>}
                </button>
              );
            })}
          </div>
        </div>

        {/* EXI Decoded Session Strip */}
        {(activeFile.exiDecodedCount ?? 0) > 0 && (
          <div className="pt-3 border-t border-slate-100 grid grid-cols-2 md:grid-cols-4 xl:grid-cols-6 gap-3 text-xs font-mono tabular-nums">
            <div>
              <div className="text-[11px] font-sans text-slate-400">EXI 디코딩 프레임</div>
              <div className="font-semibold text-slate-900 mt-0.5">
                {(activeFile.exiDecodedCount ?? 0).toLocaleString()}건
                {activeFile.v2gParseDisabled ? ' (.v2g_parse=0)' : ''}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-sans text-slate-400">EVSEID / EVCCID</div>
              <div className="font-semibold text-slate-900 mt-0.5 truncate">
                {activeFile.evseId ?? '-'} / {activeFile.evccId ?? '-'}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-sans text-slate-400">SLAC 감쇠 / 링크</div>
              <div className="font-semibold text-slate-900 mt-0.5">
                {activeFile.slacAvgAttenDb ?? '-'} dB / {activeFile.slacLinkTimeMs ?? '-'} ms
              </div>
            </div>
            <div>
              <div className="text-[11px] font-sans text-slate-400">SDP 응답 / 개시</div>
              <div className="font-semibold text-slate-900 mt-0.5">
                {activeFile.sdpLatencyMs ?? '-'} ms /{' '}
                {activeFile.sdpSequenceMs !== null && activeFile.sdpSequenceMs !== undefined
                  ? `${(activeFile.sdpSequenceMs / 1000).toFixed(2)}s`
                  : '-'}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-sans text-slate-400">V2G 응답지연 (최대/평균)</div>
              <div
                className={`font-semibold mt-0.5 ${
                  (activeFile.v2gPerfViolationCount ?? 0) > 0 ? 'text-rose-700' : 'text-emerald-700'
                }`}
              >
                {activeFile.v2gMaxLatencyMs?.toLocaleString() ?? '-'} /{' '}
                {activeFile.v2gAvgLatencyMs ?? '-'} ms
              </div>
            </div>
            <div>
              <div className="text-[11px] font-sans text-slate-400">EV 협상 / VAS 채널</div>
              <div
                className="font-semibold text-slate-800 mt-0.5 truncate"
                title={activeFile.vasServiceInfo ?? activeFile.evParamsSummary ?? ''}
              >
                {activeFile.evParamsSummary ?? activeFile.vasServiceInfo ?? '-'}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Main Integrated Charging Profile Chart */}
      <div className="bg-white border border-slate-200 rounded-lg p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              통합 충전 프로필 시계열 ({activeFile.fileName})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
              차트 클릭 시 하단 데이터프레임 해당 행 자동 선택 · 음영 구간: 실제 충전 · 적색 점선:
              감지된 이상 ({fileAnomalies.length}건)
            </p>
          </div>
          <div className="text-xs font-mono text-slate-500 tabular-nums">
            시계열 포인트 {series.length.toLocaleString()}개 · CP {channelStats.cpVoltage} · V2G지연{' '}
            {channelStats.latency} · 전압 {channelStats.voltage} · 전류{' '}
            {channelStats.current + channelStats.targetCurrent}
          </div>
        </div>

        {/* Active Pinned Point Status Bar */}
        {focusedPoint && activeFocusTarget && (
          <div
            className={`mb-4 px-3.5 py-2.5 rounded-md border flex flex-wrap items-center justify-between gap-3 text-xs ${
              isAnomalyPin
                ? 'bg-rose-50/80 border-rose-200 text-rose-950'
                : 'bg-sky-50/80 border-sky-200 text-sky-950'
            }`}
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums">
              <span
                className={`inline-flex items-center gap-1 font-sans font-semibold ${
                  isAnomalyPin ? 'text-rose-700' : 'text-sky-700'
                }`}
              >
                <Crosshair className="w-3.5 h-3.5" />
                {activeFocusTarget.source === 'anomaly'
                  ? '이상 진단 위치'
                  : activeFocusTarget.source === 'dataframe'
                    ? '데이터프레임 선택 위치'
                    : '차트 선택 위치'}
              </span>
              <span className="font-semibold">{focusedPoint.fullTimeStr}</span>
              {activeFocusTarget.lineNumber !== undefined && (
                <span className="text-slate-600">Line #{activeFocusTarget.lineNumber}</span>
              )}
              {activeFocusTarget.label && (
                <span className="font-sans font-medium truncate max-w-[340px]">
                  · {activeFocusTarget.label}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums text-slate-700">
              {focusedPoint.soc !== null && (
                <span>
                  SOC <strong className="text-sky-700">{focusedPoint.soc.toFixed(1)}%</strong>
                </span>
              )}
              {focusedPoint.voltage !== null && (
                <span>
                  전압 <strong className="text-violet-700">{focusedPoint.voltage.toFixed(1)}V</strong>
                </span>
              )}
              {focusedPoint.current !== null && (
                <span>
                  전류 <strong className="text-emerald-700">{focusedPoint.current.toFixed(1)}A</strong>
                </span>
              )}
              {focusedPoint.targetCurrent !== null && (
                <span>
                  요청 <strong className="text-rose-700">{focusedPoint.targetCurrent.toFixed(1)}A</strong>
                </span>
              )}
              {focusedPoint.powerKw !== null && (
                <span>
                  전력 <strong className="text-amber-700">{focusedPoint.powerKw.toFixed(2)}kW</strong>
                </span>
              )}
              {focusedPoint.v2gState && (
                <span className="text-slate-500">{focusedPoint.v2gState}</span>
              )}
              <button
                type="button"
                onClick={onClearFocus}
                className="ml-1 p-1 rounded hover:bg-white/70 text-slate-500 hover:text-slate-900 cursor-pointer"
                aria-label="선택 위치 해제"
                title="선택 위치 해제"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {series.length === 0 ? (
          <div className="h-72 flex items-center justify-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-md">
            이 파일에서 시계열로 변환할 수 있는 로그 행이 없습니다.
          </div>
        ) : !channelStats.hasNumeric ? (
          <div className="space-y-4">
            <div className="p-4 bg-amber-50/70 border border-amber-200 rounded-md text-xs text-amber-900">
              <p className="font-semibold">
                이 로그 파일에서 수치 계측값(SOC, 전압, 전류, CP 파일럿, V2G 지연)이 감지되지 않았습니다.
              </p>
              <p className="mt-1 text-amber-800">
                아래 CP 제어 상태 타임라인 및 하단 데이터프레임을 확인하거나, 상단 파일 선택기에서
                충전 계측 데이터가 포함된 다른 로그 파일을 선택해 주세요.
              </p>
              {activeFile.sampleLines.length > 0 && (
                <div className="mt-3 p-3 bg-slate-900 text-slate-100 rounded font-mono text-[11px] overflow-x-auto space-y-1">
                  {activeFile.sampleLines.map((line, i) => (
                    <div key={i} className="truncate">
                      {line}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {channelStats.cp > 0 && (
              <div className="w-full cursor-crosshair">
                <ResponsiveContainer width="100%" height={280} minWidth={0}>
                  <LineChart
                    key={`cp-${activeFile.fileId}`}
                    data={series}
                    margin={{ top: 18, right: 20, left: 16, bottom: 8 }}
                    onClick={handleChartClick}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis
                      dataKey="pointIdx"
                      tickFormatter={formatXTick}
                      tick={{ fontSize: 11, fill: '#64748B', fontFamily: 'JetBrains Mono' }}
                      minTickGap={36}
                    />
                    <YAxis
                      domain={[-1, 4]}
                      ticks={[-1, 0, 1, 2, 3, 4]}
                      tickFormatter={(v) => CP_TICK_LABELS[Number(v)] ?? String(v)}
                      tick={{ fontSize: 10, fill: '#334155', fontFamily: 'JetBrains Mono' }}
                      width={92}
                    />
                    <Tooltip content={<CustomTooltip />} />
                    {focusedPoint && (
                      <ReferenceLine
                        x={focusedPoint.pointIdx}
                        stroke={pinColor}
                        strokeWidth={2.2}
                        label={{
                          value: pinLabelText,
                          position: 'top',
                          fill: pinColor,
                          fontSize: 11,
                          fontWeight: 700,
                        }}
                      />
                    )}
                    <Line
                      type="stepAfter"
                      dataKey="cpStateLevel"
                      name="CP State"
                      stroke="#0284C7"
                      strokeWidth={2.2}
                      dot={{ r: 3 }}
                      connectNulls
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        ) : (
          <div className="w-full cursor-crosshair">
            <ResponsiveContainer width="100%" height={400} minWidth={0}>
              <ComposedChart
                key={`main-${activeFile.fileId}`}
                data={series}
                margin={{ top: 20, right: 24, left: 4, bottom: 8 }}
                onClick={handleChartClick}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis
                  dataKey="pointIdx"
                  tickFormatter={formatXTick}
                  tick={{ fontSize: 11, fill: '#64748B', fontFamily: 'JetBrains Mono' }}
                  minTickGap={36}
                />
                <YAxis
                  yAxisId="left"
                  domain={domains.leftDomain}
                  tick={{ fontSize: 11, fill: '#0284C7', fontFamily: 'JetBrains Mono' }}
                  label={{
                    value: channelStats.isExiProtocolMode
                      ? '제한전류(A) · CP전압(V)'
                      : 'SOC(%) · 전류(A) · CP(V)',
                    angle: -90,
                    position: 'insideLeft',
                    style: { fontSize: 11, fill: '#64748B' },
                  }}
                />
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  domain={domains.rightDomain}
                  tick={{
                    fontSize: 11,
                    fill: domains.rightIsLatency ? '#DC2626' : '#7C3AED',
                    fontFamily: 'JetBrains Mono',
                  }}
                  label={{
                    value: domains.rightIsLatency ? 'V2G 응답지연 (ms)' : '전압 (V)',
                    angle: 90,
                    position: 'insideRight',
                    style: { fontSize: 11, fill: domains.rightIsLatency ? '#DC2626' : '#7C3AED' },
                  }}
                />
                <Tooltip content={<CustomTooltip />} />

                {chargeWindowRange && (
                  <ReferenceArea
                    yAxisId="left"
                    x1={chargeWindowRange.startIdx}
                    x2={chargeWindowRange.endIdx}
                    fill="#0284C7"
                    fillOpacity={0.05}
                  />
                )}

                {anomalyMarkers.map((m) => (
                  <ReferenceLine
                    key={`anm-${m.pointIdx}`}
                    yAxisId="left"
                    x={m.pointIdx}
                    stroke="#DC2626"
                    strokeDasharray="4 4"
                    strokeWidth={1.2}
                  />
                ))}

                {channels.soc && channelStats.soc > 0 && (
                  <Area
                    yAxisId="left"
                    type="monotone"
                    dataKey="soc"
                    name="SOC (%)"
                    stroke="#0284C7"
                    strokeWidth={2.4}
                    fill="#0284C7"
                    fillOpacity={0.08}
                    dot={showDots ? { r: 3 } : false}
                    connectNulls
                    isAnimationActive={false}
                  />
                )}
                {channels.current && channelStats.current > 0 && (
                  <Line
                    yAxisId="left"
                    type="monotone"
                    dataKey="current"
                    name="실측 전류 (A)"
                    stroke="#059669"
                    strokeWidth={2}
                    dot={showDots ? { r: 2.5 } : false}
                    connectNulls
                    isAnimationActive={false}
                  />
                )}
                {channels.current && channelStats.current > 0 && channelStats.targetCurrent > 0 && (
                  <Line
                    yAxisId="left"
                    type="monotone"
                    dataKey="targetCurrent"
                    name="요청 전류 (Target A)"
                    stroke="#E11D48"
                    strokeWidth={1.6}
                    strokeDasharray="4 3"
                    dot={false}
                    connectNulls
                    isAnimationActive={false}
                  />
                )}
                {channels.current && channelStats.current === 0 && channelStats.targetCurrent > 0 && (
                  <Line
                    yAxisId="left"
                    type="stepAfter"
                    dataKey="targetCurrent"
                    name="EVSE 제한전류 (A)"
                    stroke="#059669"
                    strokeWidth={2}
                    strokeDasharray="5 3"
                    dot={showDots ? { r: 2.5 } : false}
                    connectNulls
                    isAnimationActive={false}
                  />
                )}
                {channels.powerKw && channelStats.power > 0 && (
                  <Line
                    yAxisId="left"
                    type="monotone"
                    dataKey={domains.isDcHighPower ? 'powerKw' : 'powerScaled'}
                    name={domains.isDcHighPower ? '전력 (kW)' : '전력 (kW × 10)'}
                    stroke="#D97706"
                    strokeWidth={1.7}
                    strokeDasharray="5 3"
                    dot={showDots ? { r: 2 } : false}
                    connectNulls
                    isAnimationActive={false}
                  />
                )}
                {channels.batteryTemp && channelStats.temp > 0 && (
                  <Line
                    yAxisId="left"
                    type="monotone"
                    dataKey="batteryTemp"
                    name="배터리 온도 (°C)"
                    stroke="#E11D48"
                    strokeWidth={1.8}
                    dot={showDots ? { r: 2.5 } : false}
                    connectNulls
                    isAnimationActive={false}
                  />
                )}
                {channels.cpVoltage && channelStats.cpVoltage > 0 && (
                  <Area
                    yAxisId="left"
                    type="stepAfter"
                    dataKey="cpVoltage"
                    name="CP 파일럿 전압 (V)"
                    stroke="#0891B2"
                    fill="#0891B2"
                    fillOpacity={0.08}
                    strokeWidth={2}
                    dot={showDots ? { r: 2.5 } : false}
                    connectNulls
                    isAnimationActive={false}
                  />
                )}
                {channels.voltage && channelStats.voltage > 0 && !domains.rightIsLatency && (
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="voltage"
                    name="전압 (V)"
                    stroke="#7C3AED"
                    strokeWidth={1.8}
                    dot={showDots ? { r: 2.5 } : false}
                    connectNulls
                    isAnimationActive={false}
                  />
                )}
                {channels.v2gLatencyMs && channelStats.latency > 0 && (
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="v2gLatencyMs"
                    name="V2G 응답지연 (ms)"
                    stroke="#DC2626"
                    strokeWidth={1.6}
                    dot={false}
                    connectNulls
                    isAnimationActive={false}
                  />
                )}

                {/* Highlighted Focus Pin (from Chart Click, DataFrame Row, or Anomaly Jump) */}
                {focusedPoint && (
                  <ReferenceLine
                    yAxisId="left"
                    x={focusedPoint.pointIdx}
                    stroke={pinColor}
                    strokeWidth={2.4}
                    label={{
                      value: pinLabelText,
                      position: 'top',
                      fill: pinColor,
                      fontSize: 11,
                      fontWeight: 700,
                    }}
                  />
                )}
                {focusedPoint && focusDotCoord && (
                  <ReferenceDot
                    yAxisId={focusDotCoord.yAxisId}
                    x={focusedPoint.pointIdx}
                    y={focusDotCoord.y}
                    r={6}
                    fill={pinColor}
                    stroke="#FFFFFF"
                    strokeWidth={2}
                  />
                )}

                {series.length > 4 && (
                  <Brush
                    dataKey="timeLabel"
                    height={24}
                    stroke="#94A3B8"
                    fill="#F8FAFC"
                    travellerWidth={8}
                    startIndex={brushRange?.startIndex}
                    endIndex={brushRange?.endIndex}
                    onChange={(range) => {
                      if (
                        range &&
                        typeof range.startIndex === 'number' &&
                        typeof range.endIndex === 'number'
                      ) {
                        setBrushRange({
                          startIndex: range.startIndex,
                          endIndex: range.endIndex,
                        });
                      }
                    }}
                  />
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </div>
  );
};
