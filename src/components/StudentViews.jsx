import { useMemo, useState } from 'react'
import { BookOpenCheck, CalendarClock, Eye, NotebookPen, Save } from 'lucide-react'

import { Head, EmptyState, LevelTag, StatusTag, ConfidenceInput } from './ui.jsx'
import { confidenceBand, validateText } from '../lib/session.js'
import { OUTCOME_LABEL, formatJa, completionState, LEVEL_LABEL } from '../lib/schedule.js'
import { ERROR_LABEL, ERROR_CATEGORIES } from '../lib/aggregate.js'
import cabExamples from '@data/cue_action_boundary_examples.json'

const SPEC = Object.fromEntries(cabExamples.map((c) => [c.field, c]))
const FIELDS = ['cue', 'action', 'boundary']

/* ------------------------------------------------------------------ */
/* 画面要件3：紙の内省（端末に本文を入力させない）                      */
/* ------------------------------------------------------------------ */
export function ReflectView({ target, session, phaseLabel }) {
  if (!target) {
    return (
      <>
        <Head eyebrow="PAPER FIRST" title="今日の新しい学習目標はありません。" text="履歴の画面から、これまでのカプセルと予定を見られます。" />
        <EmptyState>登録待ちの学習目標がありません。</EmptyState>
      </>
    )
  }
  return (
    <>
      <Head
        eyebrow={`PAPER FIRST · ${session.class_id} 第${session.lesson_no}回`}
        title="端末を閉じて、まず紙に書く。"
        text="この画面には今日の学習目標と、紙に書く3つの見出ししかありません。答案の本文を端末に入れることはありません。"
      />
      <div className="grid">
        <div className="card span8">
          <div className="card-head">
            <h2>{target.title}</h2>
            <span className="pill">{target.unit}</span>
          </div>
          <p>{target.description}</p>
          <h3 className="big-label" style={{ marginTop: 20 }}>今日の授業で解いた問題</h3>
          <p className="prompt-en">{target.source_item.prompt}</p>
          <h3 className="big-label" style={{ marginTop: 20 }}>紙に書く3つ</h3>
          <ol className="answer-list">
            <li>今日わかったこと（1〜2文）</li>
            <li>自分で作った例（1つ）</li>
            <li>この考え方が当てはまらない場面（1つ）</li>
          </ol>
          <div className="notice">
            <NotebookPen size={15} aria-hidden="true" /> 端末に入力するのは、このあとの Cue・Action・Boundary の3つだけです。
          </div>
        </div>
        <div className="card span4">
          <div className="card-head">
            <h2>いまの進行</h2>
            <span className="phase-pill">{phaseLabel}</span>
          </div>
          <p className="muted">
            先生が「カプセル登録」に切り替えると、入力画面が開きます。紙が終わるまでは開きません。
          </p>
          <ul className="gate-notes plain">
            <li>カプセル登録は約{session.capsule_window_minutes}分</li>
            <li>3日後・14日後・30日後に、別の問題が短く出ます</li>
            <li>結果は成績ではなく、次にいつ出すかを決めるために使います</li>
          </ul>
        </div>
      </div>
    </>
  )
}

