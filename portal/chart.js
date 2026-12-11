export function draw(canvas, bins) {
  const ctx = canvas.getContext("2d"),
    w = canvas.width,
    h = canvas.height,
    p = { l: 48, r: 20, t: 20, b: 34 };
  const max = Math.max(1, ...bins.map((row) => row.reported + row.assessed + row.closed));
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  ctx.font = "14px sans-serif";
  for (let n = 0; n <= 4; n++) {
    const y = p.t + ((h - p.t - p.b) * n) / 4;
    ctx.strokeStyle = "#d8e1da";
    ctx.beginPath();
    ctx.moveTo(p.l, y);
    ctx.lineTo(w - p.r, y);
    ctx.stroke();
    ctx.fillStyle = "#37564b";
    ctx.fillText(String(Math.round((max * (4 - n)) / 4)), 6, y);
  }
  const x = (i) => p.l + ((w - p.l - p.r) * i) / Math.max(1, bins.length - 1),
    y = (v) => h - p.b - ((h - p.t - p.b) * v) / max;
  ctx.strokeStyle = "#8a6535";
  ctx.lineWidth = 3;
  ctx.beginPath();
  bins.forEach((row, i) => (i ? ctx.lineTo(x(i), y(row.reported)) : ctx.moveTo(x(i), y(row.reported))));
  ctx.stroke();
  ctx.strokeStyle = "#27624a";
  ctx.beginPath();
  bins.forEach((row, i) => {
    const value = row.reported + row.assessed + row.closed;
    i ? ctx.lineTo(x(i), y(value)) : ctx.moveTo(x(i), y(value));
  });
  ctx.stroke();
}
