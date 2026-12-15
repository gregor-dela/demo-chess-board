import '@testing-library/jest-dom'
import 'jest-axe/extend-expect'

await installWebCrypto()

async function installWebCrypto(): Promise<void> {
  const scope = globalThis as typeof globalThis & { crypto?: Crypto }
  if (scope.crypto?.subtle) return

  const specifier = 'node:crypto'
  const nodeCrypto = (await import(specifier)) as { webcrypto: Crypto }
  const webcrypto = nodeCrypto.webcrypto
  try {
    Object.defineProperty(scope, 'crypto', {
      value: webcrypto,
      configurable: true,
      writable: true,
    })
  } catch {
    if (!scope.crypto) throw new Error('Web Crypto is not available')
    Object.defineProperty(scope.crypto, 'subtle', {
      value: webcrypto.subtle,
      configurable: true,
    })
  }
}

