import React from 'react';

interface TitleScreenProps {
  inputType: 'KEYBOARD' | 'GAMEPAD';
  muted: boolean;
  qualityLabel: string;
  credits: number;
  onQuickStage: () => void;
  onChampionship: () => void;
  onControls: () => void;
  onToggleMute: () => void;
  onCycleQuality: () => void;
  onToggleFullscreen: () => void;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({
  inputType,
  muted,
  qualityLabel,
  credits,
  onQuickStage,
  onChampionship,
  onControls,
  onToggleMute,
  onCycleQuality,
  onToggleFullscreen,
}) => {
  return (
    <div
      className="fixed inset-0 z-20 flex flex-col justify-between p-6 md:p-12"
      style={{
        background:
          'linear-gradient(90deg, rgba(11,13,17,0.92) 0%, rgba(11,13,17,0.72) 44%, rgba(11,13,17,0.12) 100%)',
      }}
    >
      {/* Top Utility Row */}
      <div className="flex items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2 text-xs font-mono-num text-[#98a2b3]">
          <span>GROUP-R TELEMETRY SIMULATOR</span>
          <span aria-hidden="true">·</span>
          <span>INPUT: <strong className="text-white">{inputType}</strong></span>
          <span aria-hidden="true">·</span>
          <span>CREDITS: <strong className="text-[#16c765]">${credits.toLocaleString()} CR</strong></span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            className="px-3 py-1.5 text-xs font-mono-num font-bold rounded border border-white/15 bg-[#111317]/90 text-white hover:border-[#ff4d00] transition-colors cursor-pointer"
          >
            {muted ? 'AUDIO: OFF' : 'AUDIO: ON'}
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onCycleQuality();
            }}
            className="px-3 py-1.5 text-xs font-mono-num font-bold rounded border border-white/15 bg-[#111317]/90 text-white hover:border-[#ff4d00] transition-colors cursor-pointer"
          >
            GFX: {qualityLabel}
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleFullscreen();
            }}
            className="px-3 py-1.5 text-xs font-mono-num font-bold rounded border border-white/15 bg-[#111317]/90 text-white hover:border-[#ff4d00] transition-colors cursor-pointer hidden sm:inline-flex"
          >
            FULLSCREEN
          </button>
        </div>
      </div>

      {/* Left-Anchored Title Lockup & Menu */}
      <div className="w-full max-w-[410px] flex flex-col gap-3 my-auto">
        <div className="flex items-center gap-3">
          <svg
            viewBox="0 0 48 48"
            width="44"
            height="44"
            aria-hidden="true"
            className="shrink-0"
          >
            <polygon points="4,40 20,8 28,8 12,40" fill="#ff4d00" />
            <polygon points="20,40 36,8 44,8 28,40" fill="#ffffff" />
            <rect x="6" y="34" width="36" height="4" fill="#ff4d00" />
          </svg>
          <div>
            <h1 className="font-display text-5xl md:text-6xl font-bold leading-none tracking-wider uppercase text-white">
              APEX <span className="text-[#ff4d00]">GRAVEL</span>
            </h1>
          </div>
        </div>

        <p className="text-sm md:text-base text-[#98a2b3] leading-relaxed mb-3 max-w-md">
          Multi-layer loose surface physics, dynamic rut degradation, velocity-triggered co-driver pace notes, and Service Park mechanical repair.
        </p>

        <button
          type="button"
          data-start="true"
          onClick={onQuickStage}
          className="rally-btn rally-btn-primary px-5 py-3.5 text-lg flex items-center justify-between"
          style={{ clipPath: 'polygon(0 0, 100% 0, calc(100% - 10px) 100%, 0 100%)' }}
        >
          <span>Quick Stage &amp; Setup</span>
          <span aria-hidden="true">→</span>
        </button>

        <button
          type="button"
          onClick={onChampionship}
          className="rally-btn px-5 py-3 text-base flex items-center justify-between"
          style={{ clipPath: 'polygon(0 0, 100% 0, calc(100% - 10px) 100%, 0 100%)' }}
        >
          <span>Championship (3 Stages)</span>
          <span className="text-xs font-mono-num text-[#98a2b3]">SS1–SS3</span>
        </button>

        <button
          type="button"
          onClick={onControls}
          className="rally-btn px-5 py-3 text-base flex items-center justify-between"
          style={{ clipPath: 'polygon(0 0, 100% 0, calc(100% - 10px) 100%, 0 100%)' }}
        >
          <span>Controls &amp; Input</span>
          <span className="text-xs font-mono-num text-[#98a2b3]">KEYS</span>
        </button>
      </div>

      {/* Bottom Flat Control Hint Line */}
      <div className="text-xs font-mono-num text-[#98a2b3] flex flex-wrap items-center gap-x-3 gap-y-1">
        <span>W / S Throttle &amp; Brake</span>
        <span aria-hidden="true">·</span>
        <span>A / D Steer</span>
        <span aria-hidden="true">·</span>
        <span>Space Handbrake</span>
        <span aria-hidden="true">·</span>
        <span>Shift Clutch</span>
        <span aria-hidden="true">·</span>
        <span>Q / E Shift</span>
        <span aria-hidden="true">·</span>
        <span>M AT/MT</span>
        <span aria-hidden="true">·</span>
        <span>C Camera</span>
        <span aria-hidden="true">·</span>
        <span>F Wipers</span>
        <span aria-hidden="true">·</span>
        <span>N Mute</span>
        <span aria-hidden="true">·</span>
        <span>Esc Pause</span>
      </div>
    </div>
  );
};
