import { useEffect, type ReactNode } from 'react'
import { addMonths, monthLabel } from '../lib/format'

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="btn ghost sm" onClick={onClose} aria-label="Fechar">✕</button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function MonthPicker({ value, onChange }: { value: string; onChange: (m: string) => void }) {
  return (
    <div className="month-picker">
      <button onClick={() => onChange(addMonths(value, -1))} aria-label="Mês anterior">‹</button>
      <span>{monthLabel(value)}</span>
      <button onClick={() => onChange(addMonths(value, 1))} aria-label="Próximo mês">›</button>
    </div>
  )
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T
  options: { value: T; label: string }[]
  onChange: (v: T) => void
}) {
  return (
    <div className="segmented" role="tablist">
      {options.map((o) => (
        <button key={o.value} type="button" role="tab" aria-selected={value === o.value}
          className={value === o.value ? 'active' : ''} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** goal: encher a barra é bom (fatura paga). Sem ele, ela é um limite e alerta perto do fim. */
export function Progress({ value, max, goal }: { value: number; max: number; goal?: boolean }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0
  const cls = goal ? (value >= max ? 'done' : '') : value > max ? 'over' : pct >= 80 ? 'warn' : ''
  return (
    <div className="bar-track" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div className={`bar-fill ${cls}`} style={{ width: `${pct}%` }} />
    </div>
  )
}
