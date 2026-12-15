/**
 * スケジュール規則表（`@data/schedule_rules.json`）による次回計算。
 *
 * FR-15-022 / FR-15-042 / 受入基準10「同じ規則版と履歴からは同じ日付・水準・優先度を返す」。
 * そのためこのモジュールは **純関数だけ**で構成する。`Date.now()` も乱数も使わない。
 * 画面側は結果を表示するだけで、日付計算のロジックを持たない。
 */

import rulesDoc from '@data/schedule_rules.json'
import templates from '@data/task_templates.json'

export const RULES_VERSION = rulesDoc.version
export const RULES = rulesDoc.rules
export const FALLBACK_RULE = rulesDoc.fallback
export const CLASS_LIMITS = rulesDoc.class_limits
export const COMPLETION_POLICY = rulesDoc.completion_policy
export const LESSON_WEEKDAYS = rulesDoc.lesson_weekdays
export const NON_LESSON_DATES = rulesDoc.non_lesson_dates

export const LEVEL_LABEL = { near: '近接（near）', far: '遠距離（far）', boundary: '適用限界（boundary）' }
export const LEVEL_SHORT = { near: 'near', far: 'far', boundary: 'boundary' }

/** 結果の語彙。FR-15-021 の6区分（支援使用は独立のフラグ） */
export const OUTCOMES = [
  { id: 'success', label: '成功', tone: 'ok', counts_as_failure: false },
  { id: 'partial', label: '部分成功', tone: 'neutral', counts_as_failure: false },
  { id: 'fail', label: '失敗', tone: 'bad', counts_as_failure: true },
  { id: 'absent', label: '欠席', tone: 'neutral', counts_as_failure: false },
  { id: 'not_done', label: '未実施', tone: 'neutral', counts_as_failure: false },
]

export const OUTCOME_LABEL = Object.fromEntries(OUTCOMES.map((o) => [o.id, o.label]))

/* ------------------------------------------------------------------ */
/* 日付（UTC 基準の 'YYYY-MM-DD' 文字列で扱い、時差で1日ずれないようにする） */
/* ------------------------------------------------------------------ */

export function toDateOnly(value) {
  return String(value || '').slice(0, 10)
}

function parse(iso) {
  return new Date(`${toDateOnly(iso)}T00:00:00Z`)
}

