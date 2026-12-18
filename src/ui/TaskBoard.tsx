import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import {
  newId,
  taskStatuses,
  type Command,
  type Contact,
  type PrepTask,
  type PrepTaskPatch,
  type PrepTaskSubtask,
  type Project,
  type TaskStatus,
} from '../model'
import { listContacts } from '../store/db'
import {
  buildAssigneeLanes,
  computeBoardSummary,
  effectiveTaskStatus,
  formatShortDueDate,
  isTaskOverdue,
  parseQuickTask,
  resolveTaskAssignee,
  taskProgress,
  todayIsoDate,
  type AssigneeSwimlane,
  type CrewMember,
} from '../tasks/helpers'
import { InlineInput, InlineTextarea, SegmentedControl } from './controls'

type BoardViewMode = 'kanban' | 'swimlanes' | 'list'
type QuickFilter = 'all' | 'unassigned' | 'blocked' | 'overdue'

const STATUS_META: Record<TaskStatus, { label: string; dotClass: string; pillClass: string }> = {
  todo: { label: 'To Do', dotClass: 'tb-dot-todo', pillClass: 'tb-pill-todo' },
  'in-progress': { label: 'In Progress', dotClass: 'tb-dot-prog', pillClass: 'tb-pill-prog' },
  blocked: { label: 'Blocked', dotClass: 'tb-dot-block', pillClass: 'tb-pill-block' },
  done: { label: 'Done', dotClass: 'tb-dot-done', pillClass: 'tb-pill-done' },
}

const DEFAULT_DEPARTMENTS = [
  'Production',
  'Locations',
  'Camera',
  'Grip & Electric',
  'Art / Props',
  'Wardrobe',
  'Sound',
  'Casting',
]

function nextTaskStatus(current: TaskStatus): TaskStatus {
  const idx = taskStatuses.indexOf(current)
  return taskStatuses[(idx + 1) % taskStatuses.length] ?? 'todo'
}

interface DraggableTaskCardProps {
  task: PrepTask
  contacts: readonly CrewMember[]
  todayIso: string
  compact?: boolean
  onOpen: (taskId: string) => void
}

function TaskCardBody({
  task,
  contacts,
  todayIso,
  compact,
}: {
  task: PrepTask
  contacts: readonly CrewMember[]
  todayIso: string
  compact?: boolean
}) {
  const status = effectiveTaskStatus(task)
  const assignee = resolveTaskAssignee(task, contacts)
  const progress = taskProgress(task)
  const overdue = isTaskOverdue(task, todayIso)
  const showBar = !compact && (progress.total > 0 || status === 'done')

  return (
    <>
      <div className="tb-card-title">{task.title}</div>
      {showBar ? (
        <div
          className="tb-mini-bar"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress.percent}
          aria-label={progress.total > 0 ? `${progress.completed} of ${progress.total} subtasks done` : 'Complete'}
        >
          <div
            className={`tb-mini-fill${status === 'done' ? ' is-done' : ''}`}
            style={{ width: `${progress.percent}%` }}
          />
        </div>
      ) : null}
      {!compact ? (
        <div className="tb-card-meta">
          <span className="tb-assignee-chip">
            <span className={`tb-avatar${assignee.assigned ? '' : ' is-unassigned'}`} aria-hidden="true">
              {assignee.initials}
            </span>
            <span className="tb-assignee-name">{assignee.name}</span>
          </span>
          {overdue ? (
            <span className="tb-due-overdue">Overdue</span>
          ) : status === 'done' ? (
            <span className="tb-due-done">Done</span>
          ) : task.dueDate ? (
            <span className="tb-due-date">{formatShortDueDate(task.dueDate)}</span>
          ) : task.department ? (
            <span className="tb-dept-muted">{task.department}</span>
          ) : null}
        </div>
      ) : null}
    </>
  )
}

