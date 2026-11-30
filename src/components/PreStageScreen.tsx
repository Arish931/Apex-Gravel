import React from 'react';
import {
  RALLY_CARS,
  STAGES,
  TIRE_COMPOUNDS,
  formatStageTime,
  getDamageStatus,
  type CompoundType,
  type NoteStyle,
  type PlayMode,
  type TransmissionMode,
} from '../game/stages';
import type { VehicleDamage, VehicleSetup } from '../game/vehiclePhysics';

interface PreStageScreenProps {
  playMode: PlayMode;
  selectedStageIdx: number;
  champStageIdx: number;
  setup: VehicleSetup;
  damage: VehicleDamage;
  repairBudgetMin: number;
  leadTime: number;
  noteStyle: NoteStyle;
  credits: number;
  ownedCarIds: string[];
  selectedCarId: string;
  transmission: TransmissionMode;
  onSelectStage: (idx: number) => void;
  onUpdateSetup: (patch: Partial<VehicleSetup>) => void;
  onUpdateLeadTime: (val: number) => void;
  onUpdateNoteStyle: (style: NoteStyle) => void;
  onSelectCar: (id: string) => void;
  onBuyCar: (id: string) => void;
  onToggleTransmission: () => void;
  onRepairPart: (part: 'radiator' | 'steering' | 'tires' | 'suspension', cost: number) => void;
  onLaunchStage: () => void;
  onBackMenu: () => void;
}