export function addDays(iso, n) {
  const d = parse(iso)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

export function diffDays(a, b) {
  return Math.round((parse(a).getTime() - parse(b).getTime()) / 86400000)
}

export function isoWeekday(iso) {
  const w = parse(iso).getUTCDay()
  return w === 0 ? 7 : w
}

export function isLessonDay(iso) {
  return LESSON_WEEKDAYS.includes(isoWeekday(iso)) && !NON_LESSON_DATES.includes(toDateOnly(iso))
}

/** その日より後で最初の授業日（FR-15-023 欠席は翌授業へ延期） */
export function nextLessonDay(iso) {
  let d = addDays(iso, 1)
  for (let i = 0; i < 60; i += 1) {
    if (isLessonDay(d)) return d
    d = addDays(d, 1)
  }
  return d
}

const WD_JA = ['', '月', '火', '水', '木', '金', '土', '日']

export function formatJa(iso) {
  const d = parse(iso)
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}(${WD_JA[isoWeekday(iso)]})`
}

/* ------------------------------------------------------------------ */
/* 課題バンクの検証（FR-15-012 / §8.2 / 受入基準5・6）                  */
/* ------------------------------------------------------------------ */

export function validateTemplate(t) {
  const errors = []
  if (!t.approved_at) errors.push('教師承認日時がない（FR-15-012）')
  if (!t.paper_required) errors.push('紙回答の指定がない（§8.2）')
  if (t.transfer_level === 'far') {
    if (t.overlap?.exact_prompt_match) {
      errors.push('元問題と表面文が完全一致。far として公開できない（受入基準6）')
    } else if ((t.overlap?.topic ?? 0) >= 1 && (t.overlap?.skill ?? 0) >= 1) {
      errors.push('話題・技能とも元問題と同一。far の条件を満たさない（§8.2）')
    }
  }
  return errors
}

export const isPublishable = (t) => validateTemplate(t).length === 0

/** 生徒へ提示してよい課題だけ（未承認・検証エラーは除外する） */
export const PUBLISHABLE_TEMPLATES = templates.filter(isPublishable)
export const TEMPLATE_BY_ID = Object.fromEntries(templates.map((t) => [t.id, t]))

/* ------------------------------------------------------------------ */
/* 規則表の照合                                                        */
/* ------------------------------------------------------------------ */

/**
 * precedence 昇順 → 配列順の順に照合し、最初に一致した1件を返す。
 * 一致がなければ `fallback`（教師確認が必要な既定値）を返す。どちらも入力が同じなら必ず同じ行になる。
 */
export function matchRule({ stage, outcome, supportUsed }) {
  const ordered = RULES.map((r, i) => ({ r, i })).sort(
    (a, b) => a.r.precedence - b.r.precedence || a.i - b.i,
  )
  for (const { r } of ordered) {
    if (r.current_stage !== 'any' && r.current_stage !== stage) continue
    if (r.outcome !== null && r.outcome !== undefined) {
      if (Array.isArray(r.outcome)) {
        if (!r.outcome.includes(outcome)) continue
      } else if (r.outcome !== outcome) continue
    }
    if (r.support_used !== null && r.support_used !== undefined) {
      if (r.support_used !== Boolean(supportUsed)) continue
    }
    return r
  }
  return FALLBACK_RULE
}

/** 文字列から安定した整数を作る（乱数を使わずに候補を1つ選ぶため） */
function stableHash(text) {
  let h = 0
  for (let i = 0; i < text.length; i += 1) h = (h * 31 + text.charCodeAt(i)) % 100000007
  return h
}

/**
 * 次に出す課題を選ぶ。FR-15-013/014（重複度メタデータ）と task_selection に従う。
 * @returns {{ template: object|null, shortage: boolean }}
 */
export function selectTemplate({ targetId, level, usedTemplateIds = [], selection = 'any_approved', seedKey = '' }) {
  const used = new Set(usedTemplateIds)
  const pool = PUBLISHABLE_TEMPLATES.filter(
    (t) => t.target_id === targetId && t.transfer_level === level,
  )
  if (pool.length === 0) return { template: null, shortage: true }

  let fresh = pool.filter((t) => !used.has(t.id))
  if (selection === 'different_context' && fresh.length > 0) {
    const usedCtx = new Set()
    usedTemplateIds.forEach((id) => {
      ;(TEMPLATE_BY_ID[id]?.context_tags || []).forEach((c) => usedCtx.add(c))
    })
    const alt = fresh.filter((t) => !t.context_tags.some((c) => usedCtx.has(c)))
    if (alt.length > 0) fresh = alt
  }
  const shortage = fresh.length === 0
  const candidates = (shortage ? pool : fresh).slice().sort((a, b) => a.id.localeCompare(b.id))
  return { template: candidates[stableHash(seedKey) % candidates.length], shortage }
}

/**
 * 優先度（FR-15-025）。期限・過去の失敗回数・規則の priority_delta だけで決まる。
 * 生徒の能力推定は一切入れない（§13）。
 */
export function computePriority({ priorityDelta = 0, failCount = 0, overdueDays = 0 }) {
  const p = 2 + priorityDelta + Math.min(failCount, 2) + (overdueDays >= 3 ? 1 : 0)
  return Math.max(0, Math.min(5, p))
}

/**
 * 次回の日付・水準・課題・優先度を1か所で決める中核関数。
 *
 * @param {object} input
 * @param {string} input.stage 現在の水準（'registered' | 'near' | 'far' | 'boundary'）
 * @param {string|null} input.outcome 結果。登録直後は null
 * @param {boolean} input.supportUsed 支援を使ったか
 * @param {string} input.baseDate 起点日（登録日、または実施日）
 * @param {string} input.targetId 学習目標
 * @param {string[]} input.usedTemplateIds これまで出した課題
 * @param {string} input.currentTemplateId 同じ課題を再提示する場合（欠席）に使う
 * @param {number} input.failCount これまでの失敗回数
 * @param {string} input.capsuleId 決定論的な課題選択のための鍵
 * @param {number} input.sequence 何回目か
 */
export function computeNext(input) {
  const {
    stage,
    outcome = null,
    supportUsed = false,
    baseDate,
    targetId,
    usedTemplateIds = [],
    currentTemplateId = null,
    failCount = 0,
    capsuleId = '',
    sequence = 1,
  } = input

  const rule = matchRule({ stage, outcome, supportUsed })
  const level = rule.next_transfer_level === 'same' ? stage : rule.next_transfer_level
  const dueAt =
    rule.next_interval_kind === 'next_lesson_day'
      ? nextLessonDay(baseDate)
      : addDays(baseDate, rule.next_interval_days)

  let template = null
  let shortage = false
  if (rule.task_selection === 'same_assignment' && currentTemplateId) {
    template = TEMPLATE_BY_ID[currentTemplateId] || null
  } else {
    const picked = selectTemplate({
      targetId,
      level,
      usedTemplateIds,
      selection: rule.task_selection,
      seedKey: `${capsuleId}#${sequence}#${level}`,
    })
    template = picked.template
    shortage = picked.shortage
  }

  return {
    rules_version: RULES_VERSION,
    rule_id: rule.id,
    rule_label: rule.label_ja,
    requires_teacher_review: Boolean(rule.requires_teacher_review),
    transfer_level: level,
    due_at: dueAt,
    interval_days: rule.next_interval_kind === 'next_lesson_day' ? diffDays(dueAt, baseDate) : rule.next_interval_days,
    interval_kind: rule.next_interval_kind,
    task_selection: rule.task_selection,
    task_template_id: template ? template.id : null,
    template_shortage: shortage || !template,
    priority: computePriority({
      priorityDelta: rule.priority_delta,
      failCount,
      overdueDays: 0,
    }),
  }
}

