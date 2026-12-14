import { createEl } from '../core/sanitize';
import type { GeoPoint, Trail } from '../core/types';
import { decimateChartValues } from '../geo/geoMath';

export function renderOfflineRoutePreviewSvg(host: HTMLElement, trail: Trail | null): void {
  host.innerHTML = '';
  if (!trail || !trail.segments.some((s) => s.length >= 2)) {
    host.appendChild(createEl('p', 'text-xs muted-text text-center py-6', 'Tuyến chưa có đủ 2 điểm track để dựng sơ đồ offline.'));
    return;
  }

  const sampleSegments: GeoPoint[][] = trail.segments
    .map((seg) => (seg.length > 2000 ? seg.filter((_, idx) => idx % Math.ceil(seg.length / 2000) === 0 || idx === seg.length - 1) : seg))
    .filter((seg) => seg.length > 0);
  const flat = sampleSegments.flat();
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  for (const p of flat) {
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lon < minLon) minLon = p.lon;
    if (p.lon > maxLon) maxLon = p.lon;
  }

  const width = 640;
  const height = 220;
  const pad = 26;
  const dx = Math.max(1e-9, maxLon - minLon);
  const dy = Math.max(1e-9, maxLat - minLat);
  const toXY = (pt: GeoPoint) => ({
    x: pad + ((pt.lon - minLon) / dx) * (width - pad * 2),
    y: height - pad - ((pt.lat - minLat) / dy) * (height - pad * 2)
  });

  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('class', 'w-full h-auto rounded-xl bg-slate-100 dark:bg-slate-800/70');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `Sơ đồ tuyến ${trail.name}`);

  for (const seg of sampleSegments) {
    if (seg.length < 2) continue;
    const poly = document.createElementNS(ns, 'polyline');
    poly.setAttribute(
      'points',
      seg.map((pt) => {
        const xy = toXY(pt);
        return `${xy.x.toFixed(1)},${xy.y.toFixed(1)}`;
      }).join(' ')
    );
    poly.setAttribute('fill', 'none');
    poly.setAttribute('stroke', '#ea580c');
    poly.setAttribute('stroke-width', '4.5');
    poly.setAttribute('stroke-linecap', 'round');
    poly.setAttribute('stroke-linejoin', 'round');
    svg.appendChild(poly);
  }

  const start = toXY(flat[0]!);
  const finish = toXY(flat[flat.length - 1]!);
  const startDot = document.createElementNS(ns, 'circle');
  startDot.setAttribute('cx', String(start.x));
  startDot.setAttribute('cy', String(start.y));
  startDot.setAttribute('r', '7');
  startDot.setAttribute('fill', '#16a34a');
  startDot.setAttribute('stroke', '#ffffff');
  startDot.setAttribute('stroke-width', '2.5');
  svg.appendChild(startDot);

  const endDot = document.createElementNS(ns, 'circle');
  endDot.setAttribute('cx', String(finish.x));
  endDot.setAttribute('cy', String(finish.y));
  endDot.setAttribute('r', '7');
  endDot.setAttribute('fill', '#dc2626');
  endDot.setAttribute('stroke', '#ffffff');
  endDot.setAttribute('stroke-width', '2.5');
  svg.appendChild(endDot);

  host.appendChild(svg);
}

export function drawDecimatedElevationChart(canvas: HTMLCanvasElement, rawValues: number[], strokeColor = '#ea580c'): void {
  const parent = canvas.parentElement;
  if (!parent) return;
  const rect = parent.getBoundingClientRect();
  const width = Math.max(280, (rect.width || 320) - 8);
  const height = 115;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  canvas.width = Math.floor(width * dpr);
  canvas.height = Math.floor(height * dpr);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, width, height);

  const values = decimateChartValues(rawValues, 500);
  if (values.length < 2) {
    ctx.fillStyle = '#94a3b8';
    ctx.font = '12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Chưa có dữ liệu độ cao để vẽ biểu đồ', width / 2, height / 2);
    return;
  }

  let minVal = Infinity;
  let maxVal = -Infinity;
  for (const v of values) {
    if (v < minVal) minVal = v;
    if (v > maxVal) maxVal = v;
  }
  const span = Math.max(1, maxVal - minVal);
  const padLeft = 40;
  const padRight = 10;
  const padTop = 10;
  const padBottom = 16;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
  ctx.fillStyle = '#94a3b8';
  ctx.font = '10px monospace';
  ctx.textAlign = 'right';
  for (const ratio of [0, 0.5, 1]) {
    const y = padTop + plotH * (1 - ratio);
    ctx.beginPath();
    ctx.moveTo(padLeft, y);
    ctx.lineTo(width - padRight, y);
    ctx.stroke();
    ctx.fillText(`${Math.round(minVal + span * ratio)}m`, padLeft - 4, y + 3);
  }

  ctx.beginPath();
  values.forEach((v, idx) => {
    const x = padLeft + (idx / (values.length - 1)) * plotW;
    const y = padTop + plotH - ((v - minVal) / span) * plotH;
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.lineTo(padLeft + plotW, padTop + plotH);
  ctx.lineTo(padLeft, padTop + plotH);
  ctx.closePath();
  ctx.fillStyle = `${strokeColor}26`;
  ctx.fill();

  ctx.beginPath();
  values.forEach((v, idx) => {
    const x = padLeft + (idx / (values.length - 1)) * plotW;
    const y = padTop + plotH - ((v - minVal) / span) * plotH;
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = 2;
  ctx.stroke();
}
