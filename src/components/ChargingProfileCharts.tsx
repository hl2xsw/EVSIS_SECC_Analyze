import React, { useMemo, useState } from 'react';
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
}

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
    <div className="bg-white border border-slate-300 rounded-md p-3 text-xs shadow-sm min-w-[230px]">
      <div className="font-mono font-semibold text-slate-900 pb-1.5 mb-2 border-b border-slate-100 flex items-center justify-between gap-4">
        <span>{pt.fullTimeStr}</span>
        <span className={pt.isCharging ? 'text-emerald-700' : 'text-slate-500'}>
          {pt.isCharging ? '충전 중' : '대기/종료'}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-x-4 gap-y-1 font-mono tabular-nums">
        <span className="text-slate-500">SOC</span>
        <span className="text-right font-semibold text-sky-700">
          {pt.soc !== null ? `${pt.soc.toFixed(1)} %` : '-'}
        </span>

        <span className="text-slate-500">전압 (AC)</span>
        <span className="text-right font-semibold text-violet-700">
          {pt.voltage !== null ? `${pt.voltage.toFixed(1)} V` : '-'}
        </span>

        <span className="text-slate-500">전류 (AC)</span>
        <span className="text-right font-semibold text-emerald-700">
          {pt.current !== null ? `${pt.current.toFixed(1)} A` : '-'}
        </span>

        <span className="text-slate-500">전력</span>
        <span className="text-right font-semibold text-amber-700">
          {pt.powerKw !== null ? `${pt.powerKw.toFixed(2)} kW` : '-'}
        </span>

        <span className="text-slate-500">누적 전력량</span>
        <span className="text-right text-slate-800">
          {pt.energyKwh !== null ? `${pt.energyKwh.toFixed(3)} kWh` : '-'}
        </span>

        <span className="text-slate-500">배터리 온도</span>
        <span className="text-right text-rose-700">
          {pt.batteryTemp !== null ? `${pt.batteryTemp.toFixed(1)} °C` : '-'}
        </span>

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

  const [channels, setChannels] = useState<ChannelState>({
    soc: true,
    voltage: true,
    current: true,
    powerKw: true,
    batteryTemp: false,
  });

  const toggleChannel = (key: keyof ChannelState) => {
    setChannels((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const fileAnomalies = useMemo(() => {
    if (!activeFile) return [];
    return anomalies.filter((a) => a.fileId === activeFile.fileId);
  }, [anomalies, activeFile]);

  const chargeWindowLabels = useMemo(() => {
    if (!activeFile || activeFile.chartSeries.length === 0) return null;
    const pts = activeFile.chartSeries;
    let firstLabel: string | null = null;
    let lastLabel: string | null = null;
    for (const p of pts) {
      if (p.isCharging) {
        if (!firstLabel) firstLabel = p.timeLabel;
        lastLabel = p.timeLabel;
      }
    }
    if (!firstLabel || !lastLabel || firstLabel === lastLabel) return null;
    return { start: firstLabel, end: lastLabel };
  }, [activeFile]);

  const anomalyMarkers = useMemo(() => {
    if (!activeFile) return [];
    const seen = new Set<string>();
    return activeFile.chartSeries
      .filter((p) => {
        if (!p.hasAnomaly || seen.has(p.timeLabel)) return false;
        seen.add(p.timeLabel);
        return true;
      })
      .slice(0, 12);
  }, [activeFile]);

  if (!activeFile) {
    return (
      <div className="p-8 text-sm text-slate-500">
        시각화할 로그 파일이 없습니다.
      </div>
    );
  }

  const series = activeFile.chartSeries;

  return (
    <div className="space-y-6">
      {/* Control Toolbar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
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
                ? `${activeFile.socStart}% → ${activeFile.socEnd}% (Δ+${activeFile.socDelta}%)`
                : '미수신'}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              충전량: {activeFile.energyKwh !== null ? `${activeFile.energyKwh.toFixed(2)} kWh` : '-'}
            </span>
          </div>
        </div>

        {/* Channel Toggle Segmented Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { key: 'soc', label: 'SOC (%)', dot: '#0284C7' },
              { key: 'voltage', label: '전압 (V)', dot: '#7C3AED' },
              { key: 'current', label: '전류 (A)', dot: '#059669' },
              { key: 'powerKw', label: '전력 (kW)', dot: '#D97706' },
              { key: 'batteryTemp', label: '온도 (°C)', dot: '#E11D48' },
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
              </button>
            );
          })}
        </div>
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
            포인트 {series.length.toLocaleString()}개 (LTTB 최적화)
          </div>
        </div>

        {series.length < 2 ? (
          <div className="h-72 flex items-center justify-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-md">
            이 파일에는 시계열 그래프로 표시할 전압·전류·SOC 데이터가 충분하지 않습니다.
          </div>
        ) : (
          <div className="h-[400px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={series} margin={{ top: 12, right: 20, left: 4, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis
                  dataKey="timeLabel"
                  tick={{ fontSize: 11, fill: '#64748B', fontFamily: 'JetBrains Mono' }}
                  minTickGap={36}
                />
                <YAxis
                  yAxisId="left"
                  domain={[0, 100]}
                  tick={{ fontSize: 11, fill: '#0284C7', fontFamily: 'JetBrains Mono' }}
                  label={{
                    value: 'SOC(%) · 전류(A) · 전력(kW×10)',
                    angle: -90,
                    position: 'insideLeft',
                    style: { fontSize: 11, fill: '#64748B' },
                  }}
                />
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  domain={[180, 260]}
                  tick={{ fontSize: 11, fill: '#7C3AED', fontFamily: 'JetBrains Mono' }}
                  label={{
                    value: 'AC 전압 (V)',
                    angle: 90,
                    position: 'insideRight',
                    style: { fontSize: 11, fill: '#7C3AED' },
                  }}
                />
                <Tooltip content={<CustomTooltip />} />

                {chargeWindowLabels && (
                  <ReferenceArea
                    yAxisId="left"
                    x1={chargeWindowLabels.start}
                    x2={chargeWindowLabels.end}
                    fill="#0284C7"
                    fillOpacity={0.05}
                  />
                )}

                {anomalyMarkers.map((m, idx) => (
                  <ReferenceLine
                    key={`${m.timeLabel}-${idx}`}
                    yAxisId="left"
                    x={m.timeLabel}
                    stroke="#DC2626"
                    strokeDasharray="4 4"
                    strokeWidth={1.3}
                  />
                ))}

                {channels.soc && (
                  <Area
                    yAxisId="left"
                    type="monotone"
                    dataKey="soc"
                    name="SOC (%)"
                    stroke="#0284C7"
                    strokeWidth={2.4}
                    fill="#0284C7"
                    fillOpacity={0.08}
                    dot={false}
                    connectNulls
                    isAnimationActive={false}
                  />
                )}
                {channels.current && (
                  <Line
                    yAxisId="left"
                    type="monotone"
                    dataKey="current"
                    name="전류 (A)"
                    stroke="#059669"
                    strokeWidth={2}
                    dot={false}
                    connectNulls
                    isAnimationActive={false}
                  />
                )}
                {channels.powerKw && (
                  <Line
                    yAxisId="left"
                    type="monotone"
                    dataKey={(d: TelemetryPoint) =>
                      d.powerKw !== null ? Number((d.powerKw * 10).toFixed(2)) : null
                    }
                    name="전력 (kW × 10)"
                    stroke="#D97706"
                    strokeWidth={1.7}
                    strokeDasharray="5 3"
                    dot={false}
                    connectNulls
                    isAnimationActive={false}
                  />
                )}
                {channels.batteryTemp && (
                  <Line
                    yAxisId="left"
                    type="monotone"
                    dataKey="batteryTemp"
                    name="배터리 온도 (°C)"
                    stroke="#E11D48"
                    strokeWidth={1.8}
                    dot={false}
                    connectNulls
                    isAnimationActive={false}
                  />
                )}
                {channels.voltage && (
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="voltage"
                    name="AC 전압 (V)"
                    stroke="#7C3AED"
                    strokeWidth={1.8}
                    dot={false}
                    connectNulls
                    isAnimationActive={false}
                  />
                )}

                <Brush
                  dataKey="timeLabel"
                  height={24}
                  stroke="#94A3B8"
                  fill="#F8FAFC"
                  travellerWidth={8}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Secondary Split Telemetry Panels */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Electrical AC Voltage & Current Quality Chart */}
        <div className="bg-white border border-slate-200 rounded-lg p-6">
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-slate-900">
              AC 계통 전압·전류 품질 분석 (220V ±10% 허용 밴드)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
              전압 범위: {activeFile.voltageMin ?? '-'}V ~ {activeFile.voltageMax ?? '-'}V (평균{' '}
              {activeFile.voltageAvg ?? '-'}V) · 최대 전류 {activeFile.currentMax ?? '-'}A
            </p>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={series} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis
                  dataKey="timeLabel"
                  tick={{ fontSize: 10, fill: '#64748B', fontFamily: 'JetBrains Mono' }}
                  minTickGap={40}
                />
                <YAxis
                  yAxisId="volt"
                  domain={[185, 255]}
                  tick={{ fontSize: 10, fill: '#7C3AED', fontFamily: 'JetBrains Mono' }}
                />
                <YAxis
                  yAxisId="curr"
                  orientation="right"
                  domain={[0, 40]}
                  tick={{ fontSize: 10, fill: '#059669', fontFamily: 'JetBrains Mono' }}
                />
                <Tooltip content={<CustomTooltip />} />
                <ReferenceLine
                  yAxisId="volt"
                  y={242}
                  stroke="#DC2626"
                  strokeDasharray="3 3"
                  label={{ value: 'OVP 242V', position: 'insideTopRight', fontSize: 10, fill: '#DC2626' }}
                />
                <ReferenceLine
                  yAxisId="volt"
                  y={198}
                  stroke="#D97706"
                  strokeDasharray="3 3"
                  label={{ value: 'UVP 198V', position: 'insideBottomRight', fontSize: 10, fill: '#D97706' }}
                />
                <Line
                  yAxisId="volt"
                  type="monotone"
                  dataKey="voltage"
                  stroke="#7C3AED"
                  strokeWidth={2}
                  dot={false}
                  connectNulls
                  isAnimationActive={false}
                />
                <Line
                  yAxisId="curr"
                  type="monotone"
                  dataKey="current"
                  stroke="#059669"
                  strokeWidth={2}
                  dot={false}
                  connectNulls
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* VAS BatteryData Thermal & Power Profile */}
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

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={series} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis
                  dataKey="timeLabel"
                  tick={{ fontSize: 10, fill: '#64748B', fontFamily: 'JetBrains Mono' }}
                  minTickGap={40}
                />
                <YAxis
                  yAxisId="temp"
                  domain={[0, 60]}
                  tick={{ fontSize: 10, fill: '#E11D48', fontFamily: 'JetBrains Mono' }}
                />
                <YAxis
                  yAxisId="pwr"
                  orientation="right"
                  domain={[0, 9]}
                  tick={{ fontSize: 10, fill: '#D97706', fontFamily: 'JetBrains Mono' }}
                />
                <Tooltip content={<CustomTooltip />} />
                <ReferenceLine
                  yAxisId="temp"
                  y={45}
                  stroke="#D97706"
                  strokeDasharray="3 3"
                  label={{ value: '주의 45°C', position: 'insideTopRight', fontSize: 10, fill: '#D97706' }}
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
                  dot={false}
                  connectNulls
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
};
