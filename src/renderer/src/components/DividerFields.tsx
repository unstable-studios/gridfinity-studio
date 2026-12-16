import { useState } from 'react'
import { NumericInput } from '@/components/ui/numeric-input'
import type { LayoutEngine } from '@/layout-engine'
import type { DividerShape } from '@/layout-engine/types'
import { dividerAdjuster, dividerValue, type DividerField } from '@/lib/divider-adjuster'
import { shared } from '@/lib/selection-fields'
import {
  MAX_DIVIDER_THICKNESS,
  MIN_DIVIDER_LENGTH,
  MIN_DIVIDER_THICKNESS
} from '../../../shared/dividers'

/**
 * A divider's length, angle and thickness. Its position is set with the other shapes'. Each
 * adjustment is one undo step.
 */
export function DividerFields({
  engine,
  dividers,
  disabled
}: {
  engine: LayoutEngine
  dividers: DividerShape[]
  disabled: boolean
}): React.JSX.Element {
  const [adjuster] = useState(() => dividerAdjuster(engine))
  const ids = dividers.map((divider) => divider.id)

  const field = (
    label: string,
    name: string,
    key: DividerField,
    options: { suffix: string; step: number; fineStep: number; min: number; max?: number }
  ): React.JSX.Element => {
    const value = shared(dividers.map((divider) => dividerValue(divider, key)))
    return (
      <NumericInput
        label={label}
        ariaLabel={name}
        value={value.value}
        mixed={value.mixed}
        disabled={disabled}
        precision={key === 'thickness' ? 2 : 1}
        {...options}
        onChange={(v, how) => adjuster.adjust(ids, key, v, how)}
        onCommit={adjuster.commit}
      />
    )
  }

  return (
    <div className="space-y-1">
      <div className="grid grid-cols-2 gap-1">
        {field('L', 'Length', 'length', {
          suffix: 'mm',
          step: 1,
          fineStep: 0.1,
          min: MIN_DIVIDER_LENGTH
        })}
        {field('∠', 'Angle', 'angle', { suffix: '°', step: 15, fineStep: 1, min: 0, max: 180 })}
      </div>
      {field('T', 'Thickness', 'thickness', {
        suffix: 'mm',
        step: 0.1,
        fineStep: 0.05,
        min: MIN_DIVIDER_THICKNESS,
        max: MAX_DIVIDER_THICKNESS
      })}
    </div>
  )
}
