import { expect, it, vi } from 'vitest'
import { editSetting, saveSettings, settingsView, type SettingsDraft, type SettingsSnapshot } from '../src/client/settings-editor.js'

function form() {
  let snapshot: SettingsSnapshot = {
    status: 'ready', writable: true, revision: 4,
    value: { autoInject: true, codeHealth: false, mapTopFiles: 24 },
  }
  let draft: SettingsDraft = { values: {} }
  const scope = {
    getSnapshot: () => snapshot, subscribe: () => () => {},
    set: vi.fn(async () => true), mutate: vi.fn(async () => true),
  }
  return {
    scope,
    change: (patch: Partial<SettingsSnapshot>) => { snapshot = { ...snapshot, ...patch } },
    edit() { draft = editSetting(snapshot, draft, 'autoInject', false) },
    editFiles(text: string) { draft = editSetting(snapshot, draft, 'mapTopFiles', text) },
    draft: () => draft,
    view: () => settingsView(snapshot, draft),
    save: () => saveSettings(scope, draft, next => { draft = next }),
  }
}

it.each([
  { status: 'loading' as const, writable: true },
  { status: 'unavailable' as const, writable: true },
  { status: 'ready' as const, writable: false },
])('prevents editing and stale writes when the form becomes $status, writable $writable', async patch => {
  const page = form()
  page.edit()
  page.change(patch)
  expect(page.view().writable).toBe(false)
  await page.save()
  expect(page.scope.mutate).not.toHaveBeenCalled()
  expect(page.scope.set).not.toHaveBeenCalled()
  page.change({ status: 'ready', writable: true })
  expect(page.view().form.autoInject).toBe(false)
  expect(page.view().dirty).toBe(true)
})

it('saves one revision-guarded mutation, keeps rejected edits, and refreshes from the accepted snapshot', async () => {
  const page = form()
  page.edit()
  page.editFiles('32')
  page.change({ revision: 5, value: { codeHealth: true } })
  let respond!: (accepted: boolean) => void
  page.scope.mutate.mockReturnValueOnce(new Promise<boolean>(resolve => { respond = resolve }))
  const saving = page.save()
  expect(page.scope.mutate).toHaveBeenCalledWith([
    { op: 'set', path: ['autoInject'], value: false },
    { op: 'set', path: ['mapTopFiles'], value: 32 },
  ], 4)
  expect(page.scope.set).not.toHaveBeenCalled()
  expect(page.view().writable).toBe(false)
  expect(page.draft().feedback).toBe('saving')
  expect(page.draft().values.mapTopFiles).toBe('32')
  await page.save()
  expect(page.scope.mutate).toHaveBeenCalledTimes(1)
  respond(false)
  await saving
  expect(page.draft().feedback).toBe('failed')
  expect(page.view().form).toEqual({ autoInject: false, codeHealth: true, mapTopFiles: 32 })
  expect(page.view().dirty).toBe(true)
  page.scope.mutate.mockImplementationOnce(async () => {
    page.change({ revision: 6, value: { autoInject: false, codeHealth: true, mapTopFiles: 32 } })
    return true
  })
  await page.save()
  expect(page.scope.mutate).toHaveBeenLastCalledWith(expect.any(Array), 5)
  expect(page.draft().feedback).toBe('saved')
  expect(page.draft().values).toEqual({})
  expect(page.view().dirty).toBe(false)
  expect(page.view().form.mapTopFiles).toBe(32)
  page.change({ revision: 7, value: { mapTopFiles: 19 } })
  expect(page.view().form.mapTopFiles).toBe(19)
})

it('keeps edits on a failed connection without falling back to separate field writes', async () => {
  const page = form()
  page.editFiles('32')
  page.scope.mutate.mockRejectedValueOnce(new Error('offline'))
  await page.save()
  expect(page.draft().feedback).toBe('failed')
  expect(page.view().form.mapTopFiles).toBe(32)
  expect(page.view().writable).toBe(true)
  expect(page.scope.set).not.toHaveBeenCalled()
})

it('does not resend a reverted field or overwrite a new external value for it', async () => {
  const page = form()
  page.editFiles('32')
  page.editFiles('24')
  await page.save()
  expect(page.scope.mutate).not.toHaveBeenCalled()
  page.change({ revision: 8, value: { mapTopFiles: 12 } })
  page.edit()
  expect(page.view().form.mapTopFiles).toBe(12)
  await page.save()
  expect(page.scope.mutate).toHaveBeenCalledWith([{ op: 'set', path: ['autoInject'], value: false }], 8)
})

it('honors explicit rejection from a legacy writer and allows its void success result', async () => {
  const page = form()
  page.edit()
  const set = vi.fn<() => Promise<boolean | void>>().mockResolvedValueOnce(false).mockResolvedValueOnce(undefined)
  const legacy = { ...page.scope, mutate: undefined, set }
  let draft = page.draft()
  const update = (next: SettingsDraft) => { draft = next }
  await saveSettings(legacy, draft, update)
  expect(draft.feedback).toBe('failed')
  expect(draft.values.autoInject).toBe(false)
  await saveSettings(legacy, draft, update)
  expect(set).toHaveBeenCalledTimes(2)
  expect(draft.feedback).toBe('saved')
  expect(draft.values).toEqual({})
})

it.each(['', ' ', 'ten', '2x', '0', '-1', '3.5', '1e2', '9007199254740993'])(
  'keeps invalid map size %j and all other edits without writing, then saves the correction as a number', async text => {
    const page = form()
    page.edit()
    page.editFiles(text)
    expect(page.view().invalidMapFiles).toBe(true)
    expect(page.view().canSave).toBe(false)
    await page.save()
    expect(page.scope.set).not.toHaveBeenCalled()
    expect(page.scope.mutate).not.toHaveBeenCalled()
    expect(page.view().mapFilesText).toBe(text)
    expect(page.view().form.autoInject).toBe(false)
    page.editFiles('32')
    expect(page.view().invalidMapFiles).toBe(false)
    expect(page.view().canSave).toBe(true)
    await page.save()
    expect(page.scope.mutate).toHaveBeenCalledWith([
      { op: 'set', path: ['autoInject'], value: false },
      { op: 'set', path: ['mapTopFiles'], value: 32 },
    ], 4)
  },
)

it('drops a rejected draft already matched by a concurrent update without claiming success', async () => {
  const page = form()
  page.editFiles('32')
  page.scope.mutate.mockImplementationOnce(async () => {
    page.change({ revision: 5, value: { mapTopFiles: 32 } })
    return false
  })
  await page.save()
  expect(page.draft().feedback).toBe('matched')
  expect(page.draft().values).toEqual({})
  expect(page.view().dirty).toBe(false)
  page.change({ revision: 6, value: { mapTopFiles: 28 } })
  expect(page.view().mapFilesText).toBe('28')
})

it('retains only differing fields after a conflict, including the original input text', async () => {
  const page = form()
  page.edit()
  page.editFiles('032')
  page.scope.mutate.mockImplementationOnce(async () => {
    page.change({ revision: 5, value: { autoInject: false, mapTopFiles: 20 } })
    return false
  })
  await page.save()
  expect(page.draft().feedback).toBe('failed')
  expect(page.draft().values).toEqual({ mapTopFiles: '032' })
  page.change({ revision: 6, value: { autoInject: true, mapTopFiles: 20 } })
  expect(page.view().form.autoInject).toBe(true)
  expect(page.view().mapFilesText).toBe('032')
  await page.save()
  expect(page.scope.mutate).toHaveBeenLastCalledWith([{ op: 'set', path: ['mapTopFiles'], value: 32 }], 5)
})
