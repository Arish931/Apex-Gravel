import type { AudioEngine } from './audioEngine';

interface VisorParticle {
  x: number;
  y: number;
  r: number;
  mud: boolean;
  alpha: number;
  streakLen: number;
  lobeAngle: number;
  lobeSeed: number;
  driftSpeed: number;
}

export class WeatherVisor {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private drops: VisorParticle[] = [];
  public wipersOn = false;
  private wiperPhase = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D context unavailable for visor canvas');
    this.ctx = ctx;
  }

  public resize(): void {
    this.canvas.width = window.innerWidth;
    this.canvas.height = window.innerHeight;
  }

  public clear(): void {
    this.drops = [];
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  public update(
    dt: number,
    rainLevel: number,
    mudSpray: number,
    speedKmh: number,
    slip: number,
    camMode: number,
    audio: AudioEngine,
    isSnowStage = false
  ): void {
    const w = this.canvas.width;
    const h = this.canvas.height;
    this.ctx.clearRect(0, 0, w, h);

    // Spawn high-detail water droplets, rain streaks, and mud flecks
    const spawnRate =
      (rainLevel * 28 + (speedKmh > 10 ? mudSpray * (0.25 + slip) * 20 : 0)) * dt;
    const count = Math.floor(spawnRate) + (Math.random() < (spawnRate % 1) ? 1 : 0);
    for (let i = 0; i < count && this.drops.length < 185; i++) {
      const isMud = Math.random() < mudSpray * 0.62;
      this.drops.push({
        x: Math.random() * w,
        y: Math.random() * h * 0.9,
        r: isMud ? 4 + Math.random() * 14 : 2.2 + Math.random() * 6.2,
        mud: isMud,
        alpha: isMud ? 0.78 : 0.65,
        streakLen: isMud ? 0 : 2 + Math.random() * 10,
        lobeAngle: Math.random() * Math.PI * 2,
        lobeSeed: Math.random() * 10,
        driftSpeed: 12 + Math.random() * 34,
      });
    }

    // Wind & gravity slide across windshield for water drops
    const windPush = Math.min(2.4, speedKmh / 55);
    for (let i = 0; i < this.drops.length; i++) {
      const d = this.drops[i];
      if (!d.mud) {
        // Water droplets bead down slowly at low speed or streak upward/outward at rally speed
        const vy = speedKmh > 45 ? -d.driftSpeed * windPush * 0.65 : d.driftSpeed * 0.35;
        const vx = ((d.x - w * 0.5) / w) * speedKmh * 0.45;
        d.x += vx * dt;
        d.y += vy * dt;
        d.streakLen = Math.min(34, 3 + speedKmh * 0.22);
      }
    }
    this.drops = this.drops.filter((d) => d.x >= -30 && d.x <= w + 30 && d.y >= -30 && d.y <= h + 30);

    if (this.wipersOn) {
      this.wiperPhase += dt * 1.9;
      if (this.wiperPhase >= 1) {
        this.wiperPhase = 0;
        audio.triggerWiper();
      }
    } else if (this.wiperPhase > 0) {
      this.wiperPhase += dt * 1.9;
      if (this.wiperPhase >= 1) this.wiperPhase = 0;
    }

    const restAngle = -Math.PI * 0.47;
    const sweepAngle = restAngle + Math.sin(this.wiperPhase * Math.PI) * 1.85;
    const piv1X = w * 0.32;
    const piv2X = w * 0.72;
    const pivY = h * 1.02;
    const bladeLen = Math.min(w * 0.44, h * 0.88);

    if (this.wiperPhase > 0.02) {
      this.drops = this.drops.filter((d) => {
        const d1 = Math.hypot(d.x - piv1X, d.y - pivY);
        const d2 = Math.hypot(d.x - piv2X, d.y - pivY);
        const a1 = Math.atan2(d.x - piv1X, pivY - d.y);
        const a2 = Math.atan2(d.x - piv2X, pivY - d.y);
        const hit1 = d1 < bladeLen && Math.abs(a1 - sweepAngle) < 0.16;
        const hit2 = d2 < bladeLen && Math.abs(a2 - sweepAngle) < 0.16;
        return !(hit1 || hit2);
      });
    }

    const visAlpha = camMode === 0 ? 0.48 : 0.96;
    this.ctx.save();
    this.ctx.globalAlpha = visAlpha;

    // Subtle edge frost or rain spray vignette in interior/hood cams
    if (camMode !== 0 && (isSnowStage || rainLevel > 0.5)) {
      const vig = this.ctx.createRadialGradient(w * 0.5, h * 0.5, h * 0.32, w * 0.5, h * 0.5, w * 0.68);
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(
        1,
        isSnowStage ? 'rgba(205, 228, 250, 0.22)' : 'rgba(180, 200, 220, 0.14)'
      );
      this.ctx.fillStyle = vig;
      this.ctx.fillRect(0, 0, w, h);
    }

    // Render high-detail mud splatters and refractive water droplets
    for (let i = 0; i < this.drops.length; i++) {
      const d = this.drops[i];
      if (d.mud) {
        // Multi-lobe organic mud splash + gritty flecks
        this.ctx.save();
        this.ctx.translate(d.x, d.y);
        this.ctx.rotate(d.lobeAngle);
        this.ctx.beginPath();
        const lobes = 7;
        for (let k = 0; k < lobes; k++) {
          const a = (k / lobes) * Math.PI * 2;
          const rad = d.r * (0.68 + Math.sin(k * 2.3 + d.lobeSeed) * 0.32);
          const px = Math.cos(a) * rad;
          const py = Math.sin(a) * rad * 0.82;
          if (k === 0) this.ctx.moveTo(px, py);
          else this.ctx.lineTo(px, py);
        }
        this.ctx.closePath();
        this.ctx.fillStyle = `rgba(62, 42, 24, ${d.alpha})`;
        this.ctx.fill();
        this.ctx.strokeStyle = 'rgba(34, 22, 12, 0.55)';
        this.ctx.lineWidth = 1;
        this.ctx.stroke();

        // Grit specks & wet sheen highlight
        this.ctx.fillStyle = 'rgba(130, 108, 82, 0.45)';
        this.ctx.fillRect(-d.r * 0.25, -d.r * 0.25, 2, 2);
        this.ctx.fillStyle = 'rgba(210, 195, 175, 0.26)';
        this.ctx.beginPath();
        this.ctx.arc(-d.r * 0.28, -d.r * 0.28, d.r * 0.2, 0, Math.PI * 2);
        this.ctx.fill();
        this.ctx.restore();
      } else {
        // Refractive rain droplet with wind streak tail, shadow rim, and bright specular crescent
        if (d.streakLen > 3) {
          const sx = d.x - ((d.x - w * 0.5) / w) * d.streakLen * 0.55;
          const sy = d.y + (speedKmh > 45 ? d.streakLen * 0.85 : -d.streakLen * 0.6);
          const streakGrad = this.ctx.createLinearGradient(d.x, d.y, sx, sy);
          streakGrad.addColorStop(0, 'rgba(220, 238, 255, 0.34)');
          streakGrad.addColorStop(1, 'rgba(220, 238, 255, 0)');
          this.ctx.strokeStyle = streakGrad;
          this.ctx.lineWidth = Math.max(1.2, d.r * 0.55);
          this.ctx.lineCap = 'round';
          this.ctx.beginPath();
          this.ctx.moveTo(d.x, d.y);
          this.ctx.lineTo(sx, sy);
          this.ctx.stroke();
        }

        // Outer lens rim
        this.ctx.beginPath();
        this.ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        const dropGrad = this.ctx.createRadialGradient(
          d.x - d.r * 0.25,
          d.y - d.r * 0.25,
          d.r * 0.1,
          d.x,
          d.y,
          d.r
        );
        dropGrad.addColorStop(0, 'rgba(245, 252, 255, 0.22)');
        dropGrad.addColorStop(0.7, 'rgba(180, 215, 245, 0.18)');
        dropGrad.addColorStop(1, 'rgba(20, 35, 55, 0.38)');
        this.ctx.fillStyle = dropGrad;
        this.ctx.fill();

        // Crisp curved specular glint inside water bead
        this.ctx.beginPath();
        this.ctx.arc(d.x - d.r * 0.32, d.y - d.r * 0.32, Math.max(0.9, d.r * 0.28), 0, Math.PI * 2);
        this.ctx.fillStyle = 'rgba(255, 255, 255, 0.82)';
        this.ctx.fill();
      }
    }

    // Articulated Wiper Blades + subtle wet sweep arc
    if (camMode === 2 || this.wiperPhase > 0.02) {
      [piv1X, piv2X].forEach((px) => {
        const tipX = px + Math.sin(sweepAngle) * bladeLen;
        const tipY = pivY - Math.cos(sweepAngle) * bladeLen;
        const midX = px + Math.sin(sweepAngle) * bladeLen * 0.42;
        const midY = pivY - Math.cos(sweepAngle) * bladeLen * 0.42;

        if (this.wiperPhase > 0.04) {
          this.ctx.strokeStyle = 'rgba(215, 232, 250, 0.1)';
          this.ctx.lineWidth = 22;
          this.ctx.beginPath();
          this.ctx.moveTo(midX, midY);
          this.ctx.lineTo(tipX, tipY);
          this.ctx.stroke();
        }

        // Steel wiper arm
        this.ctx.strokeStyle = 'rgba(18, 20, 24, 0.92)';
        this.ctx.lineWidth = 6;
        this.ctx.lineCap = 'round';
        this.ctx.beginPath();
        this.ctx.moveTo(px, pivY);
        this.ctx.lineTo(midX, midY);
        this.ctx.stroke();

        // Tapered rubber blade head
        this.ctx.lineWidth = 9;
        this.ctx.beginPath();
        this.ctx.moveTo(midX, midY);
        this.ctx.lineTo(tipX, tipY);
        this.ctx.stroke();
      });
    }
    this.ctx.restore();
  }
}
