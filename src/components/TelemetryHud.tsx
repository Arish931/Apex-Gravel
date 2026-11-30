import React from 'react';
import type { TransmissionMode } from '../game/stages';
import type { PaceNote } from '../game/trackMath';

export interface MinimapData {
  pathD: string;
  startPt: { x: number; y: number };
  finishPt: { x: number; y: number };
}

export interface HudLiveRefs {
  timerRef: React.RefObject<HTMLDivElement | null>;
  pctRef: React.RefObject<HTMLSpanElement | null>;
  progressFillRef: React.RefObject<HTMLDivElement | null>;
  splitRef: React.RefObject<HTMLDivElement | null>;
  gearRef: React.RefObject<HTMLDivElement | null>;
  speedRef: React.RefObject<HTMLDivElement | null>;
  surfaceTagRef: React.RefObject<HTMLSpanElement | null>;
  boostRef: React.RefObject<HTMLSpanElement | null>;
  tempValRef: React.RefObject<HTMLSpanElement | null>;
  tempWarnRef: React.RefObject<HTMLSpanElement | null>;
  rpmBarRef: React.RefObject<HTMLDivElement | null>;
  throttleBarRef: React.RefObject<HTMLDivElement | null>;
  brakeBarRef: React.RefObject<HTMLDivElement | null>;
  handbrakeBarRef: React.RefObject<HTMLDivElement | null>;
  clutchBarRef: React.RefObject<HTMLDivElement | null>;
  steerThumbRef: React.RefObject<HTMLDivElement | null>;
  dmgRadRef: React.RefObject<SVGRectElement | null>;
  dmgSteerRef: React.RefObject<SVGLineElement | null>;
  dmgTire1Ref: React.RefObject<SVGRectElement | null>;
  dmgTire2Ref: React.RefObject<SVGRectElement | null>;
  dmgSuspRef: React.RefObject<SVGRectElement | null>;
  minimapCarRef: React.RefObject<SVGGElement | null>;
}

interface TelemetryHudProps {
  stageName: string;
  countdownText: string | null;
  paceNote: { note: PaceNote; text: string } | null;
  minimap: MinimapData | null;
  wipersOn: boolean;
  muted: boolean;
  camMode: number;
  transmission: TransmissionMode;
  refs: HudLiveRefs;
  onToggleWipers: () => void;
  onToggleMute: () => void;
  onToggleTransmission: () => void;
  onCycleCamera: () => void;
  onRecover: () => void;
  onPause: () => void;
}

