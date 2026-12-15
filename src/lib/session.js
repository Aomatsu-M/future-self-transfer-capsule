/**
 * イベントログ → 画面状態への投影（projection）と、画面ごとの開閉判定（フェーズゲート）。
 *
 * ここが本アプリの最重要の是正点。
 * FR-15-031 / 受入基準7「生徒が未来の課題に解答する前に Cue・Action・Boundary を表示しない」を、
 * 画面の出し分けではなく **どの view を開けるか** のレベルで保証する。
 */

import { toDateOnly } from './schedule.js'

/** 操作中の生徒。モックの本人行はそのまま本人の過去記録として使い、当日の操作をこの上に積む */
export const SELF_ID = 'stu-2e-040'

export const PHASES = [
  { id: 'reflect', label: '紙の内省', hint: '端末を閉じ、紙に学び・例・限界を書く' },
  { id: 'capsule', label: 'カプセル登録', hint: 'Cue / Action / Boundary と確信度を入力' },
  { id: 'task', label: '未来の課題', hint: '一斉開始。紙で支援なし回答' },
  { id: 'record', label: '結果記録', hint: '成功・部分成功・失敗・欠席・未実施・支援使用' },
  { id: 'review', label: '自己確認', hint: '正解と観点を開示（FR-15-034）' },
]

export const PHASE_ORDER = PHASES.map((p) => p.id)
export const phaseIndex = (id) => Math.max(0, PHASE_ORDER.indexOf(id))

export const EVENT = {
  PHASE_SET: 'session.phase_set',
  TASK_STARTED: 'session.task_started',
  CAPSULE_LOCKED: 'capsule.locked',
  CAPSULE_REVISED: 'capsule.revised',
  PAPER_DONE: 'paper.completed',
  ATTEMPT_RECORDED: 'attempt.recorded',
  ASSIGNMENT_CREATED: 'assignment.created',
  OVERRIDE_CREATED: 'schedule.override_created',
  ACCOMMODATION_SET: 'accommodation.set',
}

/**
 * @param {object[]} events append-only ログ
 * @param {object} session class_sessions.json の1件
 */
export function project(events, session) {
  const state = {
    selfId: SELF_ID,
    phase: session.phase || 'reflect',
    /** 一斉開始の時刻（epoch ms）。タイマーはこの値からの実経過で描く（C11） */
    taskStartedAt: null,
    taskFinished: false,
    /** 本人が今日ロックしたカプセル（複数版）。version 昇順 */
    capsules: [],
    /** assignment_id → Attempt。1 Assignment 1 Attempt（§8.2） */
    attempts: {},
    /** 規則表から作られた新しい Assignment */
    assignments: [],
    /** 紙回答の完了申告（答案本文は持たない。FR-15-033） */
    papersDone: {},
    overrides: [],
    /** 時間延長の合理的配慮（§12） */
    extendedTime: false,
    absentMarks: {},
  }

  for (const e of events) {
    const p = e.payload || {}
    switch (e.type) {
      case EVENT.PHASE_SET:
        state.phase = p.phase
        if (p.phase !== 'task') state.taskFinished = p.phase === 'record' || p.phase === 'review'
        break
      case EVENT.TASK_STARTED:
        state.taskStartedAt = Date.parse(e.at)
        state.taskFinished = false
        break
      case EVENT.CAPSULE_LOCKED:
        // 先勝ち。同じ capsule_id の2回目以降は無視＝初期内容は上書きできない
        if (!state.capsules.some((c) => c.id === p.id)) state.capsules.push(p)
        break
      case EVENT.CAPSULE_REVISED:
        state.capsules.push(p)
        break
      case EVENT.PAPER_DONE:
        state.papersDone[p.assignment_id] = e.at
        break
      case EVENT.ATTEMPT_RECORDED:
        // Assignment につき1件（§8.2）。再実施は新しい Assignment を作る
        if (!state.attempts[p.assignment_id]) state.attempts[p.assignment_id] = p
        break
      case EVENT.ASSIGNMENT_CREATED:
        state.assignments.push(p)
        break
      case EVENT.OVERRIDE_CREATED:
        state.overrides.push(p)
        break
      case EVENT.ACCOMMODATION_SET:
        state.extendedTime = Boolean(p.extended)
        break
      default:
        break
    }
  }
  return state
}

