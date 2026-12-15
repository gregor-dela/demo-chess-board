import React from 'react'
import type { BoardOrientation } from '../types/chess'
import type { EvalBarModel } from '../utils/evalDisplay'

interface EvalBarProps {
  model: EvalBarModel
  orientation: BoardOrientation
}

const EvalBar: React.FC<EvalBarProps> = ({ model, orientation }) => {
  const whiteAtBottom = orientation === 'whiteBottom'
  return (
    <div className="eval-bar">
      <div
        className="eval-bar__track"
        role="meter"
        aria-label="Evaluation from White's point of view"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={model.whitePercent}
        aria-valuetext={model.label}
        style={{ flexDirection: whiteAtBottom ? 'column-reverse' : 'column' }}
      >
        <div className="eval-bar__white" style={{ flexGrow: model.whitePercent }} />
        <div className="eval-bar__black" style={{ flexGrow: 100 - model.whitePercent }} />
      </div>
      <p className="eval-bar__label">{model.label}</p>
    </div>
  )
}

export default EvalBar
