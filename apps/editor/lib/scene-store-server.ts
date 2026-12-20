import type { SceneOperations } from '@pascal-app/mcp/operations'
import { customerDataDir, customerPrincipal } from './decoratus-customer-auth'
import type { SceneStore } from '@pascal-app/mcp/storage'

/**
 * Per-process singleton. The factory is async because backend modules are
 * dynamically imported — we cache the in-flight promise so concurrent calls
 * during a cold start share a single instantiation.
 */
let cachedStore: Promise<SceneStore> | null = null
let cachedOperations: Promise<SceneOperations> | null = null

export function getSceneStore(): Promise<SceneStore> {
  if (!cachedStore) {
    cachedStore = (async () => {
      const mod = (await import('@pascal-app/mcp/storage')) as {
        createSceneStore: (env?: NodeJS.ProcessEnv) => Promise<SceneStore>
      }
      return mod.createSceneStore(process.env)
    })()
  }
  return cachedStore
}

const customerOperations = new Map<string, Promise<SceneOperations>>()

export function getSceneOperations(request?: Request): Promise<SceneOperations> {
  const principal = request && customerPrincipal(request)
  if (principal) return customerOperationsFor(principal)
  if (!cachedOperations) {
    cachedOperations = (async () => {
      const store = await getSceneStore()
      const mod = (await import('@pascal-app/mcp/operations')) as {
        createSceneOperations: (options: { store: SceneStore }) => SceneOperations
      }
      return mod.createSceneOperations({ store })
    })()
  }
  return cachedOperations
}

/**
 * Test-only helper to reset the cached singleton. Not exported for production
 * callers.
 */
export function __resetSceneStoreForTests(): void {
  cachedStore = null
  cachedOperations = null
}

/**
 * Test-only injection: other test files in the same bun process may have
 * mock.module'd the '@pascal-app/mcp/*' subpaths (the mocks stick for
 * later dynamic imports on some platforms), so route tests inject REAL
 * instances built from relative source imports instead.
 */
export function __setSceneStoreForTests(store: SceneStore, operations: SceneOperations): void {
  cachedStore = Promise.resolve(store)
  cachedOperations = Promise.resolve(operations)
}

export function customerOperationsFor(principal: string): Promise<SceneOperations> {
  if (!/^[a-f0-9]{64}$/.test(principal)) throw Error('Invalid workspace')
  let operations = customerOperations.get(principal)
  if (!operations) {
    operations = (async () => {
      const storage = await import('@pascal-app/mcp/storage')
      const { createSceneOperations } = await import('@pascal-app/mcp/operations')
      const store = await storage.createSceneStore({ ...process.env, PASCAL_DB_PATH: undefined, PASCAL_DATA_DIR: customerDataDir(principal), PROPERTYOS_WORKSPACE: principal })
      return createSceneOperations({ store })
    })()
    customerOperations.set(principal, operations)
    void operations.catch(() => { if (customerOperations.get(principal) === operations) customerOperations.delete(principal) })
  }
  return operations
}