function DraggableTaskCard({ task, contacts, todayIso, compact, onOpen }: DraggableTaskCardProps) {
  const status = effectiveTaskStatus(task)
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `task:${task.id}`,
    data: { taskId: task.id },
  })

  return (
    <button
      ref={setNodeRef}
      type="button"
      className={`tb-card${status === 'blocked' ? ' is-blocked' : ''}${isDragging ? ' is-dragging' : ''}`}
      data-testid={`task-card-${task.id}`}
      onClick={() => onOpen(task.id)}
      {...listeners}
      {...attributes}
    >
      <TaskCardBody task={task} contacts={contacts} todayIso={todayIso} compact={compact} />
    </button>
  )
}

function KanbanColumnDrop({
  status,
  count,
  children,
}: {
  status: TaskStatus
  count: number
  children: React.ReactNode
}) {
  const { isOver, setNodeRef } = useDroppable({
    id: `col:${status}`,
    data: { kind: 'column', status },
  })
  const meta = STATUS_META[status]

  return (
    <div
      ref={setNodeRef}
      className={`tb-col${isOver ? ' is-drop-over' : ''}`}
      data-testid={`task-col-${status}`}
    >
      <div className="tb-col-head">
        <span className="tb-col-title">
          <span className={`tb-dot ${meta.dotClass}`} aria-hidden="true" />
          {meta.label}
        </span>
        <span className="tb-count">{count}</span>
      </div>
      {children}
    </div>
  )
}

function SwimlaneCellDrop({
  lane,
  status,
  headerAction,
  children,
}: {
  lane: AssigneeSwimlane
  status: TaskStatus
  headerAction?: React.ReactNode
  children: React.ReactNode
}) {
  const { isOver, setNodeRef } = useDroppable({
    id: `lane:${lane.key}:${status}`,
    data: {
      kind: 'swimcell',
      status,
      contactId: lane.contactId ?? null,
      assigneeName: lane.assigneeName ?? null,
    },
  })
  const meta = STATUS_META[status]

  return (
    <div
      ref={setNodeRef}
      className={`tb-swim-cell${isOver ? ' is-drop-over' : ''}`}
      data-testid={`swim-cell-${lane.key}-${status}`}
    >
      <div className="tb-swim-cell-head">
        <span className="tb-swim-cell-lbl">{meta.label}</span>
        {headerAction}
      </div>
      {children}
    </div>
  )
}

function InlineDraftCard({
  placeholder,
  onAdd,
  onCancel,
}: {
  placeholder: string
  onAdd: (raw: string) => void
  onCancel: () => void
}) {
  const [text, setText] = useState('')
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  const tipId = useId()

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  function submit() {
    const trimmed = text.trim()
    if (!trimmed) return
    onAdd(trimmed)
    setText('')
    inputRef.current?.focus()
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      onCancel()
    } else if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      submit()
    }
  }

  return (
    <form
      className="tb-draft-card"
      onSubmit={(event: FormEvent) => {
        event.preventDefault()
        submit()
      }}
    >
      <textarea
        ref={inputRef}
        className="tb-draft-textarea"
        rows={2}
        value={text}
        placeholder={placeholder}
        aria-label="New task title"
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
      />
      <div className="tb-draft-actions">
        <span className="tb-tip-wrap">
          <button type="button" className="tb-tip-trigger" aria-describedby={tipId}>
            @ to tag
          </button>
          <span id={tipId} className="tb-tip-bubble" role="tooltip">
            Type <strong>@Name</strong> to assign a team member, <strong>#Dept</strong> for a department, or{' '}
            <strong>due:Dec 22</strong> to set a due date. Press <strong>Enter</strong> to add.
          </span>
        </span>
        <div className="tb-draft-btns">
          <button type="button" className="tb-btn-ghost-xs" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="tb-btn-xs" disabled={!text.trim()}>
            Add
          </button>
        </div>
      </div>
    </form>
  )
}

interface TaskDetailModalProps {
  task: PrepTask
  contacts: readonly CrewMember[]
  departments: readonly string[]
  onPatch: (taskId: string, patch: PrepTaskPatch) => void
  onDelete: (taskId: string) => void
  onClose: () => void
}