export const TelemetryHud: React.FC<TelemetryHudProps> = ({
  stageName,
  countdownText,
  paceNote,
  minimap,
  wipersOn,
  muted,
  camMode,
  transmission,
  refs,
  onToggleWipers,
  onToggleMute,
  onToggleTransmission,
  onCycleCamera,
  onRecover,
  onPause,
}) => {
  const sev = paceNote?.note.sev ?? 6;
  const sevBorder = sev >= 5 ? 'border-[#16c765]' : sev >= 3 ? 'border-[#ffb800]' : 'border-[#ff2e43]';
  const sevBg =
    sev >= 5 ? 'bg-[#16c765] text-[#0b0d10]' : sev >= 3 ? 'bg-[#ffb800] text-[#0b0d10]' : 'bg-[#ff2e43] text-white';

  const arrowPath =
    paceNote?.note.dir === 'LEFT'
      ? 'M28 33 L28 18 Q28 11 19 11 L10 11 M10 11 L17 5 M10 11 L17 17'
      : paceNote?.note.dir === 'RIGHT'
        ? 'M12 33 L12 18 Q12 11 21 11 L30 11 M30 11 L23 5 M30 11 L23 17'
        : 'M20 34 L20 10 M20 10 L11 19 M20 10 L29 19';

  const camLabels = ['CHASE', 'HOOD', 'COCKPIT'];

  return (
    <div className="fixed inset-0 z-15 pointer-events-none select-none">
      {/* Top-Left Stage Progress & Timer */}
      <div className="hud-panel absolute top-4 left-4 w-[248px] px-3.5 py-2.5 rounded">
        <div className="flex justify-between font-mono-num text-[10px] text-[#98a2b3] mb-1">
          <span className="truncate max-w-[180px]">{stageName}</span>
          <span ref={refs.pctRef}>0%</span>
        </div>
        <div className="h-1.5 bg-white/15 rounded-sm overflow-hidden mb-2">
          <div
            ref={refs.progressFillRef}
            className="h-full bg-[#ff4d00] transition-[width] duration-100 ease-linear"
            style={{ width: '0%' }}
          />
        </div>
        <div className="flex justify-between items-baseline">
          <div ref={refs.timerRef} className="font-mono-num text-2xl font-extrabold tracking-wide text-white">
            00:00.00
          </div>
          <div
            ref={refs.splitRef}
            className="font-mono-num text-xs font-bold px-1.5 py-0.5 rounded opacity-0 transition-opacity duration-200"
          >
            +0.00s
          </div>
        </div>
      </div>

      {/* Big Live Stage Track Map */}
      {minimap && (
        <div
          data-testid="track-map"
          className="hud-panel absolute top-[116px] left-4 w-[216px] p-2.5 rounded"
        >
          <div className="flex items-center justify-between font-mono-num text-[10px] text-[#98a2b3] tracking-wider mb-1">
            <span>STAGE MAP</span>
            <span className="text-[#ff4d00]">GPS LIVE</span>
          </div>
          <svg viewBox="0 0 200 200" className="w-[196px] h-[196px] block mx-auto" aria-label="Live Stage Track Map">
            <rect
              x="2"
              y="2"
              width="196"
              height="196"
              rx="6"
              fill="rgba(10, 12, 16, 0.72)"
              stroke="rgba(255,255,255,0.08)"
              strokeWidth="1"
            />
            {/* Road casing */}
            <path
              d={minimap.pathD}
              fill="none"
              stroke="rgba(255,255,255,0.22)"
              strokeWidth="8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {/* Inner racing line */}
            <path
              d={minimap.pathD}
              fill="none"
              stroke="#dbe3ee"
              strokeWidth="3.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {/* Start marker */}
            <circle cx={minimap.startPt.x} cy={minimap.startPt.y} r="5.5" fill="#16c765" stroke="#0b0d10" strokeWidth="1.5" />
            {/* Finish checkered target */}
            <circle cx={minimap.finishPt.x} cy={minimap.finishPt.y} r="6" fill="#ff2e43" stroke="#ffffff" strokeWidth="1.8" />
            {/* Live Player Car Marker */}
            <g ref={refs.minimapCarRef} transform={`translate(${minimap.startPt.x}, ${minimap.startPt.y}) rotate(0)`}>
              <circle r="8.5" fill="rgba(255,77,0,0.28)" />
              <polygon points="0,-8 6,6 0,3 -6,6" fill="#ff4d00" stroke="#ffffff" strokeWidth="1.5" />
            </g>
          </svg>
        </div>
      )}

      {/* Top-Center Co-Driver Pace Note Display */}
      <div
        aria-live="polite"
        className={`hud-panel absolute top-4 left-1/2 -translate-x-1/2 flex items-center gap-3.5 px-4 py-2.5 rounded border-2 min-w-[260px] ${sevBorder}`}
      >
        <div className="w-11 h-11 flex items-center justify-center bg-white/6 rounded">
          <svg viewBox="0 0 40 40" width="32" height="32" aria-hidden="true">
            <path
              d={arrowPath}
              fill="none"
              stroke="#ffffff"
              strokeWidth="4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
        <div className={`font-mono-num text-2xl font-extrabold leading-none px-2.5 py-1.5 rounded ${sevBg}`}>
          {paceNote?.note.hazards.includes('FINISH') ? 'FIN' : sev}
        </div>
        <div className="flex flex-col">
          <div className="font-display text-xl font-bold uppercase leading-tight text-white">
            {paceNote?.text ?? 'FLAT CREST'}
          </div>
          {paceNote && paceNote.note.hazards.length > 0 && (
            <div className="flex gap-1.5 mt-0.5">
              {paceNote.note.hazards.map((h) => (
                <span
                  key={h}
                  className="font-mono-num text-[10px] font-extrabold px-1.5 py-0.5 rounded-sm bg-[#ff4d00] text-white tracking-wider"
                >
                  {h}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Top-Right Compact Utility Controls (2-row right cluster prevents center pace-note overlap) */}
      <div className="absolute top-4 right-4 grid grid-cols-3 gap-1.5 pointer-events-auto">
        <button
          type="button"
          tabIndex={-1}
          aria-label="Toggle Transmission [M]"
          onClick={(e) => {
            e.currentTarget.blur();
            onToggleTransmission();
          }}
          className={`hud-panel px-2 py-1.5 rounded text-[10px] font-mono-num font-bold cursor-pointer transition-colors ${
            transmission === 'manual' ? 'border-[#ff4d00] text-[#ff4d00]' : 'text-white hover:border-[#ff4d00]'
          }`}
        >
          {transmission === 'auto' ? 'AUTO' : 'MANUAL'} [M]
        </button>
        <button
          type="button"
          tabIndex={-1}
          aria-label="Toggle Wipers [F]"
          onClick={(e) => {
            e.currentTarget.blur();
            onToggleWipers();
          }}
          className={`hud-panel px-2 py-1.5 rounded text-[10px] font-mono-num font-bold cursor-pointer transition-colors ${
            wipersOn ? 'border-[#ff4d00] text-[#ff4d00]' : 'text-white hover:border-[#ff4d00]'
          }`}
        >
          WIPER [F]
        </button>
        <button
          type="button"
          tabIndex={-1}
          aria-label="Cycle Camera [C]"
          onClick={(e) => {
            e.currentTarget.blur();
            onCycleCamera();
          }}
          className="hud-panel px-2 py-1.5 rounded text-[10px] font-mono-num font-bold text-white hover:border-[#ff4d00] cursor-pointer"
        >
          {camLabels[camMode]} [C]
        </button>
        <button
          type="button"
          tabIndex={-1}
          aria-label="Recover Car [R]"
          onClick={(e) => {
            e.currentTarget.blur();
            onRecover();
          }}
          className="hud-panel px-2 py-1.5 rounded text-[10px] font-mono-num font-bold text-white hover:border-[#ff4d00] cursor-pointer"
        >
          RESET [R]
        </button>
        <button
          type="button"
          tabIndex={-1}
          aria-label="Toggle Mute [N]"
          onClick={(e) => {
            e.currentTarget.blur();
            onToggleMute();
          }}
          className="hud-panel px-2 py-1.5 rounded text-[10px] font-mono-num font-bold text-white hover:border-[#ff4d00] cursor-pointer"
        >
          {muted ? 'MUTE' : 'SND'} [N]
        </button>
        <button
          type="button"
          tabIndex={-1}
          aria-label="Pause Stage [Esc]"
          onClick={(e) => {
            e.currentTarget.blur();
            onPause();
          }}
          className="hud-panel px-2 py-1.5 rounded text-[10px] font-mono-num font-bold text-white hover:border-[#ff4d00] cursor-pointer"
        >
          PAUSE [ESC]
        </button>
      </div>

      {/* Countdown Readout */}
      {countdownText && (
        <div
          className="absolute top-[34%] left-1/2 -translate-x-1/2 -translate-y-1/2 font-mono-num text-7xl md:text-8xl font-extrabold text-[#ff4d00] tracking-wider"
          style={{ textShadow: '0 0 32px rgba(255,77,0,0.65)' }}
        >
          {countdownText}
        </div>
      )}

      {/* Bottom-Left Input Telemetry */}
      <div className="hud-panel absolute left-4 bottom-4 w-[228px] px-3.5 py-2.5 rounded">
        <div className="flex gap-2 h-12 items-end mb-2">
          <div className="flex-1 flex flex-col items-center h-full">
            <div className="flex-1 w-full bg-white/10 rounded-sm flex items-end overflow-hidden">
              <div ref={refs.throttleBarRef} className="w-full bg-[#16c765]" style={{ height: '0%' }} />
            </div>
            <div className="font-mono-num text-[9px] text-[#98a2b3] mt-1">THR</div>
          </div>
          <div className="flex-1 flex flex-col items-center h-full">
            <div className="flex-1 w-full bg-white/10 rounded-sm flex items-end overflow-hidden">
              <div ref={refs.brakeBarRef} className="w-full bg-[#ff2e43]" style={{ height: '0%' }} />
            </div>
            <div className="font-mono-num text-[9px] text-[#98a2b3] mt-1">BRK</div>
          </div>
          <div className="flex-1 flex flex-col items-center h-full">
            <div className="flex-1 w-full bg-white/10 rounded-sm flex items-end overflow-hidden">
              <div ref={refs.handbrakeBarRef} className="w-full bg-[#ff4d00]" style={{ height: '0%' }} />
            </div>
            <div className="font-mono-num text-[9px] text-[#98a2b3] mt-1">HBK</div>
          </div>
          <div className="flex-1 flex flex-col items-center h-full">
            <div className="flex-1 w-full bg-white/10 rounded-sm flex items-end overflow-hidden">
              <div ref={refs.clutchBarRef} className="w-full bg-[#00d1ff]" style={{ height: '0%' }} />
            </div>
            <div className="font-mono-num text-[9px] text-[#98a2b3] mt-1">CLT</div>
          </div>
        </div>
        <div className="h-2 bg-white/10 rounded-full relative">
          <div
            ref={refs.steerThumbRef}
            className="absolute -top-0.5 w-3.5 h-3 bg-[#ff4d00] rounded-sm -translate-x-1/2"
            style={{ left: '50%' }}
          />
        </div>
        <div className="mt-2 font-mono-num text-[10px] text-[#98a2b3] flex justify-between">
          <span>SHIFT CLUTCH</span>
          <span>Q/E SHIFT</span>
        </div>
      </div>

      {/* Bottom-Right Telemetry Cluster */}
      <div className="hud-panel absolute right-4 bottom-4 w-[320px] px-4 py-3 rounded">
        <div ref={refs.rpmBarRef} className="grid grid-cols-16 gap-0.5 mb-2.5">
          {Array.from({ length: 16 }).map((_, idx) => (
            <div key={idx} className="h-2 bg-white/12 rounded-[1px]" />
          ))}
        </div>

        <div className="flex items-center justify-between gap-2.5">
          <div className="relative w-16 h-16 flex flex-col items-center justify-center bg-[#ff4d00]/15 border-2 border-[#ff4d00] rounded text-white">
            <div ref={refs.gearRef} className="font-mono-num text-3xl font-extrabold leading-none">
              1
            </div>
            <span className="font-mono-num text-[9px] font-bold tracking-widest text-[#ff4d00] mt-0.5">
              {transmission === 'auto' ? 'AT' : 'MT'}
            </span>
          </div>

          <svg viewBox="0 0 60 95" width="42" height="64" aria-label="Chassis Damage Silhouette">
            <rect
              x="13"
              y="8"
              width="34"
              height="78"
              rx="8"
              fill="none"
              stroke="rgba(255,255,255,0.22)"
              strokeWidth="1.5"
            />
            <rect ref={refs.dmgRadRef} x="19" y="10" width="22" height="7" rx="1" fill="#16C765" />
            <line ref={refs.dmgSteerRef} x1="11" y1="24" x2="49" y2="24" stroke="#16C765" strokeWidth="3" />
            <rect ref={refs.dmgTire1Ref} x="7" y="18" width="6" height="14" rx="2" fill="#16C765" />
            <rect ref={refs.dmgTire2Ref} x="47" y="18" width="6" height="14" rx="2" fill="#16C765" />
            <rect ref={refs.dmgSuspRef} x="21" y="42" width="18" height="20" rx="2" fill="#16C765" />
          </svg>

          <div className="text-right flex-1">
            <div ref={refs.speedRef} className="font-mono-num text-4xl font-extrabold leading-none text-white">
              0
            </div>
            <div className="font-mono-num text-[11px] text-[#98a2b3] tracking-widest mt-1">
              KM/H · <span ref={refs.surfaceTagRef}>GRAVEL</span>
            </div>
          </div>
        </div>

        <div className="flex justify-between items-center mt-2 pt-1.5 border-t border-white/10 font-mono-num text-[11px]">
          <span ref={refs.tempWarnRef} className="text-[#98a2b3]">
            TEMP: <span ref={refs.tempValRef}>88°C</span>
          </span>
          <span ref={refs.boostRef} className="text-[#06b6d4]">
            BOOST: 0.0 BAR
          </span>
        </div>
      </div>
    </div>
  );
};
