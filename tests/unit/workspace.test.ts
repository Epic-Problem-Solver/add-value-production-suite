import { describe, expect, it } from 'vitest'
import {
  FILM_MODULE_KEYS,
  PROJECT_PRESETS,
  apply,
  buildWorkspaceForPreset,
  createProject,
  getProjectFormat,
  getProjectPreset,
  isModuleVisible,
  isWorkspaceCustomized,
  moduleKeys,
  resolveHiddenModules,
  resolveVisibleModuleSet,
  toggleWorkspaceModule,
} from '../../src/model'
import { searchProject } from '../../src/search/project-search'

describe('project workspace presets', () => {
  it('defaults legacy projects without workspace to full feature film suite', () => {
    const legacy = createProject({ title: 'Legacy Film', id: 'p-legacy', scheduleId: 's1' })
    expect(legacy.workspace).toBeUndefined()
    expect(getProjectPreset(legacy).id).toBe('studio-feature')
    expect(getProjectFormat(legacy)).toBe('film')
    expect(resolveVisibleModuleSet(legacy).size).toBe(FILM_MODULE_KEYS.length)
    expect(resolveHiddenModules(legacy)).toEqual(['episodes', 'pipeline'])
    expect(isWorkspaceCustomized(legacy)).toBe(false)
  })

  it('includes the ideas module in every project preset', () => {
    for (const preset of PROJECT_PRESETS) {
      expect(preset.modules).toContain('ideas')
    }
  })

  it('creates a Short Film Starter project with Ideas, Script, Pre-vis, Calendar, and Contacts', () => {
    const project = createProject({
      title: 'Weekend Short',
      id: 'p-short',
      scheduleId: 's1',
      preset: 'short-starter',
    })
    expect(project.workspace).toEqual({ preset: 'short-starter', format: 'film' })
    expect([...resolveVisibleModuleSet(project)]).toEqual(['ideas', 'script', 'previs', 'calendar', 'contacts'])
    expect(isModuleVisible(project, 'ideas')).toBe(true)
    expect(isModuleVisible(project, 'script')).toBe(true)
    expect(isModuleVisible(project, 'previs')).toBe(true)
    expect(isModuleVisible(project, 'calendar')).toBe(true)
    expect(isModuleVisible(project, 'contacts')).toBe(true)
    expect(isModuleVisible(project, 'stripboard')).toBe(false)
    expect(isModuleVisible(project, 'budget')).toBe(false)
    // hiddenModules stays synced for backwards compatibility
    expect(project.hiddenModules).toContain('stripboard')
    expect(project.hiddenModules).not.toContain('script')
  })

  it('creates a TV / Episodic Series project in episodic format', () => {
    const project = createProject({
      title: 'Night Shift S1',
      id: 'p-tv',
      scheduleId: 's1',
      preset: 'tv-series',
    })
    expect(getProjectPreset(project).id).toBe('tv-series')
    expect(getProjectFormat(project)).toBe('episodic')
    expect(resolveVisibleModuleSet(project).size).toBe(moduleKeys.length - 1)
  })

  it('toggles individual tools via show/hide overrides and keeps hiddenModules synced', () => {
    let project = createProject({
      title: 'Short With Budget',
      id: 'p-toggle',
      scheduleId: 's1',
      preset: 'short-starter',
    })

    // Enable a tool outside the preset
    project = apply(project, {
      type: 'set-workspace',
      workspace: toggleWorkspaceModule(project, 'budget', true),
    })
    expect(project.workspace).toEqual({
      preset: 'short-starter',
      format: 'film',
      show: ['budget'],
    })
    expect(isModuleVisible(project, 'budget')).toBe(true)
    expect(project.hiddenModules).not.toContain('budget')
    expect(isWorkspaceCustomized(project)).toBe(true)

    // Hide a tool from the preset
    project = apply(project, {
      type: 'set-workspace',
      workspace: toggleWorkspaceModule(project, 'previs', false),
    })
    expect(project.workspace).toEqual({
      preset: 'short-starter',
      format: 'film',
      show: ['budget'],
      hide: ['previs'],
    })
    expect(isModuleVisible(project, 'previs')).toBe(false)
    expect(project.hiddenModules).toContain('previs')

    // Legacy set-hidden-modules keeps workspace synced too
    project = apply(project, {
      type: 'set-hidden-modules',
      hiddenModules: moduleKeys.filter((key) => !['ideas', 'script', 'previs', 'calendar', 'contacts'].includes(key)),
    })
    expect(project.workspace).toEqual({ preset: 'short-starter', format: 'film' })
    expect(isWorkspaceCustomized(project)).toBe(false)
  })

  it('supports switching presets without losing existing data', () => {
    let project = createProject({
      title: 'Growing Project',
      id: 'p-grow',
      scheduleId: 's1',
      preset: 'studio-feature',
    })
    project = apply(project, {
      type: 'add-budget-line',
      line: {
        id: 'b1',
        category: 'gear',
        description: 'Camera package',
        rate: 500,
        quantity: 2,
        unit: 'day',
        notes: '',
      },
    })
    project = apply(project, {
      type: 'set-workspace',
      workspace: buildWorkspaceForPreset('short-starter'),
    })
    expect(isModuleVisible(project, 'budget')).toBe(false)
    expect(project.budget).toHaveLength(1)
  })

  it('surfaces hidden tools in search only when includeHiddenModules is enabled', () => {
    const project = createProject({
      title: 'Starter Search',
      id: 'p-search',
      scheduleId: 's1',
      preset: 'short-starter',
    })

    const defaultHits = searchProject(project, 'budget')
    expect(defaultHits.some((hit) => hit.moduleId === 'budget')).toBe(false)

    const withHiddenHits = searchProject(project, 'budget', { includeHiddenModules: true })
    const budgetHit = withHiddenHits.find((hit) => hit.moduleId === 'budget')
    expect(budgetHit).toBeDefined()
    expect(budgetHit?.hiddenTool).toBe(true)
    expect(budgetHit?.sectionLabel).toBe('Hidden · Plan')
  })
})
