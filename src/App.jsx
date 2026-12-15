import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  CalendarClock,
  ClipboardList,
  LayoutDashboard,
  Lock,
  NotebookPen,
  Package,
  PackageOpen,
  Settings,
  Sparkles,
  TrendingUp,
} from 'lucide-react'

import sessionsData from '@data/class_sessions.json'
import targetsData from '@data/learning_targets.json'
import studentsData from '@data/students.mock.json'

import {
  EVENT,
  PHASES,
  SELF_ID,
  project,
  simulatedToday,
  viewGate,
} from './lib/session.js'
import {
  appendEvent,
  loadDayOffset,
  loadEvents,
  resetEvents,
  saveDayOffset,
} from './lib/store.js'
import {
  RULES_VERSION,
  TEMPLATE_BY_ID,
  computeNext,
  formatJa,
  toDateOnly,
} from './lib/schedule.js'
import { buildDataset, dueQueue, selfHistory } from './lib/aggregate.js'

import StudentCapsule from './components/StudentCapsule.jsx'
import StudentTask from './components/StudentTask.jsx'
import { ReflectView, ReviewView, HistoryView } from './components/StudentViews.jsx'
import { TeacherToday, TeacherRoster, TeacherProgress, TeacherBank } from './components/TeacherViews.jsx'

const SESSION = sessionsData[0]
const TARGET_BY_ID = Object.fromEntries(targetsData.map((t) => [t.id, t]))
const STUDENT_BY_ID = Object.fromEntries(studentsData.map((s) => [s.id, s]))
const SELF = STUDENT_BY_ID[SELF_ID] || studentsData[0]

const CapsuleIcon = PackageOpen