export const PreStageScreen: React.FC<PreStageScreenProps> = ({
  playMode,
  selectedStageIdx,
  champStageIdx,
  setup,
  damage,
  repairBudgetMin,
  leadTime,
  noteStyle,
  credits,
  ownedCarIds,
  selectedCarId,
  transmission,
  onSelectStage,
  onUpdateSetup,
  onUpdateLeadTime,
  onUpdateNoteStyle,
  onSelectCar,
  onBuyCar,
  onToggleTransmission,
  onRepairPart,
  onLaunchStage,
  onBackMenu,
}) => {
  const st = STAGES[selectedStageIdx];
  const suspLabel = setup.suspPct < 35 ? 'SOFT GRAVEL' : setup.suspPct > 65 ? 'STIFF TARMAC' : 'BALANCED';
  const gearLabel = setup.gearPct < 35 ? 'SHORT ACCEL' : setup.gearPct > 65 ? 'TALL TOP SPD' : 'MEDIUM';

  const avgHealth = Math.round(100 - (damage.radiator + damage.steering + damage.tires + damage.suspension) * 0.25);
  const radStatus = getDamageStatus(damage.radiator);
  const steerStatus = getDamageStatus(damage.steering);
  const tireVal = damage.puncturedWheel >= 0 ? 100 : damage.tires;
  const tireStatus = getDamageStatus(tireVal);
  const suspStatus = getDamageStatus(damage.suspension);

  return (
    <div
      className="fixed inset-0 z-20 overflow-y-auto p-4 md:p-8 flex items-start md:items-center justify-center"
      style={{ background: 'rgba(11, 13, 17, 0.88)' }}
    >
      <div className="w-full max-w-[1260px] grid grid-cols-1 lg:grid-cols-[1.15fr_1fr_1fr] gap-4 items-start">
        {/* Column 1: Stage Info & Co-Driver Pace Notes */}
        <section className="carbon-box rounded p-5">
          <div className="flex items-center justify-between border-b border-white/12 pb-2.5 mb-3.5">
            <span className="font-mono-num text-xs font-bold tracking-widest text-[#ff4d00] uppercase">
              {playMode === 'championship'
                ? `Championship · Stage ${champStageIdx + 1} of ${STAGES.length}`
                : 'Quick Stage Select'}
            </span>
            <button
              type="button"
              onClick={onBackMenu}
              className="px-3 py-1 text-xs font-display font-bold uppercase border border-white/15 bg-white/5 text-white rounded hover:border-[#ff4d00] cursor-pointer"
            >
              ← Menu
            </button>
          </div>

          <div className="flex gap-1.5 mb-3.5" role="tablist" aria-label="Stage Selector">
            {STAGES.map((s, idx) => {
              const active = idx === selectedStageIdx;
              const disabled = playMode === 'championship' && idx !== champStageIdx;
              return (
                <button
                  key={s.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  disabled={disabled}
                  onClick={() => onSelectStage(idx)}
                  className={`flex-1 py-2 px-2.5 text-left font-display font-bold text-sm uppercase border rounded cursor-pointer transition-colors ${
                    active
                      ? 'border-[#ff4d00] bg-[#ff4d00]/18 text-white'
                      : 'border-white/12 bg-white/5 text-[#98a2b3] hover:text-white'
                  } disabled:opacity-35 disabled:cursor-not-allowed`}
                >
                  {s.shortCode}
                </button>
              );
            })}
          </div>

          <h2 className="font-display text-2xl font-bold uppercase text-white mb-3">
            {st.name}
          </h2>

          <div className="grid grid-cols-3 gap-2 mb-3.5">
            <div className="bg-white/5 border border-white/10 rounded p-2.5">
              <div className="font-mono-num text-[10px] text-[#98a2b3]">LENGTH</div>
              <div className="font-display text-lg font-bold text-white">{st.lengthKm.toFixed(1)} KM</div>
            </div>
            <div className="bg-white/5 border border-white/10 rounded p-2.5">
              <div className="font-mono-num text-[10px] text-[#98a2b3]">WEATHER</div>
              <div className="font-display text-sm font-bold text-white mt-0.5">{st.weatherLabel}</div>
            </div>
            <div className="bg-white/5 border border-white/10 rounded p-2.5">
              <div className="font-mono-num text-[10px] text-[#98a2b3]">TARGET</div>
              <div className="font-mono-num text-base font-bold text-white">{formatStageTime(st.targetTime)}</div>
            </div>
          </div>

          <div className="font-mono-num text-[11px] text-[#98a2b3] mb-1">SURFACE BREAKDOWN</div>
          <div className="h-2.5 rounded-sm overflow-hidden flex bg-[#222] mb-1.5">
            {st.breakdown.map((b) => (
              <div key={b.type} style={{ width: `${b.pct}%`, backgroundColor: b.color }} />
            ))}
          </div>
          <div className="flex justify-between font-mono-num text-[11px] text-[#98a2b3] mb-4">
            {st.breakdown.map((b) => (
              <span key={b.type}>
                {b.pct}% {b.type.toUpperCase()}
              </span>
            ))}
          </div>

          <div className="border-b border-white/12 pb-2 mb-3 font-mono-num text-xs font-bold tracking-widest text-[#ff4d00]">
            CO-DRIVER PACE NOTES
          </div>

          <div className="mb-3">
            <div className="flex justify-between text-sm font-semibold mb-1">
              <label htmlFor="sl-leadtime">Callout Lead Time</label>
              <span className="font-mono-num text-xs text-[#ff4d00]">{leadTime.toFixed(2)}s</span>
            </div>
            <input
              id="sl-leadtime"
              type="range"
              min={1.5}
              max={5.5}
              step={0.25}
              value={leadTime}
              onChange={(e) => onUpdateLeadTime(Number(e.target.value))}
              className="w-full accent-[#ff4d00] cursor-pointer"
            />
          </div>

          <div>
            <div className="flex justify-between text-sm font-semibold mb-1.5">
              <span>Note Format</span>
              <span className="font-mono-num text-xs text-[#ff4d00]">
                {noteStyle === 'numerical' ? 'NUMERICAL (1–6)' : 'DESCRIPTIVE'}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => onUpdateNoteStyle('numerical')}
                className={`py-2 px-2 font-mono-num text-xs font-bold border rounded cursor-pointer ${
                  noteStyle === 'numerical'
                    ? 'border-[#ff4d00] bg-[#ff4d00]/20 text-white'
                    : 'border-white/12 bg-white/5 text-[#98a2b3]'
                }`}
              >
                NUMERICAL (1–6)
              </button>
              <button
                type="button"
                onClick={() => onUpdateNoteStyle('descriptive')}
                className={`py-2 px-2 font-mono-num text-xs font-bold border rounded cursor-pointer ${
                  noteStyle === 'descriptive'
                    ? 'border-[#ff4d00] bg-[#ff4d00]/20 text-white'
                    : 'border-white/12 bg-white/5 text-[#98a2b3]'
                }`}
              >
                DESCRIPTIVE
              </button>
            </div>
          </div>
        </section>

        {/* Column 2: Garage Dealership & Vehicle Setup Tuning */}
        <section className="carbon-box rounded p-5">
          <div className="flex items-center justify-between border-b border-white/12 pb-2.5 mb-3">
            <span className="font-mono-num text-xs font-bold tracking-widest text-[#ff4d00]">
              GARAGE &amp; TUNING
            </span>
            <span className="font-mono-num text-xs font-bold text-[#16c765]" data-testid="credits-balance">
              ${credits.toLocaleString()} CR
            </span>
          </div>

          {/* Purchasable Rally Car Dealership */}
          <div className="mb-3.5">
            <div className="flex justify-between items-center text-[11px] font-mono-num text-[#98a2b3] mb-1.5">
              <span>RALLY CAR DEALERSHIP</span>
              <span className="text-white">
                {RALLY_CARS.find((c) => c.id === selectedCarId)?.name}
              </span>
            </div>
            <div className="grid grid-cols-1 gap-1.5">
              {RALLY_CARS.map((car) => {
                const owned = ownedCarIds.includes(car.id);
                const active = selectedCarId === car.id;
                const affordable = credits >= car.price;
                return (
                  <div
                    key={car.id}
                    className={`flex items-center justify-between px-2.5 py-1.5 rounded border text-xs ${
                      active
                        ? 'border-[#ff4d00] bg-[#ff4d00]/14'
                        : 'border-white/12 bg-white/4'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-3 h-6 rounded-xs shrink-0 border border-white/25"
                        style={{ backgroundColor: car.primaryHex }}
                      />
                      <div className="min-w-0">
                        <div className="font-display font-bold text-white leading-tight truncate">
                          {car.name}
                        </div>
                        <div className="font-mono-num text-[10px] text-[#98a2b3]">
                          {car.hp}HP · {car.mass}KG · GRIP {Math.round(car.gripMult * 100)}%
                        </div>
                      </div>
                    </div>
                    {active ? (
                      <span className="font-mono-num text-[10px] font-extrabold text-[#ff4d00] px-2 py-1">
                        ACTIVE
                      </span>
                    ) : owned ? (
                      <button
                        type="button"
                        onClick={() => onSelectCar(car.id)}
                        className="px-2.5 py-1 text-[11px] font-mono-num font-bold uppercase border border-white/20 bg-white/8 text-white rounded hover:border-[#ff4d00] cursor-pointer"
                      >
                        SELECT
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={!affordable}
                        onClick={() => onBuyCar(car.id)}
                        className="px-2.5 py-1 text-[11px] font-mono-num font-bold uppercase border border-[#16c765]/60 bg-[#16c765]/15 text-[#16c765] rounded hover:bg-[#16c765]/25 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                      >
                        BUY ${car.price.toLocaleString()}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 mb-3">
            <div>
              <div className="flex justify-between text-xs font-semibold mb-1">
                <label htmlFor="sl-susp">Susp</label>
                <span className="font-mono-num text-[11px] text-[#ff4d00]">
                  {setup.suspPct}% ({suspLabel.split(' ')[0]})
                </span>
              </div>
              <input
                id="sl-susp"
                type="range"
                min={0}
                max={100}
                step={5}
                value={setup.suspPct}
                onChange={(e) => onUpdateSetup({ suspPct: Number(e.target.value) })}
                className="w-full accent-[#ff4d00] cursor-pointer"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs font-semibold mb-1">
                <label htmlFor="sl-gears">Gears</label>
                <span className="font-mono-num text-[11px] text-[#ff4d00]">
                  {setup.gearPct}% ({gearLabel.split(' ')[0]})
                </span>
              </div>
              <input
                id="sl-gears"
                type="range"
                min={0}
                max={100}
                step={5}
                value={setup.gearPct}
                onChange={(e) => onUpdateSetup({ gearPct: Number(e.target.value) })}
                className="w-full accent-[#ff4d00] cursor-pointer"
              />
            </div>
          </div>

          <div className="mb-3">
            <div className="flex justify-between text-xs font-semibold mb-1">
              <label htmlFor="sl-bias">Brake Bias (Front)</label>
              <span className="font-mono-num text-[11px] text-[#ff4d00]">{setup.brakeBias}% FRONT</span>
            </div>
            <input
              id="sl-bias"
              type="range"
              min={50}
              max={76}
              step={1}
              value={setup.brakeBias}
              onChange={(e) => onUpdateSetup({ brakeBias: Number(e.target.value) })}
              className="w-full accent-[#ff4d00] cursor-pointer"
            />
          </div>

          <div className="mb-3 flex items-center justify-between gap-2 bg-white/4 border border-white/10 rounded px-2.5 py-2">
            <div>
              <div className="text-xs font-semibold text-white">Transmission [M]</div>
              <div className="font-mono-num text-[10px] text-[#98a2b3]">
                {transmission === 'auto' ? 'AUTOMATIC SHIFTING' : 'MANUAL (Q/E + SHIFT CLUTCH)'}
              </div>
            </div>
            <button
              type="button"
              onClick={onToggleTransmission}
              className={`px-3 py-1.5 font-mono-num text-xs font-bold uppercase border rounded cursor-pointer ${
                transmission === 'manual'
                  ? 'border-[#ff4d00] bg-[#ff4d00]/22 text-white'
                  : 'border-white/20 bg-white/8 text-white hover:border-[#ff4d00]'
              }`}
            >
              {transmission === 'auto' ? 'AUTO' : 'MANUAL'}
            </button>
          </div>

          <div className="mb-3.5">
            <div className="flex justify-between text-xs font-semibold mb-1">
              <span>Tire Compound</span>
              <span className="font-mono-num text-[11px] text-[#ff4d00]">{TIRE_COMPOUNDS[setup.compound].label}</span>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {(['soft', 'hard', 'wet', 'snow'] as CompoundType[]).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => onUpdateSetup({ compound: c })}
                  className={`py-1.5 px-1 font-mono-num text-[11px] font-bold uppercase border rounded cursor-pointer ${
                    setup.compound === c
                      ? 'border-[#ff4d00] bg-[#ff4d00]/20 text-white'
                      : 'border-white/12 bg-white/5 text-[#98a2b3]'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            data-start="true"
            onClick={onLaunchStage}
            className="rally-btn rally-btn-primary w-full py-3.5 px-5 text-lg flex items-center justify-between"
            style={{ clipPath: 'polygon(0 0, 100% 0, calc(100% - 10px) 100%, 0 100%)' }}
          >
            <span>Launch Stage</span>
            <span className="kbd-key">ENTER</span>
          </button>
        </section>

        {/* Column 3: Service Park */}
        <section className="carbon-box rounded p-5">
          <div className="flex items-center justify-between border-b border-white/12 pb-2.5 mb-3.5">
            <span className="font-mono-num text-xs font-bold tracking-widest text-[#ff4d00]">SERVICE PARK</span>
            <span className="font-mono-num text-xs font-bold text-[#16c765]">BUDGET ACTIVE</span>
          </div>

          <div className="flex justify-between items-center mb-4">
            <div>
              <div className="font-mono-num text-[10px] text-[#98a2b3]">REMAINING REPAIR TIME</div>
              <div className="font-mono-num text-3xl font-extrabold text-[#ff4d00]">
                {String(repairBudgetMin).padStart(2, '0')}:00
              </div>
            </div>
            <div className="text-right font-mono-num text-[11px] text-[#98a2b3]">
              CHASSIS INTEGRITY
              <div className="text-lg font-bold text-white">{avgHealth}%</div>
            </div>
          </div>

          <div className="grid grid-cols-[116px_1fr] gap-3 items-center">
            <svg viewBox="0 0 120 210" className="w-full h-[186px]" aria-label="Vehicle Damage Wireframe">
              <rect
                x="24"
                y="16"
                width="72"
                height="178"
                rx="18"
                fill="none"
                stroke="rgba(255,255,255,0.28)"
                strokeWidth="2"
              />
              <path
                d="M32 62 L88 62 L84 148 L36 148 Z"
                fill="rgba(255,255,255,0.04)"
                stroke="rgba(255,255,255,0.2)"
                strokeWidth="1.5"
              />
              <rect x="38" y="20" width="44" height="12" rx="2" fill={radStatus.color} opacity="0.88" />
              <line x1="20" y1="50" x2="100" y2="50" stroke={steerStatus.color} strokeWidth="5" strokeLinecap="round" />
              {[
                { x: 12, y: 34, i: 0 },
                { x: 96, y: 34, i: 1 },
                { x: 12, y: 142, i: 2 },
                { x: 96, y: 142, i: 3 },
              ].map((w) => {
                const tVal = damage.puncturedWheel === w.i ? 100 : damage.tires;
                return (
                  <rect key={w.i} x={w.x} y={w.y} width="12" height="30" rx="3" fill={getDamageStatus(tVal).color} />
                );
              })}
              <rect x="42" y="88" width="36" height="40" rx="4" fill={suspStatus.color} opacity="0.68" />
            </svg>

            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between p-2 bg-white/4 border border-white/10 rounded text-xs">
                <div>
                  Radiator{' '}
                  <span className="font-mono-num text-[10px] font-bold ml-1" style={{ color: radStatus.color }}>
                    {radStatus.label}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={damage.radiator <= 0 || repairBudgetMin < 12}
                  onClick={() => onRepairPart('radiator', 12)}
                  className="px-2.5 py-1 text-xs font-display font-bold uppercase border border-white/15 bg-white/5 text-white rounded hover:border-[#ff4d00] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                >
                  Fix · 12m
                </button>
              </div>

              <div className="flex items-center justify-between p-2 bg-white/4 border border-white/10 rounded text-xs">
                <div>
                  Tie-Rods{' '}
                  <span className="font-mono-num text-[10px] font-bold ml-1" style={{ color: steerStatus.color }}>
                    {steerStatus.label}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={damage.steering <= 0 || repairBudgetMin < 8}
                  onClick={() => onRepairPart('steering', 8)}
                  className="px-2.5 py-1 text-xs font-display font-bold uppercase border border-white/15 bg-white/5 text-white rounded hover:border-[#ff4d00] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                >
                  Fix · 8m
                </button>
              </div>

              <div className="flex items-center justify-between p-2 bg-white/4 border border-white/10 rounded text-xs">
                <div>
                  Tires{' '}
                  <span className="font-mono-num text-[10px] font-bold ml-1" style={{ color: tireStatus.color }}>
                    {tireStatus.label}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={(damage.tires <= 0 && damage.puncturedWheel < 0) || repairBudgetMin < 5}
                  onClick={() => onRepairPart('tires', 5)}
                  className="px-2.5 py-1 text-xs font-display font-bold uppercase border border-white/15 bg-white/5 text-white rounded hover:border-[#ff4d00] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                >
                  Swap · 5m
                </button>
              </div>

              <div className="flex items-center justify-between p-2 bg-white/4 border border-white/10 rounded text-xs">
                <div>
                  Susp{' '}
                  <span className="font-mono-num text-[10px] font-bold ml-1" style={{ color: suspStatus.color }}>
                    {suspStatus.label}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={damage.suspension <= 0 || repairBudgetMin < 10}
                  onClick={() => onRepairPart('suspension', 10)}
                  className="px-2.5 py-1 text-xs font-display font-bold uppercase border border-white/15 bg-white/5 text-white rounded hover:border-[#ff4d00] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                >
                  Fix · 10m
                </button>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
