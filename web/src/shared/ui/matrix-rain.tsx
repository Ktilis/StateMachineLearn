import { useEffect, useRef } from 'react';

const GLYPHS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZアイウエオカキクケコ';

export function MatrixRain({ enabled }: { enabled: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (!enabled) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    let frame = 0;
    let last = 0;
    let width = 0;
    let height = 0;
    let drops: number[] = [];
    let speeds: number[] = [];
    const cell = 28;
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drops = Array.from(
        { length: Math.ceil(width / cell) },
        () => ((Math.random() * 1.2 - 0.2) * height) / cell,
      );
      speeds = drops.map(() => 0.25 + Math.random() * 0.4);
      ctx.font = '13px ui-monospace, monospace';
    };
    const draw = (time: number) => {
      frame = requestAnimationFrame(draw);
      if (document.hidden || time - last < 75) return;
      last = time;
      ctx.fillStyle = 'rgba(8, 11, 9, 0.14)';
      ctx.fillRect(0, 0, width, height);
      for (let i = 0; i < drops.length; i++) {
        ctx.fillStyle = i % 4 === 0 ? '#6cc77f' : '#2e6941';
        ctx.fillText(GLYPHS[Math.floor(Math.random() * GLYPHS.length)], i * cell, drops[i] * cell);
        if (drops[i] * cell > height && Math.random() > 0.985) drops[i] = -8;
        drops[i] += speeds[i];
      }
    };
    resize();
    window.addEventListener('resize', resize);
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', resize);
    };
  }, [enabled]);
  return <canvas ref={canvasRef} className="matrix-background" aria-hidden="true" />;
}
