import { useMemo } from 'react'
import { useExport } from '@/hooks/useExport'
import { useProject } from '@/hooks/useProject'
import { useEngineState, useLayoutEngine } from '@/layout-engine'
import { buildProblems } from '@/lib/build-limit'
import { loosePocketsText } from '@/lib/loose-pockets'
import { enginePatternLayout } from '@/lib/pattern-edits'
import { loosePocketCount } from '../../../../shared/patterns'
import { DEFAULT_GRIDFINITY_CONFIG } from '../../../../shared/types/project'

/**
 * What is wrong with what is checked for export: what couldn't be built, pockets in no bin,
 * and what each build warned of. What is too big for the print bed is said under the printer
 * (`TooBig`).
 */
export default function BuildWarnings(): React.JSX.Element {
  const engine = useLayoutEngine()
  const { tick } = useEngineState()
  const bakeResults = useProject((s) => s.bakeResults)
  const bakeStatus = useProject((s) => s.bakeStatus)
  const bakeReasons = useProject((s) => s.bakeReasons)
  const { chosen } = useExport()
  const { baseUnit } = useProject((s) => s.project?.gridfinity) ?? DEFAULT_GRIDFINITY_CONFIG

  const problems = buildProblems(chosen, baseUnit, bakeStatus, bakeReasons)
  const loose = useMemo(
    () => loosePocketsText(engine ? loosePocketCount(enginePatternLayout(engine)) : 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [engine, tick]
  )
  const warnings = useMemo(
    () => chosen.flatMap((item) => bakeResults.get(item.id)?.warnings ?? []),
    [bakeResults, chosen]
  )

  return (
    <>
      {problems.map((problem, i) => (
        <p key={i} className="text-[10px] text-red-700 dark:text-red-400">
          {problem}
        </p>
      ))}

      {loose && <p className="text-[10px] text-amber-700 dark:text-amber-500">{loose}</p>}

      {warnings.length > 0 && (
        <ul className="space-y-0.5 text-[10px] text-amber-700 dark:text-amber-500">
          {warnings.map((warning, i) => (
            <li key={i}>{warning}</li>
          ))}
        </ul>
      )}
    </>
  )
}
