const defaults = { autoInject: true, codeHealth: false, mapTopFiles: 24 }
const fields = ['autoInject', 'codeHealth', 'mapTopFiles'] as const
type Field = typeof fields[number]
type Values = Partial<typeof defaults>
export type SettingsInputs = Omit<typeof defaults, 'mapTopFiles'> & { mapTopFiles: string }
type Write = { op: 'set'; path: [Field]; value: boolean | number }

export interface SettingsSnapshot {
  status: 'loading' | 'ready' | 'unavailable'
  value: Values | undefined
  writable: boolean
  revision?: number
}

export interface SettingsScope {
  getSnapshot(): SettingsSnapshot
  subscribe(listener: () => void): () => void
  mutate?(ops: Write[], expectedRevision?: number): Promise<boolean>
  set(field: string, value: unknown): Promise<boolean | void>
}

export interface SettingsDraft {
  values: Partial<SettingsInputs>
  revision?: number
  feedback?: 'saving' | 'saved' | 'failed' | 'matched'
}

export function settingsView(snapshot: SettingsSnapshot | undefined, draft: SettingsDraft) {
  const current = { ...defaults, ...snapshot?.value }
  const mapFilesText = draft.values.mapTopFiles ?? String(current.mapTopFiles)
  const mapTopFiles = Number(mapFilesText)
  const invalidMapFiles = !/^\d+$/.test(mapFilesText) || !Number.isSafeInteger(mapTopFiles) || mapTopFiles < 1
  const form = { ...current, ...draft.values, mapTopFiles }
  const changes = fields.filter(key => form[key] !== current[key])
  const ready = snapshot?.status === 'ready' && snapshot.writable
  const writable = ready && draft.feedback !== 'saving'
  const dirty = changes.length > 0 || invalidMapFiles
  const canSave = writable && dirty && !invalidMapFiles
  return { form, changes, dirty, writable, mapFilesText, invalidMapFiles, canSave }
}

export function editSetting<K extends Field>(
  snapshot: SettingsSnapshot | undefined, draft: SettingsDraft, key: K, value: SettingsInputs[K],
): SettingsDraft {
  if (!settingsView(snapshot, draft).writable) return draft
  const values = { ...draft.values, [key]: value }
  const current = snapshot?.value?.[key] ?? defaults[key]
  if (value === (key === 'mapTopFiles' ? String(current) : current)) delete values[key]
  return { values, revision: Object.keys(values).length ? draft.revision ?? snapshot?.revision : undefined }
}

export async function saveSettings(
  scope: SettingsScope | undefined, draft: SettingsDraft, update: (next: SettingsDraft) => void,
): Promise<void> {
  const { canSave, changes, form } = settingsView(scope?.getSnapshot(), draft)
  if (!scope || !canSave) return
  update({ ...draft, feedback: 'saving' })
  let accepted = false
  try {
    if (scope.mutate) {
      const ops = changes.map((key): Write => ({ op: 'set', path: [key], value: form[key] }))
      accepted = await scope.mutate(ops, draft.revision)
    } else {
      // Older settingsScope providers only have set() and may resolve void.
      accepted = true
      for (const key of changes) {
        if (await scope.set(key, form[key]) === false) { accepted = false; break }
      }
    }
  } catch {
    accepted = false
  }
  if (accepted) {
    update({ values: {}, feedback: 'saved' })
    return
  }

  // The host reloads its snapshot before reporting a conflict. A concurrent
  // writer may already have applied some of these edits. Keep only the rest.
  const latest = scope.getSnapshot()
  const values = { ...draft.values }
  if (latest.status === 'ready') {
    const remaining = settingsView(latest, draft).changes
    for (const key of fields) if (!remaining.includes(key)) delete values[key]
  }
  update(Object.keys(values).length
    ? { values, revision: latest.revision, feedback: 'failed' }
    : { values, feedback: 'matched' })
}
