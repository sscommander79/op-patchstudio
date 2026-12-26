import { useRef, useEffect, useState, useCallback } from 'react';
import { useStudioCanvasColors } from '../../hooks/useStudioCanvasTheme';
import { getPeakSummary, queryPeaks, type PeakSummary } from '../../utils/waveformPeaks';

const darkWaveformColors = {
  outside: '#171717',
  inside: '#252525',
  waveform: '#ececec',
  secondary: '#b8b8b8',
  accent: '#ff6b26',
};

interface SmallWaveformProps {
  darkSurface?: boolean;
  audioBuffer: AudioBuffer | null;
  inPoint?: number;
  outPoint?: number;
  loopStart?: number;
  loopEnd?: number;
  onMarkersChange?: (markers: {
    inPoint: number;
    outPoint: number;
    loopStart?: number;
    loopEnd?: number;
  }) => void;
  height?: number;
  onZoomEdit?: () => void;
  zoomButtonId?: string;
}

export function SmallWaveform({
  audioBuffer,
  darkSurface = false,
  inPoint = 0,
  outPoint,
  loopStart,
  loopEnd,
  onMarkersChange,
  height = 44,
  onZoomEdit,
  zoomButtonId,
}: SmallWaveformProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null),
    zoomButtonRef = useRef<HTMLButtonElement>(null);
  const themeColors = useStudioCanvasColors();
  const canvasColors = darkSurface ? darkWaveformColors : themeColors;
  const [dragState, setDragState] = useState<{
    type: 'inPoint' | 'outPoint' | 'loopStart' | 'loopEnd' | null;
    startX: number;
  }>({ type: null, startX: 0 });

  // Without anyone to tell, dragging a marker would do nothing.
  const canDrag = !onZoomEdit && !!onMarkersChange;
  const finalOutPoint = outPoint ?? (audioBuffer ? audioBuffer.length : 0);

  // Check if this is a multisample (has loop points)
  const hasLoopPoints = loopStart !== undefined && loopEnd !== undefined;

  // Theme colors
  const c = {
    bg: 'var(--color-bg-primary)',
    bgAlt: 'var(--color-bg-secondary)',
    border: 'var(--color-border-light)',
    text: 'var(--color-text-primary)',
    textSecondary: darkSurface ? '#d4d4d4' : 'var(--color-text-secondary)',
    action: 'var(--color-interactive-focus)',
  };

  const drawWaveformPath = (
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    channel: PeakSummary['channels'][number],
    data: Float32Array,
    color: string,
    offset: number,
    channelCount: number,
  ) => {
    const step = Math.ceil(channel.length / width);
    const amp = height / 2;

    ctx.fillStyle = color;
    ctx.beginPath();

    for (let i = 0; i < width; i++) {
      // Stereo lanes cover the full clip; mono retains its existing ceil-step pixels.
      const start = channelCount === 1 ? i * step : Math.floor((i * channel.length) / width);
      const end =
        channelCount === 1
          ? (i + 1) * step
          : Math.max(start + 1, Math.floor(((i + 1) * channel.length) / width));
      const { min, max } = queryPeaks(channel, start, end, data);
      // Keep the original mono geometry; stereo channels have independent vertical lanes.
      ctx.rect(i, offset + (1 + min) * amp, 1, Math.max(1, (max - min) * amp));
    }
    ctx.fill();
  };

  const drawMarkers = useCallback(
    (ctx: CanvasRenderingContext2D, width: number, height: number, samples: number) => {
      if (!samples) return;
      const sampleToPixel = (sample: number) => (samples > 1 ? (sample / samples) * width : 0);
      const halfStroke = 1;
      const inX = Math.max(halfStroke, Math.min(width - halfStroke, sampleToPixel(inPoint)));
      const outX = Math.max(halfStroke, Math.min(width - halfStroke, sampleToPixel(finalOutPoint)));
      ctx.strokeStyle = canvasColors.waveform;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(inX, 0);
      ctx.lineTo(inX, height);
      ctx.moveTo(outX, 0);
      ctx.lineTo(outX, height);
      ctx.stroke();

      if (hasLoopPoints && loopStart !== undefined && loopEnd !== undefined) {
        const loopStartX = Math.max(
          halfStroke,
          Math.min(width - halfStroke, sampleToPixel(loopStart)),
        );
        const loopEndX = Math.max(halfStroke, Math.min(width - halfStroke, sampleToPixel(loopEnd)));
        ctx.strokeStyle = canvasColors.secondary;
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(loopStartX, 0);
        ctx.lineTo(loopStartX, height);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(loopEndX, 0);
        ctx.lineTo(loopEndX, height);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    },
    [canvasColors, finalOutPoint, hasLoopPoints, inPoint, loopEnd, loopStart],
  );

  // Main drawing function
  const drawWaveform = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !audioBuffer) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = canvas.width / window.devicePixelRatio;
    const height = canvas.height / window.devicePixelRatio;

    // Clear canvas
    ctx.clearRect(0, 0, width, height);

    // Draw background regions
    const sampleToPixel = (sample: number) =>
      audioBuffer.length > 1 ? (sample / audioBuffer.length) * width : 0;
    const inX = sampleToPixel(inPoint);
    const outX = sampleToPixel(finalOutPoint);

    // Out-of-bounds area (light grey)
    ctx.fillStyle = canvasColors.outside;
    ctx.fillRect(0, 0, width, height);

    // In-bounds area (white)
    ctx.fillStyle = canvasColors.inside;
    ctx.fillRect(inX, 0, outX - inX, height);

    const summary = getPeakSummary(audioBuffer);
    const laneHeight = height / summary.channels.length;
    summary.channels.forEach((channel, index) => {
      drawWaveformPath(
        ctx,
        width,
        laneHeight,
        channel,
        audioBuffer.getChannelData(index),
        canvasColors.waveform,
        index * laneHeight,
        summary.channels.length,
      );
    });
    drawMarkers(ctx, width, height, audioBuffer.length);
  }, [audioBuffer, canvasColors, drawMarkers, finalOutPoint, inPoint]);

  // Handle mouse interactions for dragging markers
  const handleMouseDown = (e: React.MouseEvent) => {
    if (!audioBuffer) return;

    const canvas = canvasRef.current;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const samples = audioBuffer.length;
    const canvasWidth = canvas.width / window.devicePixelRatio;

    const sampleToPixel = (sample: number) => (samples > 1 ? (sample / samples) * canvasWidth : 0);

    // Determine which marker is closest
    const markers: Array<{
      type: 'inPoint' | 'outPoint' | 'loopStart' | 'loopEnd';
      pos: number;
      tolerance: number;
    }> = [
      { type: 'inPoint' as const, pos: inPoint, tolerance: 10 },
      { type: 'outPoint' as const, pos: finalOutPoint, tolerance: 10 },
    ];

    if (hasLoopPoints && loopStart !== undefined && loopEnd !== undefined) {
      markers.push(
        { type: 'loopStart' as const, pos: loopStart, tolerance: 10 },
        { type: 'loopEnd' as const, pos: loopEnd, tolerance: 10 },
      );
    }

    let closestMarker: 'inPoint' | 'outPoint' | 'loopStart' | 'loopEnd' | null = null;
    let closestDistance = Infinity;

    for (const marker of markers) {
      const markerX = sampleToPixel(marker.pos);
      const distance = Math.abs(x - markerX);
      if (distance < marker.tolerance && distance < closestDistance) {
        closestMarker = marker.type;
        closestDistance = distance;
      }
    }

    if (closestMarker) {
      setDragState({ type: closestMarker, startX: x });
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!dragState.type || !audioBuffer) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const canvasWidth = canvas.width / window.devicePixelRatio;

    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const samples = audioBuffer.length;
    const newSample = Math.max(
      0,
      Math.min(samples - 1, Math.floor((x / canvasWidth) * (samples - 1))),
    );

    // Update marker position
    const newMarkers = {
      inPoint,
      outPoint: finalOutPoint,
      loopStart,
      loopEnd,
    };

    switch (dragState.type) {
      case 'inPoint':
        newMarkers.inPoint = Math.min(newSample, finalOutPoint - 1);
        break;
      case 'outPoint':
        newMarkers.outPoint = Math.max(newSample, inPoint + 1);
        break;
      case 'loopStart':
        if (loopEnd !== undefined) {
          newMarkers.loopStart = Math.min(newSample, loopEnd - 1);
        }
        break;
      case 'loopEnd':
        if (loopStart !== undefined) {
          newMarkers.loopEnd = Math.max(newSample, loopStart + 1);
        }
        break;
    }

    onMarkersChange?.(newMarkers);
  };

  const handleMouseUp = () => {
    setDragState({ type: null, startX: 0 });
  };

  // Draw waveform when component mounts or data changes
  useEffect(() => {
    drawWaveform();
  }, [drawWaveform]);

  // Handle canvas resize
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const resizeCanvas = () => {
      const container = canvas.parentElement;
      if (!container) return;

      const rect = container.getBoundingClientRect();
      if (rect.width > 0) {
        canvas.width = rect.width * window.devicePixelRatio;
        canvas.height = height * window.devicePixelRatio;
        canvas.style.width = `${rect.width}px`;
        canvas.style.height = `${height}px`;

        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.scale(window.devicePixelRatio, window.devicePixelRatio);
        }

        drawWaveform();
      }
    };

    const resizeObserver = new ResizeObserver(resizeCanvas);

    const container = canvas.parentElement;
    if (container) {
      resizeObserver.observe(container);
    }

    window.addEventListener('resize', resizeCanvas);

    // Initial resize
    resizeCanvas();

    return () => {
      window.removeEventListener('resize', resizeCanvas);
      resizeObserver.disconnect();
    };
  }, [height, drawWaveform]);

  const handleZoomClick = () => {
    if (!onZoomEdit) return;
    // The window gives the focus back to what has it now, and a finger or the waveform gives it to nothing.
    zoomButtonRef.current?.focus({ preventScroll: true });
    onZoomEdit();
  };

  const handleCanvasClick = (e: React.MouseEvent) => {
    // If clicking on zoom icon area, don't trigger zoom
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    // Check if click is in top-right corner (zoom icon area)
    if (x > rect.width - 30 && y < 30) {
      return;
    }

    // If onZoomEdit is provided, the waveform is clickable for zooming
    handleZoomClick();
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    // Prevent default to avoid double-tap zoom on mobile
    e.preventDefault();
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    // Handle touch as a click for zoom functionality
    if (!onZoomEdit) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const touch = e.changedTouches[0];
    const x = touch.clientX - rect.left;
    const y = touch.clientY - rect.top;

    // Check if touch is in top-right corner (zoom icon area)
    if (x > rect.width - 30 && y < 30) {
      return;
    }

    // If onZoomEdit is provided, the waveform is touchable for zooming
    handleZoomClick();
  };

  if (!audioBuffer) {
    return (
      <div
        style={{
          height,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: c.bgAlt,
          borderRadius: '3px',
          border: `1px solid ${c.border}`,
          color: c.textSecondary,
          fontSize: '0.7rem',
        }}
      >
        no sample
      </div>
    );
  }

  return (
    <div style={{ width: '100%', position: 'relative' }}>
      {/* Zoom icon in top-right corner */}
      {audioBuffer && onZoomEdit && (
        <button
          ref={zoomButtonRef}
          id={zoomButtonId}
          onClick={handleZoomClick}
          onTouchStart={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          onTouchEnd={(e) => {
            e.preventDefault();
            e.stopPropagation();
            handleZoomClick();
          }}
          style={{
            position: 'absolute',
            top: '2px',
            right: '2px',
            width: '24px',
            height: '24px',
            border: 'none',
            background: 'none',
            borderRadius: '0',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: c.textSecondary,
            fontSize: '14px',
            zIndex: 10,
            padding: 0,
          }}
          title="Zoom and edit waveform"
          aria-label="Zoom and edit waveform"
        >
          <i className="fas fa-search-plus" aria-hidden="true"></i>
        </button>
      )}
      <canvas
        ref={canvasRef}
        style={{
          width: '100%',
          height: height,
          cursor: dragState.type
            ? 'grabbing'
            : onZoomEdit && audioBuffer
              ? 'pointer'
              : canDrag
                ? 'grab'
                : 'default',
          border: `1px solid ${c.border}`,
          borderRadius: '3px',
          backgroundColor: c.bg,
          display: 'block',
        }}
        onMouseDown={canDrag ? handleMouseDown : undefined}
        onMouseMove={canDrag ? handleMouseMove : undefined}
        onMouseUp={canDrag ? handleMouseUp : undefined}
        onMouseLeave={canDrag ? handleMouseUp : undefined}
        onClick={handleCanvasClick}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      />
    </div>
  );
}
