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
  Brush,
} from 'recharts';
import { FileSummaryReport, SeccAnomaly, TelemetryPoint } from '../types/secc';
import { formatDuration } from '../utils/seccParser';
import { DetailedMetricInspector } from './DetailedMetricInspector';

interface ChargingProfileChartsProps {
  files: FileSummaryReport[];
  selectedFileId: string | null;
  onSelectFile: (fileId: string) => void;
  anomalies: SeccAnomaly[];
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

export const ChargingProfileCharts: React.FC<ChargingProfileChartsProps> = ({
  files,
  selectedFileId,
  onSelectFile,
  anomalies,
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

  // Auto-adapt active channel toggles when switching between metered VAS logs and EXI-only SECC logs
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
    const powers = series.map((p) => p.powerKw);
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
    if (channels.current) leftCandidates.push(...currents);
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

    const currDomain = computePaddedDomain(currents, [0, 40], 0.15, 10);
    const pwrDomain = computePaddedDomain(powers, [0, 9], 0.15, 2);
    const tempDomain = computePaddedDomain(temps, [0, 60], 0.15, 15);

    return {
      leftDomain,
      rightIsLatency,
      rightDomain: rightIsLatency ? adjustedLatDomain : adjustedVoltDomain,
      voltDomain: adjustedVoltDomain,
      latDomain: adjustedLatDomain,
      isSinglePhaseAc,
      isDcHighPower,
      currDomain: [Math.min(0, currDomain[0]), Math.max(10, currDomain[1])] as [number, number],
      pwrDomain: [0, Math.max(2, pwrDomain[1])] as [number, number],
      tempDomain: [Math.min(0, tempDomain[0]), Math.max(50, tempDomain[1])] as [number, number],
    };
  }, [
    series,
    channels,
    channelStats.voltage,
    channelStats.latency,
    channelStats.isExiProtocolMode,
    activeFile?.powerPeakKw,
  ]);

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

  if (!activeFile) {
    return (
      <div className="p-8 text-sm text-slate-500">
        시각화할 로그 파일이 없습니다.
      </div>
    );
  }

  return (
    <div className="space-y-6">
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

          {/* Channel Toggle Segmented Controls */}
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

        {/* ISO 15118-2 EXI Decoded Session Strip */}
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
              <div className="font-semibold text-slate-800 mt-0.5 truncate" title={activeFile.vasServiceInfo ?? activeFile.evParamsSummary ?? ''}>
                {activeFile.evParamsSummary ?? activeFile.vasServiceInfo ?? '-'}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Main Integrated Charging Profile Chart */}
      <div className="bg-white border border-slate-200 rounded-lg p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              통합 충전 프로필 시계열 ({activeFile.fileName})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
              음영 구간: 실제 전력 공급 구간 · 적색 점선: 감지된 이상 이벤트 ({fileAnomalies.length}건) ·
              하단 브러시로 구간 확대 가능
            </p>
          </div>
          <div className="text-xs font-mono text-slate-500 tabular-nums">
            시계열 포인트 {series.length.toLocaleString()}개 · CP {channelStats.cpVoltage} · V2G지연{' '}
            {channelStats.latency} · 전압 {channelStats.voltage} · 전류{' '}
            {channelStats.current + channelStats.targetCurrent}
          </div>
        </div>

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
                아래 CP 제어 상태 타임라인 및 로그 샘플을 확인하거나, 상단 파일 선택기에서 충전
                계측 데이터가 포함된 다른 로그 파일을 선택해 주세요.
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
              <div className="w-full">
                <ResponsiveContainer width="100%" height={280} minWidth={0}>
                  <LineChart
                    key={`cp-${activeFile.fileId}`}
                    data={series}
                    margin={{ top: 12, right: 20, left: 16, bottom: 8 }}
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
          <div className="w-full">
            <ResponsiveContainer width="100%" height={400} minWidth={0}>
              <ComposedChart
                key={`main-${activeFile.fileId}`}
                data={series}
                margin={{ top: 12, right: 24, left: 4, bottom: 8 }}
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
                    strokeWidth={1.3}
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
                    name="전류 (A)"
                    stroke="#059669"
                    strokeWidth={2}
                    dot={showDots ? { r: 2.5 } : false}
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