/**
 * 1授業あたりの上限へ平準化する（FR-15-024 / FR-15-025 / 受入基準9）。
 * 優先度降順 → 期限昇順 → id 昇順の決定論的な順序で並べ、上限を超えた分を翌授業日へ繰り下げる。
 */
export function levelOutQueue(queue, today, limits = CLASS_LIMITS) {
  const withOverdue = queue.map((a) => ({
    ...a,
    overdue_days: Math.max(0, diffDays(today, toDateOnly(a.due_at))),
  }))
  const sorted = withOverdue.slice().sort(
    (a, b) =>
      b.priority - a.priority ||
      toDateOnly(a.due_at).localeCompare(toDateOnly(b.due_at)) ||
      a.id.localeCompare(b.id),
  )
  const inClass = []
  const carried = []
  let minutes = 0
  for (const a of sorted) {
    const cost = TEMPLATE_BY_ID[a.task_template_id]?.estimated_minutes || 3
    const overCount = inClass.length >= limits.max_assignments_per_lesson
    const overMinutes = minutes + cost > limits.max_minutes_per_lesson * 12
    if (overCount || overMinutes) {
      carried.push({ ...a, carried_to: nextLessonDay(today) })
    } else {
      inClass.push(a)
      minutes += cost
    }
  }
  return { inClass, carried, minutes }
}

/**
 * カプセルの完了判定（FR-15-043）。1回の成功では完了にしない。
 * 支援なしの成功が規定回数あり、かつ規定の水準を踏んでいることを要求する。
 */
export function completionState(attemptsOfCapsule) {
  const unsupported = attemptsOfCapsule.filter((a) => a.outcome === 'success' && !a.support_used)
  const levels = new Set(unsupported.map((a) => a.transfer_level).filter(Boolean))
  const need = COMPLETION_POLICY.required_levels
  return {
    unsupported_successes: unsupported.length,
    required: COMPLETION_POLICY.required_unsupported_successes,
    levels_done: need.filter((l) => levels.has(l)),
    completed:
      unsupported.length >= COMPLETION_POLICY.required_unsupported_successes &&
      need.every((l) => levels.has(l)),
  }
}
