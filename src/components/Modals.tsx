import React, { useEffect, useRef, useState } from 'react';
import { formatStageTime, type PlayMode } from '../game/stages';

interface ControlsModalProps {
  inputType: 'KEYBOARD' | 'GAMEPAD';
  onClose: () => void;
}

export const ControlsModal: React.FC<ControlsModalProps> = ({ inputType, onClose }) => {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Controls and Input Bindings"
      className="fixed inset-0 z-30 flex items-center justify-center p-5"
      style={{ background: 'rgba(11, 13, 17, 0.84)' }}
    >
      <div className="carbon-box rounded w-full max-w-[490px] p-6">
        <div className="flex items-center justify-between border-b border-white/12 pb-2.5 mb-3">
          <span className="font-mono-num text-xs font-bold tracking-widest text-[#ff4d00]">
            CONTROLS &amp; INPUT BINDINGS
          </span>
          <span className="font-mono-num text-xs font-bold text-[#16c765]">{inputType}</span>
        </div>

        <table className="w-full border-collapse font-mono-num text-xs mb-4">
          <tbody>
            {[
              ['Accelerate / Brake', 'W / S or ↑ / ↓'],
              ['Steer Left / Right', 'A / D or ← / →'],
              ['Clutch (Launch / Clutch-Kick)', 'LEFT SHIFT'],
              ['Handbrake (Flick)', 'SPACE'],
              ['Sequential Shift Up / Down', 'E / Q'],
              ['Toggle Auto / Manual', 'M'],
              ['Windshield Wipers', 'F or V'],
              ['Cycle Camera (Chase / Hood / Cockpit)', 'C'],
              ['Recover Car to Track', 'R'],
              ['Mute Audio', 'N'],
              ['Pause Stage', 'ESC / P'],
              ['Gamepad', 'Left Stick, RT/LT, X/A Handbrake'],
            ].map(([label, keys]) => (
              <tr key={label} className="border-b border-white/10">
                <td className="py-2 text-[#cbd5e1]">{label}</td>
                <td className="py-2 text-right text-white font-bold">{keys}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <button
          type="button"
          onClick={onClose}
          className="rally-btn rally-btn-primary w-full py-2.5 px-4 text-sm"
        >
          Close
        </button>
      </div>
    </div>
  );
};

interface PauseModalProps {
  onResume: () => void;
  onRestart: () => void;
  onControls: () => void;
  onQuitMenu: () => void;
}

export const PauseModal: React.FC<PauseModalProps> = ({
  onResume,
  onRestart,
  onControls,
  onQuitMenu,
}) => {
  const [holdPct, setHoldPct] = useState(0);
  const timerRef = useRef<number | null>(null);

  const stopHold = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setHoldPct(0);
  };

  const startHold = () => {
    stopHold();
    const start = performance.now();
    timerRef.current = window.setInterval(() => {
      const pct = Math.min(100, ((performance.now() - start) / 1200) * 100);
      setHoldPct(pct);
      if (pct >= 100) {
        stopHold();
        onRestart();
      }
    }, 20);
  };

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
    };
  }, []);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Stage Paused"
      className="fixed inset-0 z-30 flex items-center justify-center p-5"
      style={{ background: 'rgba(11, 13, 17, 0.84)' }}
    >
      <div className="carbon-box rounded w-full max-w-[460px] p-6">
        <h2 className="font-display text-3xl font-bold uppercase text-white mb-1">
          Stage <span className="text-[#ff4d00]">Paused</span>
        </h2>
        <p className="text-sm text-[#98a2b3] mb-5">
          Telemetry frozen. Hold Restart for 1.2s to confirm resetting stage progress.
        </p>
        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onResume}
            className="rally-btn rally-btn-primary px-4 py-3 text-base flex items-center justify-between"
          >
            <span>Resume Stage</span>
            <span className="kbd-key">ESC</span>
          </button>

          <button
            type="button"
            onMouseDown={startHold}
            onMouseUp={stopHold}
            onMouseLeave={stopHold}
            onTouchStart={startHold}
            onTouchEnd={stopHold}
            className="rally-btn relative overflow-hidden px-4 py-3 text-base flex items-center justify-between"
          >
            <span
              className="absolute left-0 top-0 bottom-0 bg-[#ff2e43]/55 pointer-events-none"
              style={{ width: `${holdPct}%` }}
            />
            <span className="relative z-10">Hold to Restart Stage</span>
            <span className="relative z-10 font-mono-num text-xs">1.2s</span>
          </button>

          <button type="button" onClick={onControls} className="rally-btn px-4 py-3 text-base text-left">
            View Controls
          </button>
          <button type="button" onClick={onQuitMenu} className="rally-btn px-4 py-3 text-base text-left">
            Exit to Main Menu
          </button>
        </div>
      </div>
    </div>
  );
};

