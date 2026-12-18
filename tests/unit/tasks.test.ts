import { describe, expect, it } from 'vitest'
import { apply, createProject, type PrepTask } from '../../src/model'
import {
  buildAssigneeLanes,
  computeBoardSummary,
  effectiveTaskStatus,
  isTaskOverdue,
  parseQuickTask,
  resolveTaskAssignee,
  taskProgress,
  type CrewMember,
} from '../../src/tasks/helpers'

const contacts: CrewMember[] = [
  {
    id: 'c-maya',
    name: 'Maya Lin',
    role: '1st AD',
    department: 'Production',
  },
  {
    id: 'c-devon',
    name: 'Devon Brooks',
    role: 'Art Director',
    department: 'Art',
  },
]

describe('task board helpers', () => {
  it('derives effectiveTaskStatus from explicit status or legacy done flag', () => {
    expect(effectiveTaskStatus({ done: false })).toBe('todo')
    expect(effectiveTaskStatus({ done: true })).toBe('done')
    expect(effectiveTaskStatus({ done: false, status: 'in-progress' })).toBe('in-progress')
    expect(effectiveTaskStatus({ done: false, status: 'blocked' })).toBe('blocked')
    expect(effectiveTaskStatus({ done: true, status: 'done' })).toBe('done')
  })

  it('parses @assignee, #department, and due:date tokens from quick capture text', () => {
    const ref = new Date(2026, 11, 18) // 2026-12-18
    const parsed = parseQuickTask('Lock diner permit @Maya #Locations due:Dec 22', contacts, ref)
    expect(parsed).toEqual({
      title: 'Lock diner permit',
      department: 'Locations',
      assigneeContactId: 'c-maya',
      assigneeName: undefined,
      dueDate: '2026-12-22',
    })
  })

  it('supports unknown @name fallback and relative due:tomorrow', () => {
    const ref = new Date(2026, 11, 18)
    const parsed = parseQuickTask('Book grip truck @Alex #Grip-Electric due:tomorrow', contacts, ref)
    expect(parsed).toEqual({
      title: 'Book grip truck',
      department: 'Grip Electric',
      assigneeContactId: undefined,
      assigneeName: 'Alex',
      dueDate: '2026-12-19',
    })
  })

  it('resolves assignees from contacts, fallback names, and unassigned', () => {
    expect(resolveTaskAssignee({ assigneeContactId: 'c-maya' }, contacts)).toMatchObject({
      name: 'Maya Lin',
      initials: 'ML',
      assigned: true,
    })
    expect(resolveTaskAssignee({ assigneeName: 'Samira Patel' }, contacts)).toMatchObject({
      name: 'Samira Patel',
      initials: 'SP',
      assigned: true,
    })
    expect(resolveTaskAssignee({}, contacts)).toMatchObject({
      name: 'Unassigned',
      initials: '?',
      assigned: false,
    })
  })

  it('computes subtask progress, overdue state, summary rollups, and assignee swimlanes', () => {
    const tasks: PrepTask[] = [
      {
        id: 't1',
        title: 'Book generator',
        department: 'Grip',
        done: false,
        status: 'todo',
        notes: '',
      },
      {
        id: 't2',
        title: 'Confirm diner',
        department: 'Locations',
        dueDate: '2026-12-20',
        done: false,
        status: 'in-progress',
        assigneeContactId: 'c-maya',
        subtasks: [
          { id: 's1', title: 'Signed agreement', done: true },
          { id: 's2', title: 'Send COI', done: false },
        ],
        notes: '',
      },
      {
        id: 't3',
        title: 'Street permit COI',
        department: 'Production',
        dueDate: '2026-12-16',
        done: false,
        status: 'blocked',
        assigneeContactId: 'c-maya',
        notes: '',
      },
      {
        id: 't4',
        title: 'Lock lenses',
        department: 'Camera',
        dueDate: '2026-12-15',
        done: true,
        status: 'done',
        assigneeContactId: 'c-devon',
        notes: '',
      },
    ]

    expect(taskProgress(tasks[1]!)).toEqual({ completed: 1, total: 2, percent: 50 })
    expect(taskProgress(tasks[3]!)).toEqual({ completed: 1, total: 0, percent: 100 })
    expect(isTaskOverdue(tasks[2]!, '2026-12-18')).toBe(true)
    expect(isTaskOverdue(tasks[3]!, '2026-12-18')).toBe(false)

    const summary = computeBoardSummary(tasks, '2026-12-18')
    expect(summary).toEqual({
      total: 4,
      todo: 1,
      inProgress: 1,
      blocked: 1,
      done: 1,
      unassigned: 1,
      overdue: 1,
      donePercent: 25,
      inProgressPercent: 25,
      blockedPercent: 25,
    })

    const lanes = buildAssigneeLanes(tasks, contacts)
    expect(lanes.map((lane) => lane.label)).toEqual(['Unassigned', 'Maya Lin', 'Devon Brooks'])
    expect(lanes[1]?.blockedCount).toBe(1)
    expect(lanes[1]?.activeCount).toBe(2)
  })
})

describe('prep task model commands for task board', () => {
  it('syncs status and done flag and stores subtasks and assigneeName cleanly', () => {
    const base = createProject({ title: 'Indie Feature', id: 'p1', scheduleId: 's1' })
    const added = apply(base, {
      type: 'add-prep-task',
      task: {
        id: 't1',
        title: 'Lock diner location',
        department: 'Locations',
        done: false,
        status: 'in-progress',
        assigneeName: 'Alex',
        subtasks: [{ id: 'sub1', title: 'Walkthrough', done: false }],
        notes: '',
      },
    })
    expect(added.prepTasks?.[0]?.status).toBe('in-progress')
    expect(added.prepTasks?.[0]?.done).toBe(false)

    const completed = apply(added, {
      type: 'update-prep-task',
      taskId: 't1',
      patch: {
        status: 'done',
        subtasks: [{ id: 'sub1', title: 'Walkthrough', done: true }],
      },
    })
    expect(completed.prepTasks?.[0]?.status).toBe('done')
    expect(completed.prepTasks?.[0]?.done).toBe(true)
    expect(completed.prepTasks?.[0]?.subtasks?.[0]?.done).toBe(true)

    const reopened = apply(completed, {
      type: 'update-prep-task',
      taskId: 't1',
      patch: { done: false },
    })
    expect(reopened.prepTasks?.[0]?.status).toBe('todo')
    expect(reopened.prepTasks?.[0]?.done).toBe(false)
  })
})
