import { useState } from 'react'
import { FilePenLine, ShieldCheck, TimerReset } from 'lucide-react'

import { Head, EmptyState, LevelTag, ConfidenceInput } from './ui.jsx'
import { formatClock, remaining, useElapsedSeconds } from '../lib/useElapsed.js'
import { ERROR_CATEGORIES } from '../lib/aggregate.js'
import { OUTCOMES, formatJa } from '../lib/schedule.js'

/** 生徒が自分で記録できる結果。欠席は教師が記録する（FR-15-021 / FR-15-041） */
const SELF_OUTCOMES = OUTCOMES.filter((o) => o.id !== 'absent')

/**
 * 今日の課題（画面要件5 / FR-15-030〜034）。
 * 表示するのは課題番号・問題文・紙で回答する指示・制限時間だけ。
 * カプセル本文、正解、採点キー、ヒント、検索リンク、AI入力欄は置かない（FR-15-031 / 受入基準7）。
 */
export default function StudentTask({
  assignment,
  template,
  startedAt,
  totalSeconds,
  extendedTime,
  paperDoneAt,
  attempt,
  today,
  nextPreview,
  onPaperDone,
  onSelfRecord,
  say,
}) {
  const [outcome, setOutcome] = useState('')
  const [supportUsed, setSupportUsed] = useState(false)
  const [errorCategory, setErrorCategory] = useState('')
  const [confidence, setConfidence] = useState(50)

  const elapsed = useElapsedSeconds(startedAt)
  const left = remaining(totalSeconds, elapsed)

  if (!assignment || !template) {
    return (
      <>
        <Head eyebrow="TODAY" title="今日の再課題はありません。" text="次の予定は履歴の画面で確認できます。" />
        <EmptyState>期限が到来している課題はありません。</EmptyState>
      </>
    )
  }

  const needsCategory = outcome === 'fail' || outcome === 'partial'
  const canSubmit = outcome !== '' && (!needsCategory || errorCategory !== '')

  return (
    <>
      <Head
        eyebrow={`FUTURE TASK · ${assignment.transfer_level.toUpperCase()}`}
        title="過去のメモなしで、紙に解く。"
        text="Cue・Action・Boundary、正解、AI、検索リンクは、解答が終わるまで表示しません。"
      />
      <div className="grid">
        <div className="card span8">
          <div className="card-head">
            <span className="pill">
              TASK {template.id} · {assignment.id}
            </span>
            <LevelTag level={assignment.transfer_level} />
          </div>
          <h2 style={{ fontSize: 24, margin: '18px 0', lineHeight: 1.6 }}>{template.prompt}</h2>
          <div className="notice">
            <ShieldCheck size={15} aria-hidden="true" /> 紙に書いて答えます。端末には答案の本文を入力しません（FR-15-033）。
          </div>
          <p className="muted" style={{ marginTop: 12 }}>
            期限 {formatJa(assignment.due_at)}
            {assignment.overridden && ' ・教師が日程を変更しています'}
            {' ／ '}
            めやす {template.estimated_minutes}分
          </p>
        </div>

        <div className="card span4">
          <div className="card-head">
            <h2>のこり時間</h2>
            {extendedTime && <span className="status neutral">時間延長</span>}
          </div>
          <div className="big-number" style={{ fontSize: 42 }} role="timer" aria-live="off">
            {startedAt ? formatClock(left) : formatClock(totalSeconds)}
          </div>
          <p className="muted">
            {startedAt
              ? `経過 ${formatClock(elapsed)} / 全体 ${formatClock(totalSeconds)}`
              : '先生が一斉開始すると動き出します'}
            <br />
            残り時間は数字でも読み上げられます（§12）。
          </p>
          {left === 0 && startedAt && (
            <div className="notice" style={{ marginTop: 10 }}>
              <TimerReset size={15} aria-hidden="true" /> 時間になりました。書けたところまでで結果を記録します。
            </div>
          )}
          {!paperDoneAt && (
            <button
              type="button"
              className="primary full"
              onClick={() => {
                onPaperDone(assignment)
                say('紙回答の完了を記録しました。つづけて結果を入力できます')
              }}
            >
              <FilePenLine size={16} aria-hidden="true" /> 紙で回答できた
            </button>
          )}
        </div>

        {paperDoneAt && !attempt && (
          <div className="card span12">
            <div className="card-head">
              <h2>結果を記録する</h2>
              <span className="status neutral">自己記録（教師確認は別）</span>
            </div>
            <p className="muted">
              答案の本文は入力しません。できたかどうかと、支援を使ったかどうかだけを記録します（FR-15-040 / FR-15-041）。
            </p>

            <fieldset style={{ border: 0, padding: 0, margin: '14px 0 0' }}>
              <legend className="big-label">結果</legend>
              <div className="choice-row">
                {SELF_OUTCOMES.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    className={'chip' + (outcome === o.id ? ' on' : '')}
                    aria-pressed={outcome === o.id}
                    onClick={() => setOutcome(o.id)}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </fieldset>

            <div className="field" style={{ marginTop: 14 }}>
              <label htmlFor="support-used">
                <input
                  id="support-used"
                  type="checkbox"
                  checked={supportUsed}
                  onChange={(e) => setSupportUsed(e.target.checked)}
                />{' '}
                ノート・辞書・友達などの支援を使った
              </label>
              <p className="muted">支援を使った場合は失敗扱いにせず、3日後に同じ水準の別問題が出ます。</p>
            </div>

            {needsCategory && (
              <div className="field">
                <label htmlFor="error-cat">つまずいた種類</label>
                <select
                  id="error-cat"
                  value={errorCategory}
                  onChange={(e) => setErrorCategory(e.target.value)}
                >
                  <option value="">選んでください</option>
                  {ERROR_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label_ja} — {c.description}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <ConfidenceInput
              id="attempt-confidence"
              label="解いているときの確信度（0〜100の整数）"
              value={confidence}
              onChange={setConfidence}
            />

            <button
              type="button"
              className="primary full"
              disabled={!canSubmit}
              onClick={() => {
                onSelfRecord({
                  assignment,
                  outcome,
                  support_used: supportUsed,
                  error_category: needsCategory ? errorCategory : null,
                  confidence,
                })
                say('結果を記録しました。次回の予定が規則表から決まりました')
              }}
            >
              結果を確定する
            </button>
            {!canSubmit && (
              <p className="muted">結果（と、うまくいかなかった場合は種類）を選ぶと確定できます。</p>
            )}
          </div>
        )}

        {attempt && (
          <div className="card span12">
            <div className="card-head">
              <h2>次回の予定</h2>
              <span className="status ok">規則版 {nextPreview?.rules_version}</span>
            </div>
            <div className="list">
              <div className="row">
                <b>今回の結果</b>
                <span>
                  {OUTCOMES.find((o) => o.id === attempt.outcome)?.label}
                  {attempt.support_used ? '（支援あり）' : '（支援なし）'}
                </span>
              </div>
              <div className="row">
                <b>適用した規則</b>
                <span>
                  {nextPreview?.rule_id} · {nextPreview?.rule_label}
                </span>
              </div>
              <div className="row">
                <b>次回</b>
                <span>
                  {nextPreview ? `${formatJa(nextPreview.due_at)}（${nextPreview.transfer_level}）` : '—'}
                </span>
              </div>
            </div>
            <p className="muted" style={{ marginTop: 12 }}>
              うまくいかなかったときは、日程が近づくだけです。順位や連続日数は表示しません（§12）。
            </p>
          </div>
        )}
      </div>
    </>
  )
}
