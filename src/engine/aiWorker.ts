import { runAiRequest, type AiWorkerRequest } from './aiProtocol'

/**
 * Vstopna točka Web Workerja: preveže sporočila na iskalno logiko iz `aiProtocol`.
 *
 * V pravi worker niti `window` ne obstaja, v glavni niti (in v jsdom) pa obstaja,
 * zato se ta veja tam ne izvede.
 */
const isWorkerScope = typeof self !== 'undefined' && typeof window === 'undefined'

if (isWorkerScope) {
  const scope = self as unknown as {
    onmessage: ((event: MessageEvent<AiWorkerRequest>) => void) | null
    postMessage: (message: unknown) => void
  }
  scope.onmessage = (event) => {
    void runAiRequest(event.data, (message) => scope.postMessage(message))
  }
}