export interface StageResultSnapshot {
  stageName: string;
  playMode: PlayMode;
  stageTime: number;
  targetTime: number;
  sectorSplits: [number | null, number | null];
  radiatorHealth: number;
  steeringHealth: number;
  tireStatus: string;
  rewardEarned: number;
  rewardBreakdown: { basePay: number; timeBonus: number; cleanBonus: number };
  creditsAfter: number;
  hasNextChampStage: boolean;
}

interface ResultsModalProps {
  result: StageResultSnapshot;
  onRetry: () => void;
  onNext: () => void;
}

export const ResultsModal: React.FC<ResultsModalProps> = ({ result, onRetry, onNext }) => {
  const diff = result.stageTime - result.targetTime;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Stage Results"
      className="fixed inset-0 z-30 flex items-center justify-center p-5"
      style={{ background: 'rgba(11, 13, 17, 0.86)' }}
    >
      <div className="carbon-box rounded w-full max-w-[490px] p-6">
        <div className="font-mono-num text-xs font-bold tracking-widest text-[#ff4d00] mb-1">
          {result.playMode === 'championship' ? 'CHAMPIONSHIP STAGE COMPLETE' : 'STAGE COMPLETE'}
        </div>
        <h2 className="font-display text-3xl font-bold uppercase text-white mb-4">
          {result.stageName}
        </h2>

        <table className="w-full border-collapse font-mono-num text-xs mb-5">
          <thead>
            <tr className="border-b border-white/15 text-[#98a2b3]">
              <th className="py-2 text-left">METRIC</th>
              <th className="py-2 text-right">RESULT</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-white/10">
              <td className="py-2">TOTAL STAGE TIME</td>
              <td className="py-2 text-right font-bold text-[#ff4d00]">{formatStageTime(result.stageTime)}</td>
            </tr>
            <tr className="border-b border-white/10">
              <td className="py-2">VS TARGET TIME</td>
              <td className={`py-2 text-right font-bold ${diff <= 0 ? 'text-[#16c765]' : 'text-[#ff2e43]'}`}>
                {diff <= 0 ? '' : '+'}
                {diff.toFixed(2)}s
              </td>
            </tr>
            <tr className="border-b border-white/10">
              <td className="py-2">SECTOR 1 SPLIT</td>
              <td className="py-2 text-right">
                {result.sectorSplits[0] !== null
                  ? `${result.sectorSplits[0] >= 0 ? '+' : ''}${result.sectorSplits[0].toFixed(2)}s`
                  : '--'}
              </td>
            </tr>
            <tr className="border-b border-white/10">
              <td className="py-2">SECTOR 2 SPLIT</td>
              <td className="py-2 text-right">
                {result.sectorSplits[1] !== null
                  ? `${result.sectorSplits[1] >= 0 ? '+' : ''}${result.sectorSplits[1].toFixed(2)}s`
                  : '--'}
              </td>
            </tr>
            <tr className="border-b border-white/10">
              <td className="py-2">RADIATOR / COOLING</td>
              <td className="py-2 text-right">{result.radiatorHealth}% HEALTH</td>
            </tr>
            <tr className="border-b border-white/10">
              <td className="py-2">STEERING / TIRES</td>
              <td className="py-2 text-right">
                {result.steeringHealth}% / {result.tireStatus}
              </td>
            </tr>
            <tr className="border-b border-white/10">
              <td className="py-2 text-[#16c765] font-bold">PRIZE MONEY EARNED</td>
              <td className="py-2 text-right font-bold text-[#16c765]">
                +${result.rewardEarned.toLocaleString()} CR
              </td>
            </tr>
            <tr className="border-b border-white/10">
              <td className="py-2">NEW BALANCE</td>
              <td className="py-2 text-right font-bold text-white">
                ${result.creditsAfter.toLocaleString()} CR
              </td>
            </tr>
          </tbody>
        </table>

        <div className="flex gap-2.5">
          <button type="button" onClick={onRetry} className="rally-btn flex-1 py-3 px-4 text-sm">
            Retry Stage
          </button>
          <button
            type="button"
            data-start="true"
            onClick={onNext}
            className="rally-btn rally-btn-primary flex-[1.4] py-3 px-4 text-sm"
          >
            {result.hasNextChampStage ? 'Service Park →' : 'Main Menu →'}
          </button>
        </div>
      </div>
    </div>
  );
};
