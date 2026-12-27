/**
 * Draws the official BRIVS AI interlocking chevron/blade + diamond aperture mark
 * on any 2D canvas context so exported share cards, video ads, and preview assets
 * match the exact SVG logo in BrivsLogo.tsx and public/favicon.svg.
 */
export function drawBrivsLogoCanvas(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number
): void {
  const s = size / 64;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);

  const traceRoundedRect = (rx: number, ry: number, rw: number, rh: number, rr: number) => {
    ctx.beginPath();
    ctx.moveTo(rx + rr, ry);
    ctx.lineTo(rx + rw - rr, ry);
    ctx.quadraticCurveTo(rx + rw, ry, rx + rw, ry + rr);
    ctx.lineTo(rx + rw, ry + rh - rr);
    ctx.quadraticCurveTo(rx + rw, ry + rh, rx + rw - rr, ry + rh);
    ctx.lineTo(rx + rr, ry + rh);
    ctx.quadraticCurveTo(rx, ry + rh, rx, ry + rh - rr);
    ctx.lineTo(rx, ry + rr);
    ctx.quadraticCurveTo(rx, ry, rx + rr, ry);
    ctx.closePath();
  };

  // Deep obsidian squircle tile
  const bg = ctx.createLinearGradient(6, 2, 58, 62);
  bg.addColorStop(0, '#141C2E');
  bg.addColorStop(0.55, '#090D16');
  bg.addColorStop(1, '#04070D');
  traceRoundedRect(2, 2, 60, 60, 16);
  ctx.fillStyle = bg;
  ctx.fill();

  // Ambient cyan/blue radial aura
  const aura = ctx.createRadialGradient(39.7, 20.5, 0, 39.7, 20.5, 43.5);
  aura.addColorStop(0, 'rgba(56, 189, 248, 0.22)');
  aura.addColorStop(0.55, 'rgba(37, 99, 235, 0.08)');
  aura.addColorStop(1, 'rgba(9, 13, 22, 0)');
  traceRoundedRect(2, 2, 60, 60, 16);
  ctx.fillStyle = aura;
  ctx.fill();

  // Crisp edge highlight stroke
  const edge = ctx.createLinearGradient(4, 4, 60, 60);
  edge.addColorStop(0, 'rgba(226, 232, 240, 0.30)');
  edge.addColorStop(0.42, 'rgba(56, 189, 248, 0.24)');
  edge.addColorStop(1, 'rgba(30, 41, 59, 0.50)');
  traceRoundedRect(2.75, 2.75, 58.5, 58.5, 15.25);
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1.15;
  ctx.stroke();

  // Primary left sculptural chevron wing
  const wing = ctx.createLinearGradient(12, 14, 38, 48);
  wing.addColorStop(0, '#FFFFFF');
  wing.addColorStop(1, '#CBD5E1');
  ctx.beginPath();
  ctx.moveTo(15, 39.5);
  ctx.lineTo(31.5, 13.5);
  ctx.lineTo(39.8, 13.5);
  ctx.lineTo(23.3, 39.5);
  ctx.lineTo(28.8, 48.2);
  ctx.lineTo(20.5, 48.2);
  ctx.closePath();
  ctx.fillStyle = wing;
  ctx.fill();

  // Interlocking ascending vector blade
  const blade = ctx.createLinearGradient(22, 46, 52, 14);
  blade.addColorStop(0, '#1D4ED8');
  blade.addColorStop(0.52, '#3B82F6');
  blade.addColorStop(1, '#38BDF8');
  ctx.beginPath();
  ctx.moveTo(27.6, 50.5);
  ctx.lineTo(44.2, 24.4);
  ctx.lineTo(38.7, 15.8);
  ctx.lineTo(47, 15.8);
  ctx.lineTo(52.5, 24.4);
  ctx.lineTo(35.9, 50.5);
  ctx.closePath();
  ctx.fillStyle = blade;
  ctx.fill();

  // Crisp inner diamond aperture
  ctx.beginPath();
  ctx.moveTo(32, 28.4);
  ctx.lineTo(35.6, 32);
  ctx.lineTo(32, 35.6);
  ctx.lineTo(28.4, 32);
  ctx.closePath();
  ctx.fillStyle = 'rgba(224, 242, 254, 0.92)';
  ctx.fill();

  ctx.restore();
}
