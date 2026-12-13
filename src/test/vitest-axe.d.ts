import 'vitest'
import type { AxeResults } from 'axe-core'

declare module 'vitest' {
  interface Assertion<T> {
    toHaveNoViolations(this: T extends AxeResults ? Assertion<T> : never): void
  }

  interface AsymmetricMatchersContaining {
    toHaveNoViolations(): void
  }
}
