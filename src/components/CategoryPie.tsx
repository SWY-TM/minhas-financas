import { useEffect, useState } from 'react'
import { Cell, Pie, PieChart, ResponsiveContainer } from 'recharts'
import { money } from '../lib/format'

export interface Slice {
  key: string
  label: string
  value: number // centavos
}

// Paleta categórica validada (ordem fixa); passou de 7 fatias, o resto vira "Outras".
const SLOTS = 7
const color = (i: number, isOther: boolean) => (isOther ? 'var(--series-other)' : `var(--series-${i + 1})`)

export function CategoryPie({ data }: { data: Slice[] }) {
  const [hovered, setHovered] = useState<string | null>(null) // mouse em cima
  const [pinned, setPinned] = useState<string | null>(null) // toque ou clique
  const active = hovered ?? pinned

  // Tocar ou clicar fora das fatias e da legenda volta ao total.
  // pointerup não dispara ao rolar a tela com o dedo, então rolar não perde a escolha.
  useEffect(() => {
    const onUp = (e: PointerEvent) => {
      if (e.target instanceof Element && e.target.closest('.recharts-pie-sector, .pie-legend li')) return
      setHovered(null)
      setPinned(null)
    }
    document.addEventListener('pointerup', onUp)
    return () => document.removeEventListener('pointerup', onUp)
  }, [])

  const toggle = (key: string) => {
    setHovered(null)
    setPinned(pinned === key ? null : key)
  }

  const sorted = [...data].sort((a, b) => b.value - a.value)
  const total = sorted.reduce((s, d) => s + d.value, 0)
  const slices =
    sorted.length > SLOTS + 1
      ? [...sorted.slice(0, SLOTS), { key: '__other', label: `Outras (${sorted.length - SLOTS})`, value: sorted.slice(SLOTS).reduce((s, d) => s + d.value, 0) }]
      : sorted
  const pct = (v: number) =>
    total ? `${((v / total) * 100).toLocaleString('pt-BR', { maximumFractionDigits: v / total < 0.1 ? 1 : 0 })}%` : ''
  const activeSlice = slices.find((s) => s.key === active)

  const geometry = {
    dataKey: 'value',
    nameKey: 'label',
    innerRadius: '62%',
    outerRadius: '96%',
    paddingAngle: slices.length > 1 ? 1 : 0,
    isAnimationActive: false,
  } as const

  return (
    <div className="pie-host">
    <div className="pie-wrap">
      <div className="pie-box">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart accessibilityLayer={false}>
            <Pie
              data={slices}
              {...geometry}
              rootTabIndex={-1}
              stroke="var(--surface)"
              strokeWidth={2}
              onMouseEnter={(_, i) => setHovered(slices[i].key)}
              onMouseLeave={() => setHovered(null)}
              onClick={(_, i) => toggle(slices[i].key)}
            >
              {slices.map((s, i) => (
                <Cell key={s.key} fill={color(i, s.key === '__other')} />
              ))}
            </Pie>
            {/* Contorno da fatia escolhida, por cima das vizinhas */}
            {activeSlice && (
              <Pie className="pie-outline" data={slices} {...geometry} rootTabIndex={-1}>
                {slices.map((s) => (
                  <Cell key={s.key} fill="none" strokeWidth={3} strokeLinejoin="round"
                    stroke={s.key === active ? 'var(--text)' : 'none'} />
                ))}
              </Pie>
            )}
          </PieChart>
        </ResponsiveContainer>
        <div className="pie-center">
          <span className="small muted">{activeSlice ? activeSlice.label : 'Total'}</span>
          <b className="num">{money(activeSlice ? activeSlice.value : total)}</b>
          {activeSlice && <span className="small muted">{pct(activeSlice.value)}</span>}
        </div>
      </div>
      <ul className="pie-legend">
        {slices.map((s, i) => (
          <li key={s.key} className={active === s.key ? 'active' : ''}
            onMouseEnter={() => setHovered(s.key)} onMouseLeave={() => setHovered(null)} onClick={() => toggle(s.key)}>
            <span className="sw" style={{ background: color(i, s.key === '__other') }} />
            <span className="nm">{s.label}</span>
            <span className="num">{money(s.value)}</span>
            <span className="pc num">{pct(s.value)}</span>
          </li>
        ))}
      </ul>
    </div>
    </div>
  )
}
