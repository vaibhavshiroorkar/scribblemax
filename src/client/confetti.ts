// Lightweight canvas confetti effect with zero external dependencies.

interface Particle {
  x: number;
  y: number;
  w: number;
  h: number;
  vx: number;
  vy: number;
  rot: number;
  vRot: number;
  color: string;
  alpha: number;
}

const COLORS = [
  "#f43f5e",
  "#ec4899",
  "#d946ef",
  "#a855f7",
  "#6366f1",
  "#3b82f6",
  "#06b6d4",
  "#10b981",
  "#84cc16",
  "#eab308",
  "#f97316",
];

export function launchConfetti(count = 70): void {
  if (typeof document === "undefined") return;

  const canvas = document.createElement("canvas");
  canvas.style.position = "fixed";
  canvas.style.inset = "0";
  canvas.style.width = "100vw";
  canvas.style.height = "100vh";
  canvas.style.pointerEvents = "none";
  canvas.style.zIndex = "9999";
  document.body.appendChild(canvas);

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    canvas.remove();
    return;
  }
  const context = ctx;

  const dpr = window.devicePixelRatio || 1;
  const width = window.innerWidth;
  const height = window.innerHeight;
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  context.scale(dpr, dpr);

  const particles: Particle[] = [];
  const startX = width / 2;
  const startY = height * 0.45;

  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 4 + Math.random() * 8;
    particles.push({
      x: startX + (Math.random() - 0.5) * 100,
      y: startY + (Math.random() - 0.5) * 60,
      w: 8 + Math.random() * 8,
      h: 5 + Math.random() * 5,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 3,
      rot: Math.random() * 360,
      vRot: (Math.random() - 0.5) * 12,
      color: COLORS[Math.floor(Math.random() * COLORS.length)]!,
      alpha: 1,
    });
  }

  let animId: number;
  const start = performance.now();

  function render(time: number) {
    const elapsed = (time - start) / 1000;
    context.clearRect(0, 0, width, height);

    let alive = false;
    for (const p of particles) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.22; // gravity
      p.vx *= 0.98; // air resistance
      p.rot += p.vRot;

      if (elapsed > 1.4) {
        p.alpha -= 0.02;
      }

      if (p.alpha > 0 && p.y < height + 50) {
        alive = true;
        context.save();
        context.translate(p.x, p.y);
        context.rotate((p.rot * Math.PI) / 180);
        context.fillStyle = p.color;
        context.globalAlpha = Math.max(0, p.alpha);
        context.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        context.restore();
      }
    }

    if (alive && elapsed < 3.0) {
      animId = requestAnimationFrame(render);
    } else {
      cancelAnimationFrame(animId);
      canvas.remove();
    }
  }

  animId = requestAnimationFrame(render);
}