/** 本人が今日ロックした最新版のカプセル（なければ null） */
export function latestSelfCapsule(state) {
  if (state.capsules.length === 0) return null
  return state.capsules.slice().sort((a, b) => a.version - b.version).at(-1)
}

/* ------------------------------------------------------------------ */
/* 入力検証（§8.2）                                                     */
/* ------------------------------------------------------------------ */

/** Cue / Action / Boundary：各5〜200文字。空欄不可 */
export function validateText(value, spec) {
  const text = String(value ?? '')
  const len = Array.from(text.trim()).length
  if (len === 0) return { ok: false, len, error: '空欄のままでは保存できません' }
  if (len < spec.min_length) return { ok: false, len, error: `あと${spec.min_length - len}字必要です（${spec.min_length}〜${spec.max_length}字）` }
  if (len > spec.max_length) return { ok: false, len, error: `${len - spec.max_length}字超えています（${spec.min_length}〜${spec.max_length}字）` }
  return { ok: true, len, error: '' }
}

/** 確信度：整数0〜100（§8.2） */
export function validateConfidence(value) {
  const n = Number(value)
  if (!Number.isInteger(n)) return { ok: false, error: '整数で入力してください' }
  if (n < 0 || n > 100) return { ok: false, error: '0〜100の範囲で入力してください' }
  return { ok: true, error: '' }
}

export function confidenceBand(n) {
  if (n >= 80) return '確信あり'
  if (n >= 60) return 'だいたい自信がある'
  if (n >= 40) return '半々'
  if (n >= 20) return '自信は少ない'
  return 'ほとんど自信がない'
}

/* ------------------------------------------------------------------ */
/* フェーズゲート（C3 / FR-15-031 / 受入基準7）                          */
/* ------------------------------------------------------------------ */

/**
 * 「今このビューを開いてよいか」と「開けない理由」を1か所で決める。
 * サイドナビ・ボトムタブ・本文の3か所が同じ判定を使う。
 */
export function viewGate(viewId, { role, state, todaysAssignment, hasCapsuleToday }) {
  if (role === 'teacher') return { allowed: true, reason: '' }

  const ph = phaseIndex(state.phase)
  const locked = state.capsules.length > 0
  const answered = todaysAssignment
    ? Boolean(state.papersDone[todaysAssignment.id] || state.attempts[todaysAssignment.id])
    : false

  switch (viewId) {
    case 'reflect':
      return { allowed: true, reason: '' }

    case 'capsule':
      if (!hasCapsuleToday)
        return { allowed: false, reason: '今日は新しいカプセルの登録がありません' }
      if (state.phase !== 'capsule' && !locked)
        return { allowed: false, reason: '先生が「カプセル登録」に切り替えると開きます' }
      if (locked)
        return {
          allowed: false,
          reason:
            '保存したカプセルは開けません。未来の課題に解答する前に Cue・Action・Boundary を読み返すと、転移の測定にならないためです（FR-15-031 / 受入基準7）',
        }
      return { allowed: true, reason: '' }

    case 'today':
      if (ph < phaseIndex('task'))
        return { allowed: false, reason: '先生が課題を一斉開始すると開きます' }
      return { allowed: true, reason: '' }

    case 'review':
      if (!answered)
        return { allowed: false, reason: '今日の課題を紙で解き終えると開きます' }
      if (state.phase !== 'review')
        return {
          allowed: false,
          reason: '先生が自己確認を許可すると、正解・観点と自分のカプセルを開けます（FR-15-034）',
        }
      return { allowed: true, reason: '' }

    case 'history':
      return { allowed: true, reason: '' }

    default:
      return { allowed: true, reason: '' }
  }
}

/** 今日の日付（シミュレーション用のオフセットを足したもの） */
export function simulatedToday(session, dayOffset) {
  const base = toDateOnly(session.date)
  if (!dayOffset) return base
  const d = new Date(`${base}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + dayOffset)
  return d.toISOString().slice(0, 10)
}
