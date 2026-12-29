import { CanceledError, isAxiosError } from 'axios'
import { useAuthStore } from '@/features/auth/store'
import { captureAccountScope } from '@/features/auth/accountScope'
import {
  executeSyncOperation,
  getSyncOperation,
  readSyncResource,
  type SyncCommand,
  type SyncResult,
  type SyncSnapshot,
} from '@/shared/api/generated/sync'
import { getUserProfile } from '@/shared/api/generated/user'
import type { UserData } from '@/features/user/types'
import {
  acceptSnapshot,
  confirmedSnapshot,
  type Resource,
} from './resourceState'
import { forgetCommand, readJournal, saveCommand } from './syncJournal'

type Payload = Record<string, unknown>
const queues = new Map<string, Promise<unknown>>()

export class SyncRejectedError extends Error {
  readonly name = 'SyncRejectedError'
  readonly rejected = true
  constructor(readonly result: SyncResult) {
    super(result.message)
  }
}
export class SyncUnknownError extends Error {
  readonly name = 'SyncUnknownError'
  readonly unknown = true
  constructor(readonly operationId: string) {
    super(
      'The save result is not yet known. Retry to check the same change safely.',
    )
  }
}
export const isSyncRejected = (error: unknown): error is SyncRejectedError =>
  error instanceof SyncRejectedError

export function pendingCommands(
  resource: Resource,
): ReadonlyArray<SyncCommand> {
  const state = useAuthStore.getState()

  if (state.status !== 'authenticated' || !state.userData?.id) return []

  return readJournal(resource, state.userData.id)
}