/* ------------------------------------------------------------------ */
/* 画面要件6：自己確認（FR-15-034）                                     */
/* 解答が終わってはじめて、正解・観点・自分のカプセルを開示する。       */
/* ------------------------------------------------------------------ */
export function ReviewView({ assignment, template, capsule, attempt, onRevise, say }) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(null)
  const [confidence, setConfidence] = useState(capsule ? capsule.confidence : 50)

  const checks = useMemo(() => {
    if (!draft) return {}
    return Object.fromEntries(FIELDS.map((f) => [f, validateText(draft[f], SPEC[f])]))
  }, [draft])
  const allOk = draft ? FIELDS.every((f) => checks[f].ok) : false

  if (!assignment || !template) {
    return (
      <>
        <Head eyebrow="SELF CHECK" title="確認できる課題がありません。" text="今日の課題を解き終えると開きます。" />
        <EmptyState>解答済みの課題がありません。</EmptyState>
      </>
    )
  }

  const cat = attempt?.error_category ? ERROR_CATEGORIES.find((c) => c.id === attempt.error_category) : null

  return (
    <>
      <Head
        eyebrow="SELF CHECK · FR-15-034"
        title="解き終わってから、答え合わせと自分のメモへ。"
        text="ここではじめて、正解の考え方・採点の観点・自分が書いた Cue・Action・Boundary を開きます。"
      />
      <div className="grid">
        <div className="card span7">
          <div className="card-head">
            <h2>今回の問題</h2>
            <LevelTag level={assignment.transfer_level} />
          </div>
          <p className="prompt-en">{template.prompt}</p>
          <h3 className="big-label" style={{ marginTop: 18 }}>考え方（正解そのものではなく、判断の筋道）</h3>
          <p>{template.answer_key}</p>
          <h3 className="big-label" style={{ marginTop: 18 }}>採点の観点</h3>
          <ul className="answer-list">
            {template.rubric.map((r) => (
              <li key={r.criterion}>
                {r.criterion}
                <span className="muted">（重み {r.weight}）</span>
              </li>
            ))}
          </ul>
          {cat && (
            <div className="confirm-box" style={{ marginTop: 16 }}>
              <b>{cat.label_ja}</b>
              <p className="muted">{cat.description}</p>
              <p className="muted">例：{cat.example_ja}</p>
            </div>
          )}
        </div>

        <div className="card span5">
          <div className="card-head">
            <h2>あなたが未来の自分へ渡したメモ</h2>
            <StatusTag tone="ok">解答後に開示</StatusTag>
          </div>
          {!capsule ? (
            <EmptyState>この課題に紐づくカプセルが見つかりません。</EmptyState>
          ) : !open ? (
            <>
              <p className="muted">
                いま開くと、次回の解答には影響しません（この課題はもう解き終えています）。
              </p>
              <button type="button" className="primary full" onClick={() => setOpen(true)}>
                <Eye size={16} aria-hidden="true" /> カプセルを開く
              </button>
            </>
          ) : (
            <>
              <div className="list">
                {FIELDS.map((f) => (
                  <div className="row" key={f}>
                    <b>{SPEC[f].label_ja}</b>
                    <span>{capsule[f]}</span>
                  </div>
                ))}
                <div className="row">
                  <b>登録時の確信度</b>
                  <span>
                    {capsule.confidence} / 100（{confidenceBand(capsule.confidence)}）
                  </span>
                </div>
                {attempt && (
                  <div className="row">
                    <b>今回の結果</b>
                    <span>
                      {OUTCOME_LABEL[attempt.outcome]}
                      {attempt.support_used ? '（支援あり）' : '（支援なし）'}
                      {attempt.error_category ? ` ／ ${ERROR_LABEL[attempt.error_category]}` : ''}
                    </span>
                  </div>
                )}
              </div>

              {attempt && typeof attempt.confidence === 'number' && (
                <p className="muted" style={{ marginTop: 12 }}>
                  登録時 {capsule.confidence} → 解答時 {attempt.confidence}。
                  差が大きいときは、Cue が働かなかったのか、Action が思い出せなかったのかを分けて考えます。
                </p>
              )}

              {!draft ? (
                <button
                  type="button"
                  className="ghost"
                  style={{ marginTop: 14 }}
                  onClick={() =>
                    setDraft({ cue: capsule.cue, action: capsule.action, boundary: capsule.boundary })
                  }
                >
                  <NotebookPen size={15} aria-hidden="true" /> 書き直す（新しい版として残ります）
                </button>
              ) : (
                <>
                  {FIELDS.map((f) => (
                    <div className="field" key={f}>
                      <label htmlFor={`rev-${f}`}>{SPEC[f].label_ja}</label>
                      <textarea
                        id={`rev-${f}`}
                        rows={2}
                        value={draft[f]}
                        aria-invalid={!checks[f].ok}
                        onChange={(e) => setDraft((d) => ({ ...d, [f]: e.target.value }))}
                      />
                      <div className="row-sub">
                        {checks[f].len} / {SPEC[f].max_length} 字{!checks[f].ok && ` · ${checks[f].error}`}
                      </div>
                    </div>
                  ))}
                  <ConfidenceInput
                    id="rev-confidence"
                    label={`いまの確信度（0〜100の整数）：${confidenceBand(confidence)}`}
                    value={confidence}
                    onChange={setConfidence}
                  />
                  <button
                    type="button"
                    className="primary full"
                    disabled={!allOk}
                    onClick={() => {
                      onRevise({
                        ...capsule,
                        cue: draft.cue.trim(),
                        action: draft.action.trim(),
                        boundary: draft.boundary.trim(),
                        confidence,
                        version: (capsule.version || 1) + 1,
                        revision_of: capsule.id,
                        locked_at: new Date().toISOString(),
                      })
                      setDraft(null)
                      say('新しい版として保存しました。前の版は履歴に残ります')
                    }}
                  >
                    <Save size={16} aria-hidden="true" /> 新しい版として保存
                  </button>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </>
  )
}

/* ------------------------------------------------------------------ */
/* 画面要件9：自分の履歴（順位・連続日数は出さない）                    */
/* ------------------------------------------------------------------ */
export function HistoryView({ rows, capsules, today, dayOffset, setDayOffset }) {
  const done = rows.filter((r) => r.attempt)
  const upcoming = rows.filter((r) => !r.attempt)

  return (
    <>
      <Head
        eyebrow="MY RECORD"
        title="いつ・どの水準で・どうだったか。"
        text="点数や順位、連続日数は出しません。次にいつ出るかを自分で見通すための記録です。"
      />
      <div className="grid">
        <div className="card span12">
          <div className="card-head">
            <h2>デモ用の日付送り</h2>
            <span className="pill">
              <CalendarClock size={13} aria-hidden="true" /> 表示上の今日 {formatJa(today)}
            </span>
          </div>
          <div className="range-row">
            <input
              id="day-offset"
              type="range"
              min="0"
              max="60"
              step="1"
              value={dayOffset}
              aria-label="今日の日付を進める（デモ用・日数）"
              aria-valuetext={`${dayOffset} 日後`}
              onChange={(e) => setDayOffset(Number(e.target.value))}
            />
            <output htmlFor="day-offset">+{dayOffset}日</output>
          </div>
          <p className="muted">実運用では実際の日付を使います。期限到来の挙動を確認するための操作です。</p>
        </div>

        {capsules.map((c) => {
          const st = completionState(
            rows.filter((r) => r.attempt && r.assignment.capsule_id === c.id).map((r) => ({
              ...r.attempt,
              transfer_level: r.assignment.transfer_level,
            })),
          )
          return (
            <div className="card span6" key={`${c.id}-${c.version}`}>
              <div className="card-head">
                <h2>{c.target_title || c.target_id}</h2>
                <span className="pill">第{c.version}版</span>
              </div>
              <div className="list">
                {FIELDS.map((f) => (
                  <div className="row" key={f}>
                    <b>{SPEC[f].label_ja}</b>
                    <span>{c[f]}</span>
                  </div>
                ))}
              </div>
              <p className="muted" style={{ marginTop: 10 }}>
                支援なしの成功 {st.unsupported_successes} / {st.required} 回、
                通過した水準 {st.levels_done.join('・') || 'なし'}。
                {st.completed ? '　この目標は完了の条件を満たしました。' : '　1回の成功では完了になりません（FR-15-043）。'}
              </p>
            </div>
          )
        })}

        <div className="card span12">
          <div className="card-head">
            <h2>これからの予定</h2>
            <span className="pill">{upcoming.length} 件</span>
          </div>
          {upcoming.length === 0 ? (
            <EmptyState>予定されている課題はありません。</EmptyState>
          ) : (
            <div className="table-scroll">
              <table className="table">
                <caption className="visually-hidden">今後の課題の予定</caption>
                <thead>
                  <tr>
                    <th scope="col">期限</th>
                    <th scope="col">水準</th>
                    <th scope="col">課題</th>
                    <th scope="col">状態</th>
                  </tr>
                </thead>
                <tbody>
                  {upcoming.map((r) => (
                    <tr key={r.assignment.id}>
                      <th scope="row">{formatJa(r.assignment.due_at)}</th>
                      <td>{LEVEL_LABEL[r.assignment.transfer_level]}</td>
                      <td>{r.assignment.task_template_id}</td>
                      <td>
                        {r.assignment.overridden ? '先生が日程を変更' : '予定どおり'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card span12">
          <div className="card-head">
            <h2>これまでの記録</h2>
            <span className="pill">{done.length} 件</span>
          </div>
          {done.length === 0 ? (
            <EmptyState>まだ記録がありません。</EmptyState>
          ) : (
            <div className="table-scroll">
              <table className="table">
                <caption className="visually-hidden">実施済みの課題と結果</caption>
                <thead>
                  <tr>
                    <th scope="col">実施日</th>
                    <th scope="col">水準</th>
                    <th scope="col">結果</th>
                    <th scope="col">支援</th>
                    <th scope="col">つまずき</th>
                    <th scope="col">確信度</th>
                  </tr>
                </thead>
                <tbody>
                  {done.map((r) => (
                    <tr key={r.assignment.id}>
                      <th scope="row">{formatJa(r.attempt.completed_at || r.assignment.due_at)}</th>
                      <td>{LEVEL_LABEL[r.assignment.transfer_level]}</td>
                      <td>{OUTCOME_LABEL[r.attempt.outcome]}</td>
                      <td>{r.attempt.support_used ? '使った' : '使わない'}</td>
                      <td>{r.attempt.error_category ? ERROR_LABEL[r.attempt.error_category] : '—'}</td>
                      <td>{typeof r.attempt.confidence === 'number' ? r.attempt.confidence : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="notice">
            <BookOpenCheck size={15} aria-hidden="true" /> できなかった記録は、次の課題を近づけるためだけに使います。
          </div>
        </div>
      </div>
    </>
  )
}
