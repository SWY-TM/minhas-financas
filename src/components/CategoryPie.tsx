import { useState } from 'react'
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'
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
  const [active, setActive] = useState<string | null>(null)
  const sorted = [...data].sort((a, b) => b.value - a.value)
  const total = sorted.reduce((s, d) => s + d.value, 0)
  const slices =
    sorted.length > SLOTS + 1
      ? [...sorted.slice(0, SLOTS), { key: '__other', label: `Outras (${sorted.length - SLOTS})`, value: sorted.slice(SLOTS).reduce((s, d) => s + d.value, 0) }]
      : sorted
  const pct = (v: number) =>
    total ? `${((v / total) * 100).toLocaleString('pt-BR', { maximumFractionDigits: v / total < 0.1 ? 1 : 0 })}%` : ''
  const activeSlice = slices.find((s) => s.key === active)

  return (
    <div className="pie-host">
    <div className="pie-wrap">
      <div className="pie-box">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={slices}
              dataKey="value"
              nameKey="label"
              innerRadius="62%"
              outerRadius="96%"
              paddingAngle={slices.length > 1 ? 1 : 0}
              stroke="var(--surface)"
              strokeWidth={2}
              isAnimationActive={false}
              onMouseEnter={(_, i) => setActive(slices[i].key)}
              onMouseLeave={() => setActive(null)}
            >
              {slices.map((s, i) => (
                <Cell key={s.key} fill={color(i, s.key === '__other')}
                  opacity={active && active !== s.key ? 0.45 : 1} />
              ))}
            </Pie>
            <Tooltip
              content={({ active: a, payload }) =>
                a && payload?.length ? (
                  <div className="chart-tooltip">
                    <div className="t">{payload[0].name}</div>
                    <div className="num">{money(Number(payload[0].value))} · {pct(Number(payload[0].value))}</div>
                  </div>
                ) : null
              }
            />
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
            onMouseEnter={() => setActive(s.key)} onMouseLeave={() => setActive(null)}>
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