export default function App() {
  const [role, setRole] = useState('student')
  const [view, setView] = useState('reflect')
  const [events, setEvents] = useState(() => loadEvents())
  const [dayOffset, setDayOffsetState] = useState(() => loadDayOffset())
  const [toast, setToast] = useState('')

  const state = useMemo(() => project(events, SESSION), [events])
  const today = useMemo(() => simulatedToday(SESSION, dayOffset), [dayOffset])

  const push = useCallback((type, payload) => {
    setEvents(appendEvent(type, payload))
  }, [])

  const say = useCallback((t) => {
    setToast(t)
    window.setTimeout(() => setToast(''), 2600)
  }, [])

  const setDayOffset = useCallback((n) => {
    saveDayOffset(n)
    setDayOffsetState(n)
  }, [])

  /* ------------------- C7: モック40人＋本人の当日イベント ------------------- */
  const dataset = useMemo(() => buildDataset(state), [state])
  const { assignments, attempts, attemptByAssignment } = dataset

  const dueToday = useMemo(
    () =>
      dueQueue(assignments, today).sort(
        (a, b) =>
          b.priority - a.priority ||
          toDateOnly(a.due_at).localeCompare(toDateOnly(b.due_at)) ||
          a.id.localeCompare(b.id),
      ),
    [assignments, today],
  )

  const myDue = useMemo(() => dueToday.filter((a) => a.student_id === SELF_ID), [dueToday])
  const todaysAssignment = myDue[0] || null
  const todaysTemplate = todaysAssignment ? TEMPLATE_BY_ID[todaysAssignment.task_template_id] : null

  /** 今日あたらしく登録する学習目標＝本人がまだカプセルを持っていないもの */
  const todaysTarget = useMemo(() => {
    const owned = new Set(dataset.capsules.filter((c) => c.student_id === SELF_ID).map((c) => c.target_id))
    return SESSION.target_ids.map((id) => TARGET_BY_ID[id]).find((t) => t && !owned.has(t.id)) || null
  }, [dataset.capsules])

  const newCapsuleId = todaysTarget ? `CAP-${todaysTarget.id}-${SELF_ID}` : ''
  const hasCapsuleToday = Boolean(todaysTarget)

  const myAttempt = todaysAssignment ? attemptByAssignment[todaysAssignment.id] || null : null
  const myCapsuleForTask = todaysAssignment
    ? dataset.capsules.find((c) => c.id === todaysAssignment.capsule_id) || null
    : null

  /** 記録の結果として作られた次回の割当（受入基準10 の確認に使う） */
  const createdNext = useMemo(
    () => state.assignments.find((a) => a.source_assignment_id === (todaysAssignment && todaysAssignment.id)) || null,
    [state.assignments, todaysAssignment],
  )

  const myHistory = useMemo(() => selfHistory(dataset, SELF_ID), [dataset])
  const myCapsules = useMemo(
    () =>
      dataset.capsules
        .filter((c) => c.student_id === SELF_ID)
        .map((c) => ({ ...c, target_title: TARGET_BY_ID[c.target_id]?.title })),
    [dataset.capsules],
  )

  const totalSeconds = state.extendedTime
    ? SESSION.extended_task_window_seconds
    : SESSION.task_window_seconds

  /* --------------------------- C3 / FR-15-031 ゲート --------------------------- */
  const gateCtx = { role, state, todaysAssignment, hasCapsuleToday }

  const studentNav = [
    { id: 'reflect', label: '紙の内省', Icon: NotebookPen },
    { id: 'capsule', label: 'カプセル登録', Icon: CapsuleIcon },
    { id: 'today', label: '今日の課題', Icon: ClipboardList },
    { id: 'review', label: '自己確認', Icon: Sparkles },
    { id: 'history', label: '履歴', Icon: CalendarClock },
  ].map((n) => {
    const g = viewGate(n.id, gateCtx)
    return { ...n, disabled: !g.allowed, reason: g.reason }
  })

  const teacherNav = [
    { id: 'dash', label: '当日の実施', Icon: LayoutDashboard, disabled: false },
    { id: 'roster', label: '結果記録', Icon: ClipboardList, disabled: false },
    { id: 'progress', label: '定着と誤り', Icon: TrendingUp, disabled: false },
    { id: 'bank', label: '課題バンクと規則表', Icon: Package, disabled: false },
  ]

  const nav = role === 'teacher' ? teacherNav : studentNav

  /** いま開ける画面のうち、授業の進行にいちばん近いもの（履歴は最後の受け皿） */
  const landingView = () => {
    const open = studentNav.filter((n) => !n.disabled)
    const inFlow = open.filter((n) => n.id !== 'history')
    return (inFlow.length ? inFlow[inFlow.length - 1] : open[open.length - 1] || studentNav[0]).id
  }

  // ロックされている画面へナビから飛び越えられないようにする。
  // 「カプセル登録」は保存後にロックされるので、ここで必ず追い出される（受入基準7）。
  useEffect(() => {
    const current = nav.find((n) => n.id === view)
    if (!current) {
      setView(role === 'teacher' ? 'dash' : 'reflect')
    } else if (current.disabled) {
      setView(role === 'teacher' ? 'dash' : landingView())
    }
  }, [view, role, state.phase, state.capsules.length, myAttempt, todaysAssignment]) // eslint-disable-line react-hooks/exhaustive-deps

  /* ------------------------------ 書き込み操作 ------------------------------ */

  const recordAttempt = useCallback(
    ({ assignment, outcome, support_used, error_category, confidence, recorder }) => {
      const capsuleId = assignment.capsule_id
      const usedTemplateIds = assignments
        .filter((a) => a.capsule_id === capsuleId)
        .map((a) => a.task_template_id)
      const failCount = attempts.filter(
        (a) => a.capsule_id === capsuleId && a.outcome === 'fail',
      ).length
      const sequence = (assignment.sequence || 1) + 1

      const next = computeNext({
        stage: assignment.transfer_level,
        outcome,
        supportUsed: support_used,
        baseDate: today,
        targetId: assignment.target_id,
        usedTemplateIds,
        currentTemplateId: assignment.task_template_id,
        failCount,
        capsuleId,
        sequence,
      })

      push(EVENT.ATTEMPT_RECORDED, {
        id: `ATT-LOCAL-${assignment.id}`,
        assignment_id: assignment.id,
        capsule_id: capsuleId,
        student_id: assignment.student_id,
        completed_at: `${today}T00:00:00+09:00`,
        recorded_at: new Date().toISOString(),
        outcome,
        error_category: error_category || null,
        confidence: typeof confidence === 'number' ? confidence : null,
        support_used: Boolean(support_used),
        recorder_role: recorder,
        teacher_confirmed: recorder === 'teacher',
        applied_rule: next.rule_id,
        transfer_level: assignment.transfer_level,
      })

      push(EVENT.ASSIGNMENT_CREATED, {
        id: `ASG-LOCAL-${assignment.id}`,
        source_assignment_id: assignment.id,
        capsule_id: capsuleId,
        student_id: assignment.student_id,
        target_id: assignment.target_id,
        task_template_id: next.task_template_id,
        transfer_level: next.transfer_level,
        due_at: `${next.due_at}T08:40:00+09:00`,
        status: 'scheduled',
        priority: next.priority,
        paper_required: true,
        sequence,
        created_by_rule: next.rule_id,
        rule_label: next.rule_label,
        rules_version: next.rules_version,
        requires_teacher_review: next.requires_teacher_review,
        created_at: new Date().toISOString(),
        template_shortage: next.template_shortage,
      })

      return next
    },
    [assignments, attempts, today, push],
  )

  return (
    <div className="app" style={{ '--accent': '#4f7ea8', '--accent2': '#b06a3c' }}>
      <a className="skip-link" href="#main">
        本文へ移動
      </a>
      <header className="topbar">
        <div className="brand">
          <div className="logo" aria-hidden="true">
            <CapsuleIcon size={19} />
          </div>
          <span>Future-Self Transfer Capsule</span>
        </div>
        <div className="top-actions">
          <span className="pill">
            規則版 {RULES_VERSION} ／ {formatJa(today)}
          </span>
          <div className="role" role="group" aria-label="役割の切り替え">
            <button
              type="button"
              className={role === 'teacher' ? 'active' : ''}
              aria-pressed={role === 'teacher'}
              onClick={() => {
                setRole('teacher')
                setView('dash')
              }}
            >
              教員
            </button>
            <button
              type="button"
              className={role === 'student' ? 'active' : ''}
              aria-pressed={role === 'student'}
              onClick={() => {
                setRole('student')
                setView(landingView())
              }}
            >
              生徒
            </button>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="この端末の記録を消す（デモ用）"
            title="この端末の記録を消す（デモ用）"
            onClick={() => {
              setEvents(resetEvents())
              setView(role === 'teacher' ? 'dash' : 'reflect')
              say('この端末の記録を消しました')
            }}
          >
            <Settings size={17} aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className="shell">
        <aside>
          <p className="nav-label">Transfer capsule</p>
          <nav className="nav" aria-label="画面切り替え">
            {nav.map(({ id, label, Icon, disabled }) => (
              <button
                key={id}
                type="button"
                className={view === id ? 'active' : ''}
                aria-current={view === id ? 'page' : undefined}
                disabled={disabled}
                aria-describedby={disabled ? `why-${id}` : undefined}
                onClick={() => setView(id)}
              >
                <Icon size={16} aria-hidden="true" />
                {label}
                {disabled && <Lock size={13} aria-hidden="true" className="nav-lock" />}
              </button>
            ))}
          </nav>
          <ul className="gate-notes">
            {nav
              .filter((n) => n.disabled && n.reason)
              .map((n) => (
                <li id={`why-${n.id}`} key={n.id}>
                  <b>{n.label}</b>
                  {n.reason}
                </li>
              ))}
          </ul>
          <div className="side-note">
            <strong>成績ではなく、次にいつ出すか。</strong>
            <p>
              結果は日程を決めるためだけに使います。順位も連続日数も出しません。
              {role === 'student' && ` あなたの仮名は ${SELF.pseudonym_id} です。`}
            </p>
          </div>
        </aside>

        <main id="main">
          {role === 'teacher' ? (
            <>
              {view === 'dash' && (
                <TeacherToday
                  session={SESSION}
                  state={state}
                  today={today}
                  dueToday={dueToday}
                  assignments={assignments}
                  attemptByAssignment={attemptByAssignment}
                  onPhase={(phase) => {
                    push(EVENT.PHASE_SET, { phase })
                    say(`進行を「${PHASES.find((p) => p.id === phase)?.label}」にしました`)
                  }}
                  onStart={() => {
                    push(EVENT.TASK_STARTED, { session_id: SESSION.id })
                    push(EVENT.PHASE_SET, { phase: 'task' })
                    say('課題を一斉開始しました。タイマーは開始時刻からの実経過で動きます')
                  }}
                  onAccommodation={(extended) => {
                    push(EVENT.ACCOMMODATION_SET, { extended })
                    say(extended ? '時間延長を有効にしました' : '時間延長を解除しました')
                  }}
                />
              )}
              {view === 'roster' && (
                <TeacherRoster
                  dueToday={dueToday}
                  attemptByAssignment={attemptByAssignment}
                  studentById={STUDENT_BY_ID}
                  today={today}
                  onRecord={(assignment, outcome, support) => {
                    const next = recordAttempt({
                      assignment,
                      outcome,
                      support_used: support,
                      error_category: null,
                      confidence: null,
                      recorder: 'teacher',
                    })
                    say(
                      `${next.rule_id}：${next.rule_label} → ${formatJa(next.due_at)}（${next.transfer_level}）`,
                    )
                  }}
                  onOverride={(assignment, newDue, reason) => {
                    push(EVENT.OVERRIDE_CREATED, {
                      id: `OVR-LOCAL-${assignment.id}`,
                      assignment_id: assignment.id,
                      old_due_at: assignment.due_at,
                      new_due_at: `${newDue}T08:40:00+09:00`,
                      reason,
                      teacher_id: SESSION.teacher_id,
                      created_at: new Date().toISOString(),
                    })
                    say(`期限を ${formatJa(newDue)} に変更しました（理由も記録されます）`)
                  }}
                />
              )}
              {view === 'progress' && (
                <TeacherProgress attempts={attempts} studentById={STUDENT_BY_ID} />
              )}
              {view === 'bank' && <TeacherBank assignments={assignments} />}
            </>
          ) : (
            <>
              {view === 'reflect' && (
                <ReflectView
                  target={todaysTarget}
                  session={SESSION}
                  phaseLabel={PHASES.find((p) => p.id === state.phase)?.label || state.phase}
                />
              )}
              {view === 'capsule' && todaysTarget && (
                <StudentCapsule
                  target={todaysTarget}
                  capsuleId={newCapsuleId}
                  today={today}
                  say={say}
                  onLock={({ next, ...capsule }) => {
                    push(EVENT.CAPSULE_LOCKED, { ...capsule, student_id: SELF_ID, revision_of: null })
                    push(EVENT.ASSIGNMENT_CREATED, {
                      id: `ASG-LOCAL-${capsule.id}`,
                      source_assignment_id: null,
                      capsule_id: capsule.id,
                      student_id: SELF_ID,
                      target_id: capsule.target_id,
                      task_template_id: next.task_template_id,
                      transfer_level: next.transfer_level,
                      due_at: `${next.due_at}T08:40:00+09:00`,
                      status: 'scheduled',
                      priority: next.priority,
                      paper_required: true,
                      sequence: 1,
                      created_by_rule: next.rule_id,
                      rule_label: next.rule_label,
                      rules_version: next.rules_version,
                      requires_teacher_review: next.requires_teacher_review,
                      created_at: new Date().toISOString(),
                      template_shortage: next.template_shortage,
                    })
                  }}
                />
              )}
              {view === 'today' && (
                <StudentTask
                  assignment={todaysAssignment}
                  template={todaysTemplate}
                  startedAt={state.taskStartedAt}
                  totalSeconds={totalSeconds}
                  extendedTime={state.extendedTime}
                  paperDoneAt={todaysAssignment ? state.papersDone[todaysAssignment.id] : null}
                  attempt={myAttempt}
                  today={today}
                  nextPreview={
                    createdNext
                      ? {
                          rules_version: createdNext.rules_version,
                          rule_id: createdNext.created_by_rule,
                          rule_label: createdNext.rule_label,
                          due_at: createdNext.due_at,
                          transfer_level: createdNext.transfer_level,
                        }
                      : null
                  }
                  say={say}
                  onPaperDone={(assignment) =>
                    push(EVENT.PAPER_DONE, { assignment_id: assignment.id })
                  }
                  onSelfRecord={(payload) =>
                    recordAttempt({ ...payload, recorder: 'student' })
                  }
                />
              )}
              {view === 'review' && (
                <ReviewView
                  assignment={todaysAssignment}
                  template={todaysTemplate}
                  capsule={myCapsuleForTask}
                  attempt={myAttempt}
                  say={say}
                  onRevise={(capsule) =>
                    push(EVENT.CAPSULE_REVISED, { ...capsule, student_id: SELF_ID })
                  }
                />
              )}
              {view === 'history' && (
                <HistoryView
                  rows={myHistory}
                  capsules={myCapsules}
                  today={today}
                  dayOffset={dayOffset}
                  setDayOffset={setDayOffset}
                />
              )}
            </>
          )}
        </main>

        {toast && (
          <div className="toast" role="status">
            {toast}
          </div>
        )}
      </div>

      <nav className="bottom-tabs" aria-label="画面切り替え（下部）">
        {nav.map(({ id, label, Icon, disabled }) => (
          <button
            key={id}
            type="button"
            className={view === id ? 'active' : ''}
            aria-current={view === id ? 'page' : undefined}
            disabled={disabled}
            onClick={() => setView(id)}
          >
            <Icon size={17} aria-hidden="true" />
            <span>{label}</span>
          </button>
        ))}
      </nav>
    </div>
  )
}
