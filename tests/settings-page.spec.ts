import { expect, it, vi } from 'vitest'
import { apply as applyClient } from '../src/client/index.js'
import { apply as applyHost } from '../src/index.js'

it('offers a page for the Code Index bundle row and binds its row id even when unknown ids return a form', () => {
  const entries: Record<string, unknown>[] = []
  const get = vi.fn(() => ({
    getSnapshot: () => ({ status: 'unavailable' as const, writable: true, value: undefined }),
    subscribe: () => () => {}, set: async () => {}, unset: async () => {},
  }))
  const client: Parameters<typeof applyClient>[0] = {
    effect: run => { run() },
    slots: {
      inject(name, run) { if (name === 'plugins.row.config') Array.from(run()) },
      register(entry) { entries.push(entry); return () => {} },
    },
    inject(deps, run) {
      if (deps.includes('configForms')) run({ ...client, configForms: { get } })
    },
  }
  applyClient(client)
  expect.soft(get.mock.calls).toEqual([['code-index']])
  expect(entries).toContainEqual(expect.objectContaining({
    name: 'plugins.row.config', key: 'dsh-code-index#code-index', locale: 'settings.codeIndex',
  }))
})

it('disables the generated form for the plugin owner and reacts to live changes', () => {
  const owner = { uid: 1 }
  const clearPolicy = vi.fn()
  const configure = vi.fn(() => clearPolicy)
  let stopProvider: () => void = () => {}
  const tools = new Set<string>()
  const sections = new Set<string>()
  let dispose!: () => void
  let refresh!: () => void
  const ctx: Parameters<typeof applyHost>[0] = {
    fiber: owner,
    effect(run) { dispose = run() ?? (() => {}) },
    tools: { register(tool) {
      const { name } = tool as { name: string }
      tools.add(name)
      return () => tools.delete(name)
    } },
    systemPrompt: { section({ name }) { sections.add(name); return () => sections.delete(name) } },
    inject(deps, run) {
      if (deps.includes('settings')) run({
        ...ctx, fiber: { uid: 2 }, get: () => ({ configure }),
        effect(setup) { stopProvider = setup() ?? (() => {}) },
      })
    },
    on(event, handler) {
      if (event === 'loader/volatile-update') refresh = handler
      return () => {}
    },
  }
  let enabled = false
  applyHost(ctx, {
    codeHealth: { get: () => enabled }, autoInject: { get: () => !enabled }, externalWatch: false,
  } as unknown as Parameters<typeof applyHost>[1])
  try {
    expect.soft(configure).toHaveBeenCalledWith({ auto: false }, owner)
    expect(tools.has('code_health')).toBe(false)
    expect(sections.has('code-index:repo-map')).toBe(true)
    enabled = true
    refresh()
    expect(tools.has('code_health')).toBe(true)
    expect(sections.has('code-index:repo-map')).toBe(false)
    stopProvider()
    expect(clearPolicy).toHaveBeenCalledOnce()
  } finally {
    dispose()
  }
  expect(clearPolicy).toHaveBeenCalledOnce()
})
