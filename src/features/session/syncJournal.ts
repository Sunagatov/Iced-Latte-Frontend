import type { SyncCommand } from '@/shared/api/generated/sync'
import type { Resource } from './resourceState'

type Pending = {
  command: SyncCommand
  createdAt: number
  source: string
  status: 'sending' | 'unknown'
}
const prefix = 'iced-sync-operation:'

function key(resource: Resource, owner: string, id: string) {
  return `${prefix}${owner}:${resource}:${id}`
}

export function readJournal(resource: Resource, owner: string): SyncCommand[] {
  const start = `${prefix}${owner}:${resource}:`
  const records: Pending[] = []

  // Deleting a key in another tab can shift subsequent storage indexes.
  for (const name of Object.keys(localStorage)) {
    if (!name.startsWith(start)) continue
    try {
      const saved = localStorage.getItem(name)

      if (saved === null) continue // Another tab resolved it during enumeration.
      const record = JSON.parse(saved) as Pending
      const { command } = record

      if (
        command.expectedUserId !== owner ||
        typeof command.operationId !== 'string' ||
        !command.operationId ||
        name !== key(resource, owner, command.operationId) ||
        typeof command.type !== 'string' ||
        !command.type.trim() ||
        !command.payload ||
        typeof command.payload !== 'object' ||
        Array.isArray(command.payload) ||
        !Number.isSafeInteger(command.expectedRevision) ||
        command.expectedRevision < 0 ||
        !Number.isFinite(record.createdAt) ||
        typeof record.source !== 'string'
      )
        throw new Error('Invalid pending save')
      records.push(record)
    } catch {
      throw new Error(
        'A pending save could not be read. Keep this browser data and retry after reloading.',
      )
    }
  }

  return records
    .sort((a, b) => a.createdAt - b.createdAt)
    .map((record) => record.command)
}

export function saveCommand(resource: Resource, command: SyncCommand) {
  const record: Pending = {
    command,
    source: 'explicit-operation-v2',
    createdAt: Date.now(),
    status: 'unknown',
  }

  // Refuse to dispatch if durability cannot be established.
  localStorage.setItem(
    key(resource, command.expectedUserId, command.operationId),
    JSON.stringify(record),
  )
}

export function forgetCommand(resource: Resource, command: SyncCommand) {
  try {
    localStorage.removeItem(
      key(resource, command.expectedUserId, command.operationId),
    )
  } catch (error) {
    // Storage access can be revoked after dispatch. The confirmed receipt
    // still stands and replaying that same ID is safe when access returns.
    if (!(error instanceof DOMException)) throw error
  }
}