function actorId(): string {
  const state = useAuthStore.getState()

  if (state.status !== 'authenticated' || !state.userData?.id)
    throw new CanceledError('Confirm your account before saving')

  return state.userData.id
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (value && typeof value === 'object')
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, item]) => `${JSON.stringify(name)}:${canonical(item)}`)
      .join(',')}}`

  return JSON.stringify(value)
}
function enqueue<T>(
  resource: Resource,
  owner: string,
  work: () => Promise<T>,
): Promise<T> {
  const name = `${owner}:${resource}`
  const previous = queues.get(name) ?? Promise.resolve()
  const promise = previous.catch(() => {}).then(work)

  queues.set(name, promise)
  void promise
    .finally(() => {
      if (queues.get(name) === promise) queues.delete(name)
    })
    .catch(() => {})

  return promise
}

function validSnapshot(snapshot: SyncSnapshot): boolean {
  return (
    Number.isSafeInteger(snapshot?.revision) &&
    snapshot.revision >= 0 &&
    snapshot.data !== null &&
    typeof snapshot.data === 'object' &&
    !Array.isArray(snapshot.data)
  )
}

function confirmResult(result: SyncResult, owner: string, operationId: string) {
  if (
    result?.operationId !== operationId ||
    result.snapshot?.userId !== owner ||
    !validSnapshot(result.snapshot) ||
    !Number.isSafeInteger(result.appliedRevision) ||
    result.appliedRevision < 0 ||
    result.appliedRevision > result.snapshot.revision ||
    !Array.isArray(result.conflicts) ||
    typeof result.code !== 'string' ||
    typeof result.message !== 'string' ||
    !['APPLIED', 'REJECTED'].includes(result.outcome)
  )
    throw new SyncUnknownError(operationId)

  return result
}

async function send(
  resource: Resource,
  command: SyncCommand,
): Promise<SyncResult> {
  const scope = captureAccountScope()
  const { expectedUserId, operationId } = command
  let result: SyncResult

  try {
    result = await executeSyncOperation(resource, command, {
      headers: { 'Idempotency-Key': operationId },
      cache: false,
    } as object)
  } catch (error) {
    if (isAxiosError(error) && error.response?.status === 409) {
      await checkAccount(expectedUserId, scope)
    }
    // The command was persisted before dispatch. Rewriting it could undo
    // another tab's successful recovery after our response was lost.
    throw new SyncUnknownError(operationId)
  }
  if (result?.snapshot?.userId && result.snapshot.userId !== expectedUserId)
    await checkAccount(expectedUserId, scope)
  confirmResult(result, expectedUserId, operationId)
  forgetCommand(resource, command)

  return result
}

async function latest(
  resource: Resource,
  owner: string,
): Promise<SyncSnapshot> {
  const scope = captureAccountScope()
  const snapshot = await readSyncResource(resource, { cache: false } as object)

  if (snapshot?.userId !== owner) {
    await checkAccount(owner, scope)
    throw new CanceledError('Account changed. Refresh your session.')
  }
  if (!validSnapshot(snapshot))
    throw new Error(
      'The server returned an invalid resource snapshot. Refresh before saving.',
    )

  return snapshot
}

async function knownOutcome(
  resource: Resource,
  owner: string,
  operationId: string,
): Promise<SyncResult | null> {
  try {
    const result = await getSyncOperation(resource, operationId, {
      cache: false,
    } as object)

    return confirmResult(result, owner, operationId)
  } catch (error) {
    if (isAxiosError(error) && error.response?.status === 404) return null
    throw error
  }
}

async function checkAccount(
  owner: string,
  scope: ReturnType<typeof captureAccountScope>,
): Promise<void> {
  if (!scope.isCurrent()) throw new CanceledError()
  const user = (await getUserProfile({ cache: false } as object)) as UserData

  if (scope.isCurrent() && user.id !== owner) {
    useAuthStore.getState().setAuthenticated(user)
    throw new CanceledError(
      'Account changed. The previous account’s pending save is retained.',
    )
  }
}

export function readConfirmed<T>(resource: Resource): Promise<T> {
  const owner = actorId()
  const scope = captureAccountScope()

  return enqueue(resource, owner, async () => {
    if (!scope.isCurrent()) throw new CanceledError()
    let rejected: SyncResult | undefined

    for (const command of readJournal(resource, owner)) {
      const result = await send(resource, command)

      if (!scope.isCurrent()) throw new CanceledError()
      acceptSnapshot(resource, result.snapshot)
      if (result.outcome === 'REJECTED') rejected = result
    }
    const snapshot = await latest(resource, owner)

    if (!scope.isCurrent()) throw new CanceledError()

    const accepted = acceptSnapshot(resource, snapshot)

    if (rejected)
      throw new SyncRejectedError({ ...rejected, snapshot: accepted })

    return accepted.data as T
  })
}

export function executeCommand<T>(
  resource: Resource,
  type: string,
  payload: Payload,
  options: { operationId?: string; expectedRevision?: number } = {},
): Promise<T> {
  const owner = actorId()
  const scope = captureAccountScope()
  const intentId = options.operationId ?? crypto.randomUUID()
  const intent = JSON.parse(JSON.stringify(payload)) as Payload
  const { operationId, expectedRevision } = options

  return enqueue(resource, owner, async () => {
    if (!scope.isCurrent()) throw new CanceledError()
    for (const command of readJournal(resource, owner)) {
      if (
        operationId === command.operationId &&
        (command.type !== type ||
          canonical(command.payload) !== canonical(intent))
      )
        throw new Error(
          'A pending operation cannot be changed. Resolve the original save before editing its draft.',
        )
      const same = intentId === command.operationId
      const result = await send(resource, command)

      if (!scope.isCurrent()) throw new CanceledError()
      const accepted = acceptSnapshot(resource, result.snapshot)

      if (result.outcome === 'REJECTED') throw new SyncRejectedError(result)
      if (same) {
        return accepted.data as T
      }
    }
    if (operationId) {
      const previous = await knownOutcome(resource, owner, operationId)

      if (!scope.isCurrent()) throw new CanceledError()
      if (previous) {
        const accepted = acceptSnapshot(resource, previous.snapshot)

        if (previous.outcome === 'REJECTED')
          throw new SyncRejectedError(previous)

        return accepted.data as T
      }
    }
    // A resource read supplies the base revision; it is not used as proof that an
    // earlier uncertain write failed. Those writes are resolved above by ID.
    const current = confirmedSnapshot(resource, owner)
    const incoming = current ?? (await latest(resource, owner))

    if (!scope.isCurrent()) throw new CanceledError()
    const snapshot = current ?? acceptSnapshot(resource, incoming)
    const command: SyncCommand = {
      operationId: intentId,
      expectedUserId: owner,
      expectedRevision: expectedRevision ?? snapshot.revision,
      type,
      payload: intent,
    }

    saveCommand(resource, command)
    const result = await send(resource, command)

    if (!scope.isCurrent()) throw new CanceledError()
    const accepted = acceptSnapshot(resource, result.snapshot)

    if (result.outcome === 'REJECTED') throw new SyncRejectedError(result)

    return accepted.data as T
  })
}

export function retryCommand<T>(
  resource: Resource,
  operationId: string,
): Promise<T> {
  const owner = actorId()
  const command = readJournal(resource, owner).find(
    (item) => item.operationId === operationId,
  )

  if (!command) {
    const scope = captureAccountScope()

    return enqueue(resource, owner, async () => {
      if (!scope.isCurrent()) throw new CanceledError()
      const result = await knownOutcome(resource, owner, operationId)

      if (!scope.isCurrent()) throw new CanceledError()
      if (!result)
        throw new Error(
          'This operation has no saved command or confirmed outcome. Refresh the list before making a new change.',
        )
      const accepted = acceptSnapshot(resource, result.snapshot)

      if (result.outcome === 'REJECTED') throw new SyncRejectedError(result)

      return accepted.data as T
    })
  }

  return executeCommand<T>(resource, command.type, command.payload, {
    operationId,
  })
}
