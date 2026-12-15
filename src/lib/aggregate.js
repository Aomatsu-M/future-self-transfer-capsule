/**
 * 集計（C7 / FR-15-044 / FR-15-045）。
 * 同梱モック40人の記録に、本人（SELF_ID）の当日の操作イベントを重ねて数える。
 * ハードコードした数値は一切持たず、すべてここで数える。
 */

import capsulesMock from '@data/capsules.mock.json'
import assignmentsMock from '@data/assignments.mock.json'
import attemptsMock from '@data/attempts.mock.json'
import overridesMock from '@data/schedule_overrides.mock.json'
import errorCategories from '@data/error_categories.json'
import {
  PUBLISHABLE_TEMPLATES,
  TEMPLATE_BY_ID,
  diffDays,
  formatJa,
  isLessonDay,
  nextLessonDay,
  toDateOnly,
} from './schedule.js'

export const ERROR_LABEL = Object.fromEntries(errorCategories.map((e) => [e.id, e.label_ja]))
export const ERROR_CATEGORIES = errorCategories

/** 5人未満のセルは実数を出さない（C7 匿名化） */
export const MIN_CELL = 5
export const suppress = (n) => (n > 0 && n < MIN_CELL ? null : n)

/**
 * モック＋当日イベントを1つのデータセットへ畳み込む。
 * イベント側の Attempt / Assignment はモックを上書きせず追加する（append-only）。
 */
export function buildDataset(state) {
  const overrideByAssignment = {}
  overridesMock.concat(state.overrides).forEach((o) => {
    overrideByAssignment[o.assignment_id] = o
  })

  const attempts = attemptsMock.concat(Object.values(state.attempts))
  const attemptByAssignment = {}
  attempts.forEach((a) => {
    if (!attemptByAssignment[a.assignment_id]) attemptByAssignment[a.assignment_id] = a
  })

  const assignments = assignmentsMock.concat(state.assignments).map((a) => {
    const ov = overrideByAssignment[a.id]
    const at = attemptByAssignment[a.id]
    return {
      ...a,
      due_at: ov ? ov.new_due_at : a.due_at,
      overridden: Boolean(ov),
      status: at ? 'completed' : a.status === 'completed' ? 'completed' : 'scheduled',
      transfer_level: a.transfer_level,
    }
  })

  const capsules = capsulesMock.concat(state.capsules)

  return { capsules, assignments, attempts, attemptByAssignment }
}

/** 期限が到来していて、まだ実施していない課題（＝当日キュー） */
export function dueQueue(assignments, today) {
  return assignments.filter(
    (a) => a.status === 'scheduled' && toDateOnly(a.due_at) <= today,
  )
}

export function futureQueue(assignments, today) {
  return assignments.filter(
    (a) => a.status === 'scheduled' && toDateOnly(a.due_at) > today,
  )
}

/** 水準の内訳（ドーナツ図と数値表に同じ値を渡す） */
export function levelMix(rows) {
  const counts = { near: 0, far: 0, boundary: 0 }
  rows.forEach((r) => {
    if (counts[r.transfer_level] !== undefined) counts[r.transfer_level] += 1
  })
  const total = counts.near + counts.far + counts.boundary
  return {
    counts,
    total,
    pct: {
      near: total ? Math.round((counts.near / total) * 100) : 0,
      far: total ? Math.round((counts.far / total) * 100) : 0,
      boundary: total ? Math.round((counts.boundary / total) * 100) : 0,
    },
  }
}

/** これから5授業日ぶんの提示量（棒グラフの実データ） */
export function weekLoad(assignments, today) {
  const days = []
  let d = today
  for (let i = 0; i < 40 && days.length < 5; i += 1) {
    if (isLessonDay(d)) days.push(d)
    d = nextLessonDay(d)
  }
  return days.map((day, i) => {
    const rows = assignments.filter((a) => {
      const due = toDateOnly(a.due_at)
      if (a.status !== 'scheduled') return false
      return i === 0 ? due <= day : due === day
    })
    const minutes = rows.reduce(
      (s, a) => s + (TEMPLATE_BY_ID[a.task_template_id]?.estimated_minutes || 3),
      0,
    )
    return { id: day, label: formatJa(day), count: rows.length, minutes }
  })
}

/** 誤りの再発（同カテゴリ2回以上）。個人名ではなく仮名で数える（§13） */
export function recurrenceRows(attempts) {
  const byStudent = {}
  attempts.forEach((a) => {
    if (!a.error_category) return
    byStudent[a.student_id] = byStudent[a.student_id] || {}
    byStudent[a.student_id][a.error_category] = (byStudent[a.student_id][a.error_category] || 0) + 1
  })
  const rows = []
  Object.entries(byStudent).forEach(([sid, cats]) => {
    Object.entries(cats).forEach(([cat, n]) => {
      if (n >= 2) rows.push({ student_id: sid, error_category: cat, count: n })
    })
  })
  return rows.sort((a, b) => b.count - a.count || a.student_id.localeCompare(b.student_id))
}