                {series.length > 4 && (
                  <Brush
                    dataKey="timeLabel"
                    height={24}
                    stroke="#94A3B8"
                    fill="#F8FAFC"
                    travellerWidth={8}
                  />
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Dedicated Tabbed Single-Channel Detailed Waveform Inspector */}
      {channelStats.hasNumeric && <DetailedMetricInspector file={activeFile} />}

      {/* Secondary Split Telemetry Panels */}
      {channelStats.hasNumeric && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Electrical AC Voltage & Current Quality Chart */}
          <div className="bg-white border border-slate-200 rounded-lg p-6">
            <div className="mb-4">
              <h3 className="text-sm font-semibold text-slate-900">
                전압·전류 품질 분석{domains.isSinglePhaseAc ? ' (AC 220V ±10% 허용 밴드)' : ''}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                전압 범위: {activeFile.voltageMin ?? '-'}V ~ {activeFile.voltageMax ?? '-'}V (평균{' '}
                {activeFile.voltageAvg ?? '-'}V) ·{' '}
                {channelStats.current > 0
                  ? `최대 실측전류 ${activeFile.currentMax ?? '-'}A`
                  : `EVSE 협상 제한전류 (TargetCurrent)`}
              </p>
            </div>

            <div className="w-full">
              <ResponsiveContainer width="100%" height={260} minWidth={0}>
                <LineChart
                  key={`elec-${activeFile.fileId}`}
                  data={series}
                  margin={{ top: 8, right: 12, left: 0, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis
                    dataKey="pointIdx"
                    tickFormatter={formatXTick}
                    tick={{ fontSize: 10, fill: '#64748B', fontFamily: 'JetBrains Mono' }}
                    minTickGap={40}
                  />
                  <YAxis
                    yAxisId="volt"
                    domain={domains.voltDomain}
                    tick={{ fontSize: 10, fill: '#7C3AED', fontFamily: 'JetBrains Mono' }}
                  />
                  <YAxis
                    yAxisId="curr"
                    orientation="right"
                    domain={domains.currDomain}
                    tick={{ fontSize: 10, fill: '#059669', fontFamily: 'JetBrains Mono' }}
                  />
                  <Tooltip content={<CustomTooltip />} />
                  {domains.isSinglePhaseAc && (
                    <>
                      <ReferenceLine
                        yAxisId="volt"
                        y={242}
                        stroke="#DC2626"
                        strokeDasharray="3 3"
                        label={{
                          value: 'OVP 242V',
                          position: 'insideTopRight',
                          fontSize: 10,
                          fill: '#DC2626',
                        }}
                      />
                      <ReferenceLine
                        yAxisId="volt"
                        y={198}
                        stroke="#D97706"
                        strokeDasharray="3 3"
                        label={{
                          value: 'UVP 198V',
                          position: 'insideBottomRight',
                          fontSize: 10,
                          fill: '#D97706',
                        }}
                      />
                    </>
                  )}
                  <Line
                    yAxisId="volt"
                    type="monotone"
                    dataKey="voltage"
                    name="전압 (V)"
                    stroke="#7C3AED"
                    strokeWidth={2}
                    dot={showDots ? { r: 2.5 } : false}
                    connectNulls
                    isAnimationActive={false}
                  />
                  <Line
                    yAxisId="curr"
                    type={channelStats.current > 0 ? 'monotone' : 'stepAfter'}
                    dataKey={channelStats.current > 0 ? 'current' : 'targetCurrent'}
                    name={channelStats.current > 0 ? '전류 (A)' : 'EVSE 제한전류 (A)'}
                    stroke="#059669"
                    strokeWidth={2}
                    dot={showDots ? { r: 2.5 } : false}
                    connectNulls
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Right Split Panel: ISO 15118-21 V2G Latency & CP Pilot (when EXI-only) OR VAS Thermal & Power */}
          {channelStats.temp === 0 && channelStats.latency > 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-6">
              <div className="mb-4">
                <h3 className="text-sm font-semibold text-slate-900">
                  ISO 15118-2/21 V2G 응답지연(ms) 및 CP 파일럿(V) 추이
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                  최대 {activeFile.v2gMaxLatencyMs?.toLocaleString() ?? '-'} ms · 평균{' '}
                  {activeFile.v2gAvgLatencyMs ?? '-'} ms · 2s 초과{' '}
                  {activeFile.v2gPerfViolationCount ?? 0}건 · &gt;50ms 지연{' '}
                  {activeFile.v2gSlowRespCount ?? 0}건
                </p>
              </div>

              <div className="w-full">
                <ResponsiveContainer width="100%" height={260} minWidth={0}>
                  <ComposedChart
                    key={`lat-${activeFile.fileId}`}
                    data={series}
                    margin={{ top: 8, right: 12, left: 0, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis
                      dataKey="pointIdx"
                      tickFormatter={formatXTick}
                      tick={{ fontSize: 10, fill: '#64748B', fontFamily: 'JetBrains Mono' }}
                      minTickGap={40}
                    />
                    <YAxis
                      yAxisId="lat"
                      domain={domains.latDomain}
                      tick={{ fontSize: 10, fill: '#DC2626', fontFamily: 'JetBrains Mono' }}
                    />
                    <YAxis
                      yAxisId="cpv"
                      orientation="right"
                      domain={[0, 14]}
                      tick={{ fontSize: 10, fill: '#0891B2', fontFamily: 'JetBrains Mono' }}
                    />
                    <Tooltip content={<CustomTooltip />} />
                    <ReferenceLine
                      yAxisId="lat"
                      y={2000}
                      stroke="#DC2626"
                      strokeDasharray="4 4"
                      label={{
                        value: 'ISO 성능한계 2,000ms',
                        position: 'insideTopRight',
                        fontSize: 10,
                        fill: '#DC2626',
                      }}
                    />
                    <Area
                      yAxisId="cpv"
                      type="stepAfter"
                      dataKey="cpVoltage"
                      name="CP 파일럿 (V)"
                      stroke="#0891B2"
                      fill="#0891B2"
                      fillOpacity={0.08}
                      strokeWidth={1.8}
                      dot={false}
                      connectNulls
                      isAnimationActive={false}
                    />
                    <Line
                      yAxisId="lat"
                      type="monotone"
                      dataKey="v2gLatencyMs"
                      name="V2G 응답지연 (ms)"
                      stroke="#DC2626"
                      strokeWidth={1.8}
                      dot={false}
                      connectNulls
                      isAnimationActive={false}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-lg p-6">
              <div className="mb-4">
                <h3 className="text-sm font-semibold text-slate-900">
                  VAS BatteryData 열 특성 및 충전 전력 추이
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                  배터리 온도: {activeFile.battTempMin ?? '-'}°C ~ {activeFile.battTempMax ?? '-'}°C ·
                  평균 SOH: {activeFile.sohAvg !== null ? `${activeFile.sohAvg}%` : '-'} · VAS 수신:{' '}
                  {activeFile.vasPacketCount.toLocaleString()}건
                </p>
              </div>

              <div className="w-full">
                <ResponsiveContainer width="100%" height={260} minWidth={0}>
                  <ComposedChart
                    key={`vas-${activeFile.fileId}`}
                    data={series}
                    margin={{ top: 8, right: 12, left: 0, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis
                      dataKey="pointIdx"
                      tickFormatter={formatXTick}
                      tick={{ fontSize: 10, fill: '#64748B', fontFamily: 'JetBrains Mono' }}
                      minTickGap={40}
                    />
                    <YAxis
                      yAxisId="temp"
                      domain={domains.tempDomain}
                      tick={{ fontSize: 10, fill: '#E11D48', fontFamily: 'JetBrains Mono' }}
                    />
                    <YAxis
                      yAxisId="pwr"
                      orientation="right"
                      domain={domains.pwrDomain}
                      tick={{ fontSize: 10, fill: '#D97706', fontFamily: 'JetBrains Mono' }}
                    />
                    <Tooltip content={<CustomTooltip />} />
                    <ReferenceLine
                      yAxisId="temp"
                      y={45}
                      stroke="#D97706"
                      strokeDasharray="3 3"
                      label={{
                        value: '주의 45°C',
                        position: 'insideTopRight',
                        fontSize: 10,
                        fill: '#D97706',
                      }}
                    />
                    <Area
                      yAxisId="pwr"
                      type="monotone"
                      dataKey="powerKw"
                      stroke="#D97706"
                      fill="#D97706"
                      fillOpacity={0.1}
                      strokeWidth={1.8}
                      dot={false}
                      connectNulls
                      isAnimationActive={false}
                    />
                    <Line
                      yAxisId="temp"
                      type="monotone"
                      dataKey="batteryTemp"
                      stroke="#E11D48"
                      strokeWidth={2.2}
                      dot={showDots ? { r: 2.5 } : false}
                      connectNulls
                      isAnimationActive={false}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
