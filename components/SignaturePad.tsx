"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Signature for the DPA: draw with mouse / pen / finger, or upload a PNG/JPEG
 * (a scanned signature). Calls onChange with a PNG/JPEG data URL, or "" when cleared.
 * The stroke is always dark ink on a transparent background so it prints cleanly
 * on the PDF whatever the dashboard theme.
 */
export default function SignaturePad({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (dataUrl: string) => void;
  disabled?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const dirty = useRef(false);
  const [error, setError] = useState<string | null>(null);

  // Show the current value (saved signature or upload) on the canvas.
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    if (dirty.current) return; // the operator is drawing; don't repaint under them
    ctx.clearRect(0, 0, c.width, c.height);
    if (!value) return;
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(c.width / img.width, c.height / img.height, 1);
      const w = img.width * scale;
      const h = img.height * scale;
      ctx.drawImage(img, (c.width - w) / 2, (c.height - h) / 2, w, h);
    };
    img.src = value;
  }, [value]);

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = canvasRef.current!;
    const r = c.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * c.width, y: ((e.clientY - r.top) / r.height) * c.height };
  };

  const start = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (disabled) return;
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    if (!dirty.current && value) ctx.clearRect(0, 0, canvasRef.current!.width, canvasRef.current!.height);
    drawing.current = true;
    dirty.current = true;
    canvasRef.current!.setPointerCapture(e.pointerId);
    const p = point(e);
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#14204a";
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
  };

  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    const p = point(e);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  };

  const end = () => {
    if (!drawing.current) return;
    drawing.current = false;
    onChange(canvasRef.current!.toDataURL("image/png"));
  };

  const clear = () => {
    const c = canvasRef.current;
    c?.getContext("2d")?.clearRect(0, 0, c.width, c.height);
    dirty.current = false;
    setError(null);
    onChange("");
  };

  const upload = (file: File | undefined) => {
    setError(null);
    if (!file) return;
    if (!/^image\/(png|jpeg)$/.test(file.type)) return setError("Use a PNG or JPEG image.");
    if (file.size > 400 * 1024) return setError("Image is too large (max 400 KB).");
    const reader = new FileReader();
    reader.onload = () => {
      dirty.current = false;
      onChange(String(reader.result || ""));
    };
    reader.readAsDataURL(file);
  };

  return (
    <div>
      <canvas
        ref={canvasRef}
        width={600}
        height={160}
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={end}
        onPointerLeave={end}
        style={{
          width: "100%",
          maxWidth: 480,
          height: "auto",
          aspectRatio: "600 / 160",
          background: "#fff",
          border: "1px dashed var(--border, #d1d5db)",
          borderRadius: 8,
          touchAction: "none",
          cursor: disabled ? "not-allowed" : "crosshair",
          display: "block",
        }}
        aria-label="Signature pad: draw your signature"
      />
      <div className="chip-row" style={{ marginTop: 8, gap: 8 }}>
        <button type="button" className="btn" onClick={clear} disabled={disabled}>Clear</button>
        <label className="btn" style={{ cursor: disabled ? "not-allowed" : "pointer" }}>
          Upload image
          <input
            type="file"
            accept="image/png,image/jpeg"
            style={{ display: "none" }}
            disabled={disabled}
            onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }}
          />
        </label>
        <span className="muted" style={{ fontSize: 12 }}>
          {value ? "Signature added" : "Draw above, or upload a scanned signature"}
        </span>
      </div>
      {error && <div className="notice err" style={{ marginTop: 8 }}>{error}</div>}
    </div>
  );
}
