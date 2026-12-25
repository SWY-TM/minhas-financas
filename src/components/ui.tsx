import { useEffect, useRef, type InputHTMLAttributes, type ReactNode } from 'react'
import { addMonths, monthLabel, shortDate } from '../lib/format'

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

type DateInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange' | 'className'> & {
  value: string
  onChange: (date: string) => void
  className?: string
}

/**
 * Campo de data que mostra DD/MM/AA em qualquer aparelho. O formato do campo nativo depende do
 * sistema (o iPhone mostra "21 de dez. de 2026" e não cabe em meia linha), então o campo nativo
 * fica invisível por cima do texto: o toque continua abrindo o calendário do aparelho.
 */
export function DateInput({ value, onChange, className = '', ...rest }: DateInputProps) {
  const ref = useRef<HTMLInputElement>(null)
  const openPicker = () => {
    try { ref.current?.showPicker?.() } catch { /* sem suporte: o navegador abre o seu próprio */ }
  }
  return (
    <span className={`input date-input ${className}`}>
      <span className={value ? 'date-text' : 'date-text muted'} aria-hidden="true">{value ? shortDate(value) : 'DD/MM/AA'}</span>
      <svg className="date-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" />
      </svg>
      <input ref={ref} type="date" value={value} onChange={(e) => onChange(e.target.value)} onClick={openPicker} {...rest} />
    </span>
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
