"use client";

import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

type Size = { w: number; h: number };

// An error whose message is meant for the student as it is.
class ViewerError extends Error {}

const ZOOMS = [0.75, 1, 1.25, 1.5, 2, 2.5, 3];
const MAX_FIT_WIDTH = 900;

// Draws the reader's name faintly and diagonally across the page, so a
// screenshot or photo still shows whose copy it was.
function drawWatermark(canvas: HTMLCanvasElement, text: string) {
  const ctx = canvas.getContext("2d");
  if (!ctx || !text) return;
  const { width: w, height: h } = canvas;
  const size = Math.max(12, Math.round(w / 30));
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 0.09;
  ctx.fillStyle = "#0b1d2e";
  ctx.font = `600 ${size}px system-ui, sans-serif`;
  ctx.translate(w / 2, h / 2);
  ctx.rotate(-Math.PI / 6);
  const stepX = ctx.measureText(text).width + size * 4;
  const stepY = size * 7;
  const reach = Math.hypot(w, h);
  for (let y = -reach, row = 0; y < reach; y += stepY, row++) {
    for (let x = -reach + (row % 2 ? stepX / 2 : 0); x < reach; x += stepX) {
      ctx.fillText(text, x, y);
    }
  }
  ctx.restore();
}

function SheetPage({
  doc,
  pageNumber,
  size,
  cssWidth,
  watermark,
}: {
  doc: PDFDocumentProxy;
  pageNumber: number;
  size: Size;
  cssWidth: number;
  watermark: string;
}) {
  const holderRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(false);
  const cssHeight = Math.round((cssWidth * size.h) / size.w);

  // Only draw pages that are on screen or close to it.
  useEffect(() => {
    const el = holderRef.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => setNear(entries[0].isIntersecting), {
      rootMargin: "1200px 0px",
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!near || cssWidth <= 0) return;
    let task: RenderTask | null = null;
    let cancelled = false;
    (async () => {
      const page = await doc.getPage(pageNumber);
      if (cancelled) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const viewport = page.getViewport({ scale: (cssWidth / size.w) * dpr });
      // Draw off screen first so zooming doesn't flash a blank page.
      const off = document.createElement("canvas");
      off.width = Math.floor(viewport.width);
      off.height = Math.floor(viewport.height);
      task = page.render({ canvas: off, viewport });
      try {
        await task.promise;
      } catch {
        return; // cancelled by a newer zoom, or the viewer closed
      }
      if (cancelled) return;
      drawWatermark(off, watermark);
      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.width = off.width;
      canvas.height = off.height;
      canvas.getContext("2d")?.drawImage(off, 0, 0);
    })();
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [doc, pageNumber, size.w, cssWidth, near, watermark]);

  return (
    <div
      ref={holderRef}
      className="relative mx-auto bg-white shadow-[0_2px_10px_rgba(11,29,46,0.12)]"
      style={{ width: cssWidth, height: cssHeight }}
    >
      <canvas
        ref={canvasRef}
        aria-label={`Page ${pageNumber}`}
        className="block select-none"
        style={{ width: cssWidth, height: cssHeight, WebkitTouchCallout: "none" }}
        draggable={false}
      />
    </div>
  );
}

export function SheetViewer({
  sheetId,
  title,
  subtitle,
  watermark,
}: {
  sheetId: string;
  title: string;
  subtitle: string;
  watermark: string;
}) {
  const router = useRouter();
  const pagesRef = useRef<HTMLDivElement>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [sizes, setSizes] = useState<Size[]>([]);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [fitWidth, setFitWidth] = useState(0);

  // Load the PDF through our own server and open it with pdf.js.
  useEffect(() => {
    let cancelled = false;
    let opened: PDFDocumentProxy | null = null;
    (async () => {
      try {
        const res = await fetch(`/student/lectures/sheets/${sheetId}/file`, {
          headers: { "x-sheet-viewer": "1" },
          cache: "no-store",
        });
        if (res.status === 401) throw new ViewerError("Your session has ended. Please sign in again.");
        if (!res.ok || !res.body) throw new ViewerError("We couldn't load this sheet. Please try again.");

        const total = Number(res.headers.get("content-length")) || 0;
        const reader = res.body.getReader();
        const chunks: Uint8Array[] = [];
        let received = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
          received += value.length;
          if (total && !cancelled) setProgress(Math.min(99, Math.round((received / total) * 100)));
        }
        const data = new Uint8Array(received);
        let offset = 0;
        for (const c of chunks) {
          data.set(c, offset);
          offset += c.length;
        }

        const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
        pdfjs.GlobalWorkerOptions.workerSrc = new URL(
          "pdfjs-dist/legacy/build/pdf.worker.min.mjs",
          import.meta.url
        ).toString();
        const loaded = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
        opened = loaded;
        if (cancelled) return;

        const found: Size[] = [];
        for (let i = 1; i <= loaded.numPages; i++) {
          const vp = (await loaded.getPage(i)).getViewport({ scale: 1 });
          found.push({ w: vp.width, h: vp.height });
        }
        if (cancelled) return;
        setSizes(found);
        setDoc(loaded);
      } catch (e) {
        if (!cancelled) {
          setError(
            e instanceof ViewerError ? e.message : "We couldn't open this sheet. Please try again."
          );
        }
      }
    })();
    return () => {
      cancelled = true;
      opened?.destroy();
    };
  }, [sheetId]);

  // Pages fit the available width (up to a comfortable reading width).
  useEffect(() => {
    const el = pagesRef.current;
    if (!el) return;
    const measure = () => setFitWidth(Math.min(el.clientWidth - 16, MAX_FIT_WIDTH));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // No saving or printing from the keyboard.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && (k === "p" || k === "s")) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function back() {
    if (window.history.length > 1) router.back();
    else router.push("/student/lectures");
  }

  const zoomIndex = ZOOMS.indexOf(zoom);
  const cssWidth = Math.round(fitWidth * zoom);

  return (
    <div onContextMenu={(e) => e.preventDefault()} className="select-none">
      {/* Printing gives a blank page. */}
      <style>{"@media print { html { display: none !important; } }"}</style>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <button
            type="button"
            onClick={back}
            className="cursor-pointer text-sm text-brand-navy hover:underline"
          >
            ← Back to classes
          </button>
          <h1 className="mt-2 break-words text-xl font-bold text-brand-navy">{title}</h1>
          {subtitle && <p className="mt-0.5 text-sm text-brand-ink/60">{subtitle}</p>}
        </div>
        {doc && (
          <div className="flex items-center gap-1 text-sm">
            <span className="mr-2 text-brand-ink/60">
              {doc.numPages} page{doc.numPages === 1 ? "" : "s"}
            </span>
            <button
              type="button"
              aria-label="Zoom out"
              disabled={zoomIndex <= 0}
              onClick={() => setZoom(ZOOMS[zoomIndex - 1])}
              className="h-9 w-9 cursor-pointer rounded-md border border-brand-navy/20 font-bold text-brand-navy hover:bg-brand-navy hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              −
            </button>
            <button
              type="button"
              aria-label="Fit to width"
              onClick={() => setZoom(1)}
              className="h-9 min-w-14 cursor-pointer rounded-md border border-brand-navy/20 px-2 text-xs font-semibold text-brand-navy hover:bg-brand-navy hover:text-white"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              aria-label="Zoom in"
              disabled={zoomIndex >= ZOOMS.length - 1}
              onClick={() => setZoom(ZOOMS[zoomIndex + 1])}
              className="h-9 w-9 cursor-pointer rounded-md border border-brand-navy/20 font-bold text-brand-navy hover:bg-brand-navy hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              +
            </button>
          </div>
        )}
      </div>

      <div
        ref={pagesRef}
        className="mt-4 overflow-x-auto rounded-2xl bg-brand-navy/5 px-2 py-4 sm:py-6"
      >
        {error ? (
          <p className="py-16 text-center text-sm text-red-700">{error}</p>
        ) : !doc ? (
          <p className="py-16 text-center text-sm text-brand-ink/60">
            Loading sheet{progress !== null ? ` ${progress}%` : "..."}
          </p>
        ) : (
          <div className="flex w-max min-w-full flex-col items-center gap-4">
            {sizes.map((size, i) => (
              <SheetPage
                key={i}
                doc={doc}
                pageNumber={i + 1}
                size={size}
                cssWidth={cssWidth}
                watermark={watermark}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
