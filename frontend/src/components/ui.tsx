import { type ReactNode, useEffect, useId, useLayoutEffect, useRef } from "react";
import { useI18n } from "../i18n";
import type { Status, Wine, Years } from "../types";

/** A panel over the lower part of the screen. The scene above stays usable. */
export function Sheet({
  title, onClose, children, onHeight, tall = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  onHeight?: (pixels: number) => void;
  tall?: boolean;
}) {
  const { t } = useI18n();
  const ref = useRef<HTMLElement>(null);
  const titleId = useId();
  useLayoutEffect(() => {
    if (!onHeight || !ref.current) return;
    const observer = new ResizeObserver(([entry]) => {
      // On wide screens the sheet sits beside the scene and hides nothing.
      const wide = matchMedia("(min-width: 800px)").matches;
      onHeight(wide ? 0 : entry.borderBoxSize[0].blockSize);
    });
    observer.observe(ref.current);
    return () => {
      observer.disconnect();
      onHeight(0);
    };
  }, [onHeight]);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    ref.current?.focus({ preventScroll: true });
    return () => before?.focus?.({ preventScroll: true });
  }, []);
  return (
    <section
      ref={ref}
      className={tall ? "sheet sheet-tall" : "sheet"}
      role="dialog"
      aria-labelledby={titleId}
      tabIndex={-1}
      onKeyDown={(e) => e.key === "Escape" && onClose()}
    >
      <header className="sheet-head">
        <h2 id={titleId}>{title}</h2>
        <button className="quiet" onClick={onClose}>{t.close}</button>
      </header>
      <div className="sheet-body">{children}</div>
    </section>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

export function NumberField({
  label, value, onChange, ...rest
}: {
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
  min?: number;
  max?: number;
  step?: number | "any";
  required?: boolean;
}) {
  return (
    <Field label={label}>
      <input
        type="number"
        inputMode="decimal"
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
        {...rest}
      />
    </Field>
  );
}

export function Choices<T extends string | number | boolean | null>({
  label, options, value, onChange,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T | T[];
  onChange: (value: T) => void;
}) {
  const active = (v: T) => (Array.isArray(value) ? value.includes(v) : value === v);
  return (
    <div className="choices" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          aria-pressed={active(o.value)}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function StatusTag({ status }: { status: Status }) {
  const { t } = useI18n();
  return <span className={`status status-${status}`}>{t[status]}</span>;
}

/** The life of a wine on one line: the thick part is its peak, the notch is today. */
export function LifeLine({ years, status, year }: { years: Years; status: Status; year: number }) {
  const { t } = useI18n();
  const start = Math.min(years.drink_from, year) - 1;
  const end = Math.max(years.drink_to, year) + 1;
  const at = (y: number) => `${((y - start) / (end - start)) * 100}%`;
  const span = (a: number, b: number) => ({ left: at(a), right: `calc(100% - ${at(b)})` });
  return (
    <div
      className={`life tone-${status}`}
      role="img"
      aria-label={`${t.drinkBetween(years.drink_from, years.drink_to)}, ${t.best(years.peak_from, years.peak_to)}`}
    >
      <div className="life-track">
        <i className="life-window" style={span(years.drink_from, years.drink_to + 0.5)} />
        <i className="life-peak" style={span(years.peak_from, years.peak_to + 0.5)} />
        <b className="life-now" style={{ left: at(year + 0.25) }} />
      </div>
      <div className="life-years" aria-hidden>
        <span>{years.drink_from}</span>
        <span>{years.drink_to}</span>
      </div>
    </div>
  );
}

export const wineTitle = (wine: Wine) => wine.producer || wine.name;
export const wineSubtitle = (wine: Wine) =>
  [wine.producer ? wine.name : wine.appellation !== wine.name && wine.appellation, wine.vintage]
    .filter(Boolean)
    .join(" ");

export function Message({ children }: { children: ReactNode }) {
  return <p className="message" role="alert">{children}</p>;
}
