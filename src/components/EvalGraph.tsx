import React, { useState } from 'react'
import {
  evalGraphDomain,
  formatAxisPawns,
  formatEvalPawns,
  formatEvalTooltip,
  type EvalPoint,
} from '../utils/evalDisplay'

interface EvalGraphProps {
  points: EvalPoint[]
}

const EvalGraph: React.FC<EvalGraphProps> = ({ points }) => {
  const domain = evalGraphDomain(points)
  const [active, setActive] = useState<number | null>(null)
  const span = domain.max - domain.min || 1
  const xOf = (index: number) => (points.length <= 1 ? 50 : (index / (points.length - 1)) * 100)
  const yOf = (cp: number) => ((domain.max - cp) / span) * 100
  const activePoint = points.find((point) => point.moveNumber === active) ?? null

  return (
    <section className="eval-graph" aria-labelledby="eval-graph-title">
      <h2 id="eval-graph-title" className="eval-graph__title">Evaluation graph</h2>
      <div className="eval-graph__plot">
        <span className="eval-graph__tick">{formatAxisPawns(domain.max)}</span>
        <div className="eval-graph__canvas" style={{ ['--eval-points' as string]: String(Math.max(points.length, 1)) }}>
          {points.length >= 2 && (
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" className="eval-graph__svg">
              <polyline
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                vectorEffect="non-scaling-stroke"
                points={points.map((point, index) => `${xOf(index)},${yOf(point.evalCp)}`).join(' ')}
              />
            </svg>
          )}
          {points.map((point, index) => (
            <button
              key={`${point.moveNumber}-${point.notation}`}
              type="button"
              className="eval-graph__point"
              style={{ left: `${xOf(index)}%`, top: `${yOf(point.evalCp)}%` }}
              aria-label={`Evaluation ${point.moveNumber}, ${point.notation}, ${formatEvalPawns(point.evalCp)}`}
              aria-describedby={active === point.moveNumber ? 'eval-graph-tip' : undefined}
              onMouseEnter={() => setActive(point.moveNumber)}
              onMouseLeave={(event) => {
                if (event.currentTarget !== document.activeElement) setActive(null)
              }}
              onFocus={() => setActive(point.moveNumber)}
              onBlur={() => setActive(null)}
            />
          ))}
        </div>
        <span className="eval-graph__tick">{formatAxisPawns(domain.min)}</span>
      </div>
      {activePoint && (
        <p id="eval-graph-tip" role="tooltip" className="eval-graph__tip">
          {formatEvalTooltip(activePoint)}
        </p>
      )}
    </section>
  )
}

export default EvalGraph