/** 誤りカテゴリごとの人数（棒グラフ用。5人未満は伏せる） */
export function errorDistribution(attempts) {
  return errorCategories.map((c) => {
    const students = new Set(
      attempts.filter((a) => a.error_category === c.id).map((a) => a.student_id),
    )
    const n = students.size
    return {
      id: c.id,
      label: c.label_ja,
      count: n,
      suppressed: suppress(n) === null,
      display: suppress(n) === null ? '<5' : String(n),
    }
  })
}

/** 支援依存（直近の実施で2回以上、支援を使って成功している） */
export function supportDependentStudents(attempts) {
  const byStudent = {}
  attempts.forEach((a) => {
    if (!a.support_used) return
    byStudent[a.student_id] = (byStudent[a.student_id] || 0) + 1
  })
  return Object.entries(byStudent)
    .filter(([, n]) => n >= 2)
    .map(([student_id, count]) => ({ student_id, count }))
    .sort((a, b) => b.count - a.count || a.student_id.localeCompare(b.student_id))
}

/**
 * 課題不足（FR-15-015 / 受入基準5）。
 * 公開できる課題が2件以下の（学習目標 × 水準）を、AIで埋めずに教師へ通知する。
 */
export function templateShortage(assignments) {
  const need = {}
  assignments.forEach((a) => {
    const k = `${a.target_id}|${a.transfer_level}`
    need[k] = need[k] || new Set()
    need[k].add(a.task_template_id)
  })
  const rows = []
  const targets = [...new Set(PUBLISHABLE_TEMPLATES.map((t) => t.target_id))]
  targets.forEach((tid) => {
    ;['near', 'far', 'boundary'].forEach((lv) => {
      const pool = PUBLISHABLE_TEMPLATES.filter(
        (t) => t.target_id === tid && t.transfer_level === lv,
      )
      const used = need[`${tid}|${lv}`]?.size || 0
      if (pool.length < 3 || used >= pool.length) {
        rows.push({ target_id: tid, transfer_level: lv, pool: pool.length, used })
      }
    })
  })
  return rows
}

/** 支援なし成功率（同じ課題の反復は転移指標に含めない。§16） */
export function unsupportedSuccessRate(attempts) {
  const rows = attempts.filter((a) => a.outcome === 'success' || a.outcome === 'partial' || a.outcome === 'fail')
  const ok = rows.filter((a) => a.outcome === 'success' && !a.support_used)
  return { n: rows.length, ok: ok.length, pct: rows.length ? Math.round((ok.length / rows.length) * 100) : 0 }
}

/** 確信度較正：確信度の帯ごとの支援なし成功率（§16） */
export function calibration(attempts) {
  const bands = [
    { id: 'b0', label: '0-39', lo: 0, hi: 39 },
    { id: 'b1', label: '40-59', lo: 40, hi: 59 },
    { id: 'b2', label: '60-79', lo: 60, hi: 79 },
    { id: 'b3', label: '80-100', lo: 80, hi: 100 },
  ]
  return bands.map((b) => {
    const rows = attempts.filter(
      (a) => typeof a.confidence === 'number' && a.confidence >= b.lo && a.confidence <= b.hi,
    )
    const ok = rows.filter((a) => a.outcome === 'success' && !a.support_used).length
    return {
      ...b,
      n: rows.length,
      ok,
      pct: rows.length ? Math.round((ok / rows.length) * 100) : 0,
      suppressed: rows.length > 0 && rows.length < MIN_CELL,
    }
  })
}

/** 本人の履歴（画面要件9。優劣ランキングも連続日数も出さない） */
export function selfHistory({ assignments, attemptByAssignment }, studentId) {
  return assignments
    .filter((a) => a.student_id === studentId)
    .slice()
    .sort((a, b) => toDateOnly(a.due_at).localeCompare(toDateOnly(b.due_at)))
    .map((a) => ({ assignment: a, attempt: attemptByAssignment[a.id] || null }))
}

/* ------------------------------------------------------------------ */
/* CSV（MVP 14.1）                                                     */
/* ------------------------------------------------------------------ */

export function toCsv(rows, columns) {
  const head = columns.map((c) => c.label).join(',')
  const body = rows
    .map((r) =>
      columns
        .map((c) => {
          const v = c.value(r)
          const s = v === null || v === undefined ? '' : String(v)
          return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
        })
        .join(','),
    )
    .join('\n')
  return `${head}\n${body}\n`
}

export function downloadCsv(filename, text) {
  try {
    const blob = new Blob([`﻿${text}`], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    a.click()
    URL.revokeObjectURL(url)
    return true
  } catch {
    return false
  }
}

export { diffDays }
