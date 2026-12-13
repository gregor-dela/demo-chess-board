declare module 'jest-axe' {
  import type { AxeResults, RunOptions, Spec } from 'axe-core'

  export interface JestAxeConfigureOptions extends RunOptions {
    globalOptions?: Spec
    impactLevels?: Array<'minor' | 'moderate' | 'serious' | 'critical'>
  }

  export type JestAxe = (
    html: Element | string,
    options?: JestAxeConfigureOptions
  ) => Promise<AxeResults>

  export function configureAxe(options?: JestAxeConfigureOptions): JestAxe
  export const axe: JestAxe
  export const toHaveNoViolations: {
    toHaveNoViolations(results: AxeResults): {
      actual: AxeResults['violations']
      message: () => string | undefined
      pass: boolean
    }
  }
}

declare module 'jest-axe/extend-expect' {}
