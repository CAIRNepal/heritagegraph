'use client';

import { useCallback, useEffect, useState, type KeyboardEvent, type PointerEvent } from 'react';

import { cn } from '@/lib/utils';

interface ResizeHandleProps {
  /** Current width in px of the column this handle resizes. */
  value: number;
  min: number;
  max: number;
  /** `start`: the column is on the left of the handle (drag right = wider). `end`: on the right (drag left = wider). */
  edge: 'start' | 'end';
  onChange: (width: number) => void;
  onReset: () => void;
  label: string;
  className?: string;
}

const STEP = 16;

/** A vertical drag handle: pointer drag, arrow keys (Shift = larger step), Home/End, double-click to reset. */
export function ResizeHandle({ value, min, max, edge, onChange, onReset, label, className }: ResizeHandleProps) {
  const [dragging, setDragging] = useState(false);
  const clamp = useCallback((w: number) => Math.min(max, Math.max(min, Math.round(w))), [min, max]);

  // Keep text selection and the cursor stable while dragging, even over other elements.
  useEffect(() => {
    if (!dragging) return;
    const { cursor, userSelect } = document.body.style;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    return () => {
      document.body.style.cursor = cursor;
      document.body.style.userSelect = userSelect;
    };
  }, [dragging]);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const startX = e.clientX;
    const startW = value;
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    setDragging(true);
    const sign = edge === 'start' ? 1 : -1;
    const move = (ev: globalThis.PointerEvent) => onChange(clamp(startW + sign * (ev.clientX - startX)));
    const end = () => {
      setDragging(false);
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', end);
      target.removeEventListener('pointercancel', end);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', end);
    target.addEventListener('pointercancel', end);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? STEP * 4 : STEP;
    const grow = edge === 'start' ? 'ArrowRight' : 'ArrowLeft';
    const shrink = edge === 'start' ? 'ArrowLeft' : 'ArrowRight';
    if (e.key === grow) onChange(clamp(value + step));
    else if (e.key === shrink) onChange(clamp(value - step));
    else if (e.key === 'Home') onChange(min);
    else if (e.key === 'End') onChange(max);
    else if (e.key === 'Enter') onReset();
    else return;
    e.preventDefault();
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      onDoubleClick={onReset}
      className={cn(
        'group absolute inset-y-0 z-30 hidden w-3 -translate-x-1/2 cursor-col-resize touch-none lg:block',
        'focus-visible:outline-none',
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          'mx-auto block h-full w-px bg-transparent transition-colors group-hover:w-0.5 group-hover:bg-primary/60',
          'group-focus-visible:w-0.5 group-focus-visible:bg-primary',
          dragging && 'w-0.5 bg-primary',
        )}
      />
    </div>
  );
}