function TaskDetailModal({
  task,
  contacts,
  departments,
  onPatch,
  onDelete,
  onClose,
}: TaskDetailModalProps) {
  const [pickingAssignee, setPickingAssignee] = useState(false)
  const [customAssignee, setCustomAssignee] = useState('')
  const [newSubtaskTitle, setNewSubtaskTitle] = useState('')
  const [savedPulse, setSavedPulse] = useState(false)
  const deptListId = useId()
  const titleId = useId()
  const status = effectiveTaskStatus(task)
  const assignee = resolveTaskAssignee(task, contacts)
  const subtasks = task.subtasks ?? []

  useEffect(() => {
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  function applyPatch(patch: PrepTaskPatch) {
    onPatch(task.id, patch)
    setSavedPulse(true)
    window.setTimeout(() => setSavedPulse(false), 900)
  }

  function addSubtask() {
    const trimmed = newSubtaskTitle.trim()
    if (!trimmed) return
    const next: PrepTaskSubtask[] = [...subtasks, { id: newId(), title: trimmed, done: false }]
    applyPatch({ subtasks: next })
    setNewSubtaskTitle('')
  }

  function toggleSubtask(subId: string) {
    const next = subtasks.map((sub) => (sub.id === subId ? { ...sub, done: !sub.done } : sub))
    applyPatch({ subtasks: next })
  }

  function removeSubtask(subId: string) {
    const next = subtasks.filter((sub) => sub.id !== subId)
    applyPatch({ subtasks: next })
  }

  return (
    <div
      className="tb-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-testid="task-detail-modal"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="tb-detail-window">
        <div className="tb-dw-head">
          <div className="tb-dw-title-wrap" id={titleId}>
            <InlineInput
              value={task.title}
              ariaLabel="Task title"
              placeholder="Task title"
              className="tb-dw-title-input"
              onCommit={(next) => {
                const trimmed = next.trim()
                if (trimmed && trimmed !== task.title) applyPatch({ title: trimmed })
              }}
            />
          </div>
          <button
            type="button"
            className="tb-dw-close"
            aria-label="Close task details"
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <div className="tb-dw-body">
          <div>
            <div className="tb-dw-section-lbl">Status</div>
            <div className="tb-dw-status-row" role="group" aria-label="Task status">
              {taskStatuses.map((st) => {
                const meta = STATUS_META[st]
                const active = st === status
                return (
                  <button
                    key={st}
                    type="button"
                    className={`tb-status-opt${active ? ' is-active' : ''}`}
                    aria-pressed={active}
                    onClick={() => {
                      if (st !== status) applyPatch({ status: st })
                    }}
                  >
                    <span className={`tb-dot ${meta.dotClass}`} aria-hidden="true" />
                    {meta.label}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="tb-dw-meta-grid">
            <div className="tb-dw-cell">
              <span className="tb-dw-lbl">Assignee</span>
              <button
                type="button"
                className="tb-dw-assignee-btn"
                onClick={() => setPickingAssignee((open) => !open)}
              >
                <span className={`tb-avatar${assignee.assigned ? '' : ' is-unassigned'}`} aria-hidden="true">
                  {assignee.initials}
                </span>
                <span className="tb-dw-val">{assignee.name}</span>
              </button>
            </div>

            <div className="tb-dw-cell">
              <span className="tb-dw-lbl">Department</span>
              <InlineInput
                value={task.department}
                ariaLabel="Department"
                placeholder="Add dept…"
                list={deptListId}
                className="tb-dw-inline-field"
                onCommit={(next) => {
                  if (next.trim() !== task.department) applyPatch({ department: next.trim() })
                }}
              />
              <datalist id={deptListId}>
                {departments.map((dept) => (
                  <option key={dept} value={dept} />
                ))}
              </datalist>
            </div>

            <div className="tb-dw-cell">
              <span className="tb-dw-lbl">Due Date</span>
              <div className="tb-dw-due-row">
                <input
                  type="date"
                  className="tb-dw-date-input"
                  aria-label="Due date"
                  value={task.dueDate ?? ''}
                  onChange={(event) => {
                    const val = event.target.value
                    applyPatch({ dueDate: val ? val : null })
                  }}
                />
                {task.dueDate ? (
                  <button
                    type="button"
                    className="tb-dw-clear"
                    aria-label="Clear due date"
                    title="Clear due date"
                    onClick={() => applyPatch({ dueDate: null })}
                  >
                    ×
                  </button>
                ) : null}
              </div>
            </div>
          </div>

          {pickingAssignee ? (
            <div className="tb-assignee-drawer">
              <div className="tb-assignee-pills">
                <button
                  type="button"
                  className={`tb-pick-pill${!assignee.assigned ? ' is-selected' : ''}`}
                  onClick={() => {
                    applyPatch({ assigneeContactId: null, assigneeName: null })
                    setPickingAssignee(false)
                  }}
                >
                  Unassigned
                </button>
                {contacts.map((contact) => {
                  const selected = task.assigneeContactId === contact.id
                  return (
                    <button
                      key={contact.id}
                      type="button"
                      className={`tb-pick-pill${selected ? ' is-selected' : ''}`}
                      onClick={() => {
                        applyPatch({ assigneeContactId: contact.id, assigneeName: null })
                        setPickingAssignee(false)
                      }}
                    >
                      {contact.name}
                    </button>
                  )
                })}
              </div>
              <form
                className="tb-assignee-custom"
                onSubmit={(event) => {
                  event.preventDefault()
                  const trimmed = customAssignee.trim()
                  if (!trimmed) return
                  applyPatch({ assigneeContactId: null, assigneeName: trimmed })
                  setCustomAssignee('')
                  setPickingAssignee(false)
                }}
              >
                <input
                  type="text"
                  className="tb-dw-sub-input"
                  value={customAssignee}
                  placeholder="Or type a crew member name…"
                  aria-label="Custom assignee name"
                  onChange={(event) => setCustomAssignee(event.target.value)}
                />
                <button type="submit" className="tb-btn-xs" disabled={!customAssignee.trim()}>
                  Assign
                </button>
              </form>
            </div>
          ) : null}

          <div>
            <div className="tb-dw-section-lbl">
              Subtasks {subtasks.length > 0 ? `(${subtasks.filter((s) => s.done).length}/${subtasks.length})` : ''}
            </div>
            <div className="tb-checklist">
              {subtasks.map((sub) => (
                <div key={sub.id} className={`tb-chk-row${sub.done ? ' is-done' : ''}`}>
                  <label className="tb-chk-label">
                    <input
                      type="checkbox"
                      checked={sub.done}
                      onChange={() => toggleSubtask(sub.id)}
                    />
                    <span>{sub.title}</span>
                  </label>
                  <button
                    type="button"
                    className="tb-chk-remove"
                    aria-label={`Remove subtask ${sub.title}`}
                    onClick={() => removeSubtask(sub.id)}
                  >
                    ×
                  </button>
                </div>
              ))}
              <form
                className="tb-subtask-add"
                onSubmit={(event) => {
                  event.preventDefault()
                  addSubtask()
                }}
              >
                <input
                  type="text"
                  className="tb-dw-sub-input"
                  value={newSubtaskTitle}
                  placeholder="+ Add a subtask…"
                  aria-label="Add subtask"
                  onChange={(event) => setNewSubtaskTitle(event.target.value)}
                />
                {newSubtaskTitle.trim() ? (
                  <button type="submit" className="tb-btn-xs">
                    Add
                  </button>
                ) : null}
              </form>
            </div>
          </div>

          <div>
            <div className="tb-dw-section-lbl">Notes</div>
            <InlineTextarea
              value={task.notes}
              ariaLabel="Task notes"
              placeholder="Add production notes, vendor details, or blocker context…"
              className="tb-dw-notes"
              rows={3}
              onCommit={(next) => {
                if (next !== task.notes) applyPatch({ notes: next })
              }}
            />
          </div>
        </div>

        <div className="tb-dw-foot">
          <span className={`tb-save-indicator${savedPulse ? ' is-pulsing' : ''}`}>
            ✓ Auto-saved
          </span>
          <button
            type="button"
            className="tb-delete-btn"
            onClick={() => {
              onDelete(task.id)
              onClose()
            }}
          >
            Delete task
          </button>
        </div>
      </div>
    </div>
  )
}

export function TaskBoard({
  project,
  onCommand,
}: {
  project: Project | undefined
  onCommand: (command: Command) => void
}) {
  const [viewMode, setViewMode] = useState<BoardViewMode>('kanban')
  const [quickFilter, setQuickFilter] = useState<QuickFilter>('all')
  const [contacts, setContacts] = useState<Contact[]>([])
  const [todoDraftOpen, setTodoDraftOpen] = useState(false)
  const [listDraftOpen, setListDraftOpen] = useState(false)
  const [swimDraftLane, setSwimDraftLane] = useState<string | null>(null)
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null)
  const [draggingTaskId, setDraggingTaskId] = useState<string | null>(null)

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    }),
  )

  useEffect(() => {
    let cancelled = false
    listContacts()
      .then((rows) => {
        if (!cancelled) setContacts(rows)
      })
      .catch(() => {
        if (!cancelled) setContacts([])
      })
    return () => {
      cancelled = true
    }
  }, [])

  // Merge project-linked contact metadata so project crew appear first with their project roles & departments.
  const enrichedContacts = useMemo<CrewMember[]>(() => {
    const projectRefs = project?.contacts ?? []
    const projectRefById = new Map(projectRefs.map((ref) => [ref.contactId, ref]))
    const deptNameById = new Map((project?.departments ?? []).map((dept) => [dept.id, dept.name]))
    const list: CrewMember[] = contacts.map((contact) => {
      const ref = projectRefById.get(contact.id)
      return {
        id: contact.id,
        name: contact.name,
        role: ref?.role || undefined,
        department: ref?.departmentId ? deptNameById.get(ref.departmentId) : undefined,
      }
    })
    return list.sort((a, b) => {
      const aIn = projectRefById.has(a.id) ? 0 : 1
      const bIn = projectRefById.has(b.id) ? 0 : 1
      if (aIn !== bIn) return aIn - bIn
      return a.name.localeCompare(b.name)
    })
  }, [contacts, project])

  const tasks = useMemo(() => project?.prepTasks ?? [], [project])
  const todayIso = useMemo(() => todayIsoDate(), [])
  const summary = useMemo(() => computeBoardSummary(tasks, todayIso), [tasks, todayIso])

  const filteredTasks = useMemo(() => {
    if (quickFilter === 'all') return tasks
    if (quickFilter === 'unassigned') {
      return tasks.filter((task) => !task.assigneeContactId && !task.assigneeName?.trim())
    }
    if (quickFilter === 'blocked') {
      return tasks.filter((task) => effectiveTaskStatus(task) === 'blocked')
    }
    return tasks.filter((task) => isTaskOverdue(task, todayIso))
  }, [quickFilter, tasks, todayIso])

  const tasksByStatus = useMemo(() => {
    const grouped: Record<TaskStatus, PrepTask[]> = {
      todo: [],
      'in-progress': [],
      blocked: [],
      done: [],
    }
    for (const task of filteredTasks) {
      grouped[effectiveTaskStatus(task)].push(task)
    }
    return grouped
  }, [filteredTasks])

  const lanes = useMemo(
    () => buildAssigneeLanes(filteredTasks, enrichedContacts),
    [filteredTasks, enrichedContacts],
  )

  const departments = useMemo(() => {
    const set = new Set<string>(DEFAULT_DEPARTMENTS)
    for (const dept of project?.departments ?? []) {
      if (dept.name.trim()) set.add(dept.name.trim())
    }
    for (const task of tasks) {
      if (task.department.trim()) set.add(task.department.trim())
    }
    for (const contact of enrichedContacts) {
      if (contact.department?.trim()) set.add(contact.department.trim())
    }
    return [...set].sort((a, b) => a.localeCompare(b))
  }, [project, tasks, enrichedContacts])

  const selectedTask = useMemo(
    () => (selectedTaskId ? tasks.find((t) => t.id === selectedTaskId) ?? null : null),
    [selectedTaskId, tasks],
  )

  const draggingTask = useMemo(
    () => (draggingTaskId ? tasks.find((t) => t.id === draggingTaskId) ?? null : null),
    [draggingTaskId, tasks],
  )

  function createQuickTask(raw: string, presetAssignee?: { contactId?: string; assigneeName?: string }) {
    const parsed = parseQuickTask(raw, enrichedContacts)
    const assigneeContactId = parsed.assigneeContactId ?? presetAssignee?.contactId
    const assigneeName =
      parsed.assigneeContactId || presetAssignee?.contactId
        ? undefined
        : parsed.assigneeName ?? presetAssignee?.assigneeName

    const task: PrepTask = {
      id: newId(),
      title: parsed.title,
      department: parsed.department,
      done: false,
      status: 'todo',
      notes: '',
      ...(parsed.dueDate ? { dueDate: parsed.dueDate } : {}),
      ...(assigneeContactId ? { assigneeContactId } : {}),
      ...(assigneeName ? { assigneeName } : {}),
    }

    onCommand({ type: 'add-prep-task', task })
  }

  function patchTask(taskId: string, patch: PrepTaskPatch) {
    onCommand({ type: 'update-prep-task', taskId, patch })
  }

  function deleteTask(taskId: string) {
    onCommand({ type: 'remove-prep-task', taskId })
  }

  function handleDragStart(event: DragStartEvent) {
    const id = event.active.data.current?.taskId as string | undefined
    setDraggingTaskId(id ?? null)
  }

  function handleDragEnd(event: DragEndEvent) {
    setDraggingTaskId(null)
    const taskId = event.active.data.current?.taskId as string | undefined
    const overData = event.over?.data.current
    if (!taskId || !overData) return

    const task = tasks.find((t) => t.id === taskId)
    if (!task) return

    if (overData.kind === 'column') {
      const targetStatus = overData.status as TaskStatus
      if (effectiveTaskStatus(task) !== targetStatus) {
        patchTask(taskId, { status: targetStatus })
      }
      return
    }

    if (overData.kind === 'swimcell') {
      const targetStatus = overData.status as TaskStatus
      const targetContactId = (overData.contactId as string | null) ?? null
      const targetAssigneeName = (overData.assigneeName as string | null) ?? null
      const patch: PrepTaskPatch = {}
      if (effectiveTaskStatus(task) !== targetStatus) {
        patch.status = targetStatus
      }
      if ((task.assigneeContactId ?? null) !== targetContactId) {
        patch.assigneeContactId = targetContactId
      }
      if ((task.assigneeName ?? null) !== targetAssigneeName) {
        patch.assigneeName = targetAssigneeName
      }
      if (Object.keys(patch).length > 0) {
        patchTask(taskId, patch)
      }
    }
  }

  return (
    <section className="tb-root" aria-label="Production task board">
      <div className="tb-toolbar">
        <div className="tb-filters" role="group" aria-label="Task quick filters">
          <button
            type="button"
            className={`tb-filter-chip${quickFilter === 'all' ? ' is-active' : ''}`}
            onClick={() => setQuickFilter('all')}
          >
            All ({summary.total})
          </button>
          <button
            type="button"
            className={`tb-filter-chip${quickFilter === 'unassigned' ? ' is-active' : ''}`}
            onClick={() => setQuickFilter(quickFilter === 'unassigned' ? 'all' : 'unassigned')}
          >
            Unassigned ({summary.unassigned})
          </button>
          <button
            type="button"
            className={`tb-filter-chip${quickFilter === 'blocked' ? ' is-active' : ''}`}
            onClick={() => setQuickFilter(quickFilter === 'blocked' ? 'all' : 'blocked')}
          >
            Blocked ({summary.blocked})
          </button>
          <button
            type="button"
            className={`tb-filter-chip${quickFilter === 'overdue' ? ' is-active' : ''}`}
            onClick={() => setQuickFilter(quickFilter === 'overdue' ? 'all' : 'overdue')}
          >
            Overdue ({summary.overdue})
          </button>
        </div>

        <SegmentedControl
          size="sm"
          ariaLabel="Task board view"
          value={viewMode}
          options={[
            { value: 'kanban', label: 'Kanban' },
            { value: 'swimlanes', label: 'Swimlanes' },
            { value: 'list', label: 'List Tracker' },
          ]}
          onChange={setViewMode}
        />
      </div>

      <div className="tb-progress-strip" data-testid="task-progress-strip">
        <div className="tb-progress-stats">
          <span className="tb-stat">
            <strong>{summary.total}</strong> <span className="tb-stat-muted">Tasks</span>
          </span>
          <span className="tb-stat-success">
            {summary.done} Done ({summary.donePercent}%)
          </span>
          <span className="tb-stat">
            <strong>{summary.inProgress}</strong> <span className="tb-stat-muted">In Progress</span>
          </span>
          {summary.blocked > 0 ? <span className="tb-stat-danger">{summary.blocked} Blocked</span> : null}
          {summary.unassigned > 0 ? (
            <span className="tb-stat-muted">{summary.unassigned} Unassigned</span>
          ) : null}
        </div>
        <div
          className="tb-bar-track"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={summary.donePercent}
          aria-label={`${summary.donePercent}% done, ${summary.inProgressPercent}% in progress, ${summary.blockedPercent}% blocked`}
        >
          <div className="tb-bar-done" style={{ width: `${summary.donePercent}%` }} />
          <div className="tb-bar-prog" style={{ width: `${summary.inProgressPercent}%` }} />
          <div className="tb-bar-block" style={{ width: `${summary.blockedPercent}%` }} />
        </div>
      </div>

      <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
        {viewMode === 'kanban' ? (
          <div className="tb-kanban-scroll">
            <div className="tb-kanban-grid">
              {taskStatuses.map((status) => {
                const colTasks = tasksByStatus[status]
                return (
                  <KanbanColumnDrop key={status} status={status} count={colTasks.length}>
                    {status === 'todo' ? (
                      todoDraftOpen ? (
                        <InlineDraftCard
                          placeholder="Write a task title…"
                          onAdd={(raw) => createQuickTask(raw)}
                          onCancel={() => setTodoDraftOpen(false)}
                        />
                      ) : (
                        <button
                          type="button"
                          className="tb-add-task-top"
                          data-testid="todo-add-task-btn"
                          onClick={() => setTodoDraftOpen(true)}
                        >
                          + Add task
                        </button>
                      )
                    ) : null}

                    {colTasks.map((task) => (
                      <DraggableTaskCard
                        key={task.id}
                        task={task}
                        contacts={enrichedContacts}
                        todayIso={todayIso}
                        onOpen={setSelectedTaskId}
                      />
                    ))}

                    {colTasks.length === 0 && status !== 'todo' ? (
                      <p className="tb-col-empty">Drop tasks here</p>
                    ) : null}
                  </KanbanColumnDrop>
                )
              })}
            </div>
          </div>
        ) : null}

        {viewMode === 'swimlanes' ? (
          <div className="tb-swim-wrap">
            {lanes.length === 0 ? (
              <div className="tb-empty-state">
                <p>No tasks or crew contacts yet. Add your first task or add crew in Contacts.</p>
                <button
                  type="button"
                  className="primary"
                  onClick={() => {
                    setViewMode('kanban')
                    setTodoDraftOpen(true)
                  }}
                >
                  + Add first task
                </button>
              </div>
            ) : (
              lanes.map((lane) => (
                <div key={lane.key} className="tb-swim-lane" data-testid={`swim-lane-${lane.key}`}>
                  <div className="tb-swim-head">
                    <div className="tb-swim-person">
                      <span
                        className={`tb-avatar${lane.assigned ? '' : ' is-unassigned'}`}
                        aria-hidden="true"
                      >
                        {lane.initials}
                      </span>
                      <span>{lane.label}</span>
                      {lane.role ? <span className="tb-swim-role">{lane.role}</span> : null}
                    </div>
                    <div className="tb-swim-load">
                      {lane.activeCount} Active
                      {lane.blockedCount > 0 ? (
                        <>
                          {' · '}
                          <strong className="tb-stat-danger">{lane.blockedCount} Blocked</strong>
                        </>
                      ) : null}
                      {lane.doneCount > 0 ? ` · ${lane.doneCount} Done` : ''}
                    </div>
                  </div>
                  <div className="tb-swim-cols">
                    {taskStatuses.map((status) => {
                      const cellTasks = lane.tasks.filter((t) => effectiveTaskStatus(t) === status)
                      const isAddingHere = status === 'todo' && swimDraftLane === lane.key
                      return (
                        <SwimlaneCellDrop
                          key={status}
                          lane={lane}
                          status={status}
                          headerAction={
                            status === 'todo' ? (
                              <button
                                type="button"
                                className="tb-swim-add"
                                onClick={() =>
                                  setSwimDraftLane(swimDraftLane === lane.key ? null : lane.key)
                                }
                              >
                                + Add
                              </button>
                            ) : undefined
                          }
                        >
                          {isAddingHere ? (
                            <InlineDraftCard
                              placeholder={`Task for ${lane.label}…`}
                              onAdd={(raw) =>
                                createQuickTask(raw, {
                                  contactId: lane.contactId,
                                  assigneeName: lane.assigneeName,
                                })
                              }
                              onCancel={() => setSwimDraftLane(null)}
                            />
                          ) : null}
                          {cellTasks.map((task) => (
                            <DraggableTaskCard
                              key={task.id}
                              task={task}
                              contacts={enrichedContacts}
                              todayIso={todayIso}
                              compact
                              onOpen={setSelectedTaskId}
                            />
                          ))}
                        </SwimlaneCellDrop>
                      )
                    })}
                  </div>
                </div>
              ))
            )}
          </div>
        ) : null}

        <DragOverlay>
          {draggingTask ? (
            <div className="tb-card tb-card-overlay">
              <TaskCardBody task={draggingTask} contacts={enrichedContacts} todayIso={todayIso} />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      {viewMode === 'list' ? (
        <div className="tb-table-wrap">
          <table className="tb-tracker">
            <thead>
              <tr>
                <th>Task</th>
                <th>Assignee</th>
                <th>Status</th>
                <th>Department</th>
                <th>Due</th>
              </tr>
            </thead>
            <tbody>
              <tr className="tb-list-add-row">
                <td colSpan={5}>
                  {listDraftOpen ? (
                    <InlineDraftCard
                      placeholder="Write a task title…"
                      onAdd={(raw) => createQuickTask(raw)}
                      onCancel={() => setListDraftOpen(false)}
                    />
                  ) : (
                    <button
                      type="button"
                      className="tb-list-add-btn"
                      onClick={() => setListDraftOpen(true)}
                    >
                      + Add task
                    </button>
                  )}
                </td>
              </tr>
              {filteredTasks.length === 0 ? (
                <tr>
                  <td colSpan={5} className="tb-table-empty">
                    No matching tasks.
                  </td>
                </tr>
              ) : (
                filteredTasks.map((task) => {
                  const status = effectiveTaskStatus(task)
                  const meta = STATUS_META[status]
                  const assignee = resolveTaskAssignee(task, enrichedContacts)
                  const overdue = isTaskOverdue(task, todayIso)
                  return (
                    <tr
                      key={task.id}
                      className="tb-task-row"
                      onClick={() => setSelectedTaskId(task.id)}
                    >
                      <td className="tb-row-title">{task.title}</td>
                      <td>
                        <span className="tb-assignee-chip">
                          <span
                            className={`tb-avatar${assignee.assigned ? '' : ' is-unassigned'}`}
                            aria-hidden="true"
                          >
                            {assignee.initials}
                          </span>
                          <span>{assignee.name}</span>
                        </span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className={`tb-pill ${meta.pillClass}`}
                          title="Click to advance status"
                          onClick={(event) => {
                            event.stopPropagation()
                            patchTask(task.id, { status: nextTaskStatus(status) })
                          }}
                        >
                          <span className={`tb-dot ${meta.dotClass}`} aria-hidden="true" />
                          {meta.label}
                        </button>
                      </td>
                      <td>
                        {task.department ? <span className="tb-dept-tag">{task.department}</span> : '—'}
                      </td>
                      <td className={overdue ? 'tb-due-overdue' : undefined}>
                        {task.dueDate ? formatShortDueDate(task.dueDate) : '—'}
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      ) : null}

      {selectedTask ? (
        <TaskDetailModal
          task={selectedTask}
          contacts={enrichedContacts}
          departments={departments}
          onPatch={patchTask}
          onDelete={deleteTask}
          onClose={() => setSelectedTaskId(null)}
        />
      ) : null}
    </section>
  )
}
