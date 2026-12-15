import { useState } from 'react'
import { AlertTriangle, CalendarClock, Download, PlayCircle, ShieldCheck } from 'lucide-react'

import { Head, Metric, BarChart, LevelDonut, StatusTag, EmptyState } from './ui.jsx'
import { PHASES, phaseIndex } from '../lib/session.js'
import {
  LEVEL_LABEL,
  OUTCOMES,
  OUTCOME_LABEL,
  RULES,
  RULES_VERSION,
  FALLBACK_RULE,
  CLASS_LIMITS,
  PUBLISHABLE_TEMPLATES,
  validateTemplate,
  levelOutQueue,
  formatJa,
  toDateOnly,
  addDays,
} from '../lib/schedule.js'
import {
  levelMix,
  weekLoad,
  errorDistribution,
  recurrenceRows,
  supportDependentStudents,
  templateShortage,
  unsupportedSuccessRate,
  calibration,
  MIN_CELL,
  ERROR_LABEL,
  toCsv,
  downloadCsv,
} from '../lib/aggregate.js'
import templatesAll from '@data/task_templates.json'
import targets from '@data/learning_targets.json'

const TARGET_TITLE = Object.fromEntries(targets.map((t) => [t.id, t.title]))

/* ------------------------------------------------------------------ */
/* 教師1：当日の実施（画面要件8 / FR-15-024・025）                      */
/* ------------------------------------------------------------------ */
export function TeacherToday({
  session,
  state,
  today,
  dueToday,
  attemptByAssignment,
  assignments,
  onPhase,
  onStart,
  onAccommodation,
}) {
  const mix = levelMix(dueToday)
  const load = weekLoad(assignments, today)
  const { inClass, carried, minutes } = levelOutQueue(dueToday, today)
  const doneCount = dueToday.filter((a) => attemptByAssignment[a.id]).length
  const cur = phaseIndex(state.phase)

  return (
    <>
      <Head
        eyebrow={`${session.class_id} · 第${session.lesson_no}回 · ${formatJa(today)}`}
        title="今日は、誰に何が出るのか。"
        text="規則表から自動で決まった当日キューです。教師が確認して開始します。順位づけはしません。"
      />
      <div className="grid">
        <Metric n={`${dueToday.length}`} l="当日の割当" d={`授業内 ${inClass.length} 件 / 繰越 ${carried.length} 件`} />
        <Metric n={`${doneCount}`} l="実施済み" d={`未実施 ${dueToday.length - doneCount} 件`} />
        <Metric n={`${minutes}`} l="想定合計（分）" d={`上限 ${CLASS_LIMITS.max_minutes_per_lesson} 分/人`} />
        <Metric n={RULES_VERSION} l="規則表の版" d={`${RULES.length} 行 + 既定値1行`} />

        <div className="card span7">
          <div className="card-head">
            <h2>授業の進行</h2>
            <span className="phase-pill">{PHASES[cur].label}</span>
          </div>
          <ol className="flow">
            {PHASES.map((p, i) => (
              <li key={p.id} className={'flow-step ' + (i === cur ? 'now' : i < cur ? 'done' : '')}>
                <span className="flow-no">{i + 1}</span>
                {p.label}
                <span className="muted"> {p.hint}</span>
                {i === cur && <span className="flow-now-mark">（進行中）</span>}
              </li>
            ))}
          </ol>
          <div className="confirm-actions">
            <button
              type="button"
              className="ghost"
              disabled={cur === 0}
              onClick={() => onPhase(PHASES[cur - 1].id)}
            >
              ひとつ戻す
            </button>
            <button
              type="button"
              className="primary"
              disabled={cur >= PHASES.length - 1}
              onClick={() => onPhase(PHASES[cur + 1].id)}
            >
              次の段階へ：{PHASES[Math.min(cur + 1, PHASES.length - 1)].label}
            </button>
          </div>
          <div className="confirm-actions" style={{ marginTop: 10 }}>
            <button type="button" className="secondary" disabled={Boolean(state.taskStartedAt)} onClick={onStart}>
              <PlayCircle size={16} aria-hidden="true" />
              {state.taskStartedAt ? '課題は開始済み' : `課題を一斉開始（${session.task_window_seconds / 60}分）`}
            </button>
          </div>
          <label className="check-inline" htmlFor="acc-extend">
            <input
              id="acc-extend"
              type="checkbox"
              checked={state.extendedTime}
              onChange={(e) => onAccommodation(e.target.checked)}
            />{' '}
            時間延長の合理的配慮を有効にする（{session.extended_task_window_seconds / 60}分・§12）
          </label>
        </div>

        <div className="card span5">
          <div className="card-head">
            <h2>当日キューの水準</h2>
            <StatusTag tone="ok">実データ集計</StatusTag>
          </div>
          <LevelDonut mix={mix} />
        </div>

        <div className="card span7">
          <div className="card-head">
            <h2>これから5授業日の提示量</h2>
            <span className="pill">上限 {CLASS_LIMITS.max_assignments_per_lesson} 件/回</span>
          </div>
          <BarChart
            caption="授業日ごとの提示件数"
            rows={load.map((d) => ({ ...d, display: `${d.count}` }))}
          />
          <p className="muted">
            棒の数値は件数です（合計時間の目安は各 {load.map((d) => `${d.label} ${d.minutes}分`).join(' / ')}）。
          </p>
        </div>

        <div className="card span5">
          <div className="card-head">
            <h2>繰越</h2>
            <span className="pill">FR-15-025</span>
          </div>
          {carried.length === 0 ? (
            <EmptyState>上限内に収まっています。</EmptyState>
          ) : (
            <div className="table-scroll">
              <table className="table">
                <caption className="visually-hidden">上限超過のため翌授業日へ繰り下げた課題</caption>
                <thead>
                  <tr>
                    <th scope="col">課題</th>
                    <th scope="col">優先度</th>
                    <th scope="col">繰越先</th>
                  </tr>
                </thead>
                <tbody>
                  {carried.map((a) => (
                    <tr key={a.id}>
                      <th scope="row">{a.id}</th>
                      <td>{a.priority}</td>
                      <td>{formatJa(a.carried_to)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="notice">
            <ShieldCheck size={15} aria-hidden="true" /> 繰越の判断は期限・優先度・所要時間だけで決めています。生徒の能力推定は使いません。
          </div>
        </div>
      </div>
    </>
  )
}

/* ------------------------------------------------------------------ */
/* 教師2：結果記録と日程変更（FR-15-021 / 023 / 041）                   */
/* ------------------------------------------------------------------ */
export function TeacherRoster({ dueToday, attemptByAssignment, studentById, today, onRecord, onOverride }) {
  const [sel, setSel] = useState({})
  const [reason, setReason] = useState('')
  const set = (id, patch) => setSel((s) => ({ ...s, [id]: { outcome: '', support: false, ...s[id], ...patch } }))

  return (
    <>
      <Head
        eyebrow="RECORD"
        title="欠席は、失敗ではない。"
        text="成功・部分成功・失敗・欠席・未実施・支援使用を分けて記録します。欠席と未実施は次の授業日に同じ課題へ繰り越します。"
      />
      <div className="grid">
        <div className="card span12">
          <div className="card-head">
            <h2>当日の名簿（{dueToday.length} 件）</h2>
            <span className="pill">仮名で表示（§13）</span>
          </div>
          {dueToday.length === 0 ? (
            <EmptyState>期限が到来している課題はありません。</EmptyState>
          ) : (
            <div className="table-scroll">
              <table className="table">
                <caption className="visually-hidden">当日の課題と結果記録</caption>
                <thead>
                  <tr>
                    <th scope="col">生徒</th>
                    <th scope="col">水準</th>
                    <th scope="col">課題</th>
                    <th scope="col">期限</th>
                    <th scope="col">結果</th>
                    <th scope="col">記録</th>
                  </tr>
                </thead>
                <tbody>
                  {dueToday.map((a) => {
                    const at = attemptByAssignment[a.id]
                    const cur = sel[a.id] || { outcome: '', support: false }
                    return (
                      <tr key={a.id}>
                        <th scope="row">{studentById[a.student_id]?.pseudonym_id || a.student_id}</th>
                        <td>{LEVEL_LABEL[a.transfer_level]}</td>
                        <td>{a.task_template_id}</td>
                        <td>
                          {formatJa(a.due_at)}
                          {a.overridden && <span className="pill"> 変更済</span>}
                        </td>
                        <td>
                          {at ? (
                            <>
                              {OUTCOME_LABEL[at.outcome]}
                              {at.support_used ? '（支援あり）' : ''}
                            </>
                          ) : (
                            <div className="choice-row">
                              <select
                                aria-label={`${studentById[a.student_id]?.pseudonym_id || a.student_id} の結果`}
                                value={cur.outcome}
                                onChange={(e) => set(a.id, { outcome: e.target.value })}
                              >
                                <option value="">未記録</option>
                                {OUTCOMES.map((o) => (
                                  <option key={o.id} value={o.id}>
                                    {o.label}
                                  </option>
                                ))}
                              </select>
                              <label className="check-inline">
                                <input
                                  type="checkbox"
                                  checked={cur.support}
                                  onChange={(e) => set(a.id, { support: e.target.checked })}
                                />{' '}
                                支援使用
                              </label>
                            </div>
                          )}
                        </td>
                        <td>
                          {at ? (
                            <StatusTag tone="ok">記録済み</StatusTag>
                          ) : (
                            <div className="choice-row">
                              <button
                                type="button"
                                className="ghost"
                                disabled={!cur.outcome}
                                onClick={() => onRecord(a, cur.outcome, cur.support)}
                              >
                                確定
                              </button>
                              <button
                                type="button"
                                className="ghost"
                                onClick={() =>
                                  onOverride(a, addDays(toDateOnly(a.due_at), 2), reason || '教師判断による日程変更')
                                }
                              >
                                <CalendarClock size={14} aria-hidden="true" /> 2日延期
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
          <div className="field" style={{ maxWidth: 480 }}>
            <label htmlFor="ovr-reason">日程変更の理由（記録に残ります）</label>
            <input
              id="ovr-reason"
              value={reason}
              placeholder="例：学校行事のため授業時間を確保できない"
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          <div className="notice">
            欠席・未実施は成績上の失敗に数えません。次の授業日（{formatJa(today)} 以降）に同じ課題を出し直します（FR-15-023）。
          </div>
        </div>
      </div>
    </>
  )
}

/* ------------------------------------------------------------------ */
/* 教師3：定着と誤り（FR-15-044 / 045 / §12 匿名化）                    */
/* ------------------------------------------------------------------ */
export function TeacherProgress({ attempts, studentById }) {
  const rate = unsupportedSuccessRate(attempts)
  const bands = calibration(attempts)
  const errs = errorDistribution(attempts)
  const rec = recurrenceRows(attempts)
  const dep = supportDependentStudents(attempts)

  const exportRows = () => {
    const text = toCsv(attempts, [
      { label: 'assignment_id', value: (a) => a.assignment_id },
      { label: 'pseudonym', value: (a) => studentById[a.student_id]?.pseudonym_id || '' },
      { label: 'outcome', value: (a) => a.outcome },
      { label: 'support_used', value: (a) => (a.support_used ? 1 : 0) },
      { label: 'error_category', value: (a) => a.error_category || '' },
      { label: 'confidence', value: (a) => a.confidence },
      { label: 'recorded_at', value: (a) => a.recorded_at },
    ])
    downloadCsv('fsc_attempts.csv', text)
  }

  return (
    <>
      <Head
        eyebrow="TRANSFER, NOT SCORES"
        title="直後の点ではなく、あとで自力で出せたか。"
        text="支援なしでの成功だけを転移の指標にします。5人未満のセルは実数を出しません。"
        actions={
          <button type="button" className="ghost" onClick={exportRows}>
            <Download size={15} aria-hidden="true" /> CSVで書き出す
          </button>
        }
      />
      <div className="grid">
        <Metric n={`${rate.pct}%`} l="支援なし成功率" d={`${rate.ok} / ${rate.n} 件`} hint="同じ課題の反復は含めない" />
        <Metric n={`${rec.length}`} l="再発（同カテゴリ2回以上）" d="boundary を早める目安" />
        <Metric n={`${dep.length}`} l="支援依存の疑い" d="支援ありの成功が2回以上" />
        <Metric n={`${errs.filter((e) => e.suppressed).length}`} l="非表示セル" d={`${MIN_CELL}人未満`} />

        <div className="card span7">
          <div className="card-head">
            <h2>つまずきの種類</h2>
            <span className="pill">人数（延べ回数ではない）</span>
          </div>
          <BarChart caption="つまずきの種類ごとの人数" rows={errs} unit="人" />
        </div>

        <div className="card span5">
          <div className="card-head">
            <h2>確信度と結果のずれ</h2>
            <span className="pill">§16</span>
          </div>
          <div className="table-scroll">
            <table className="table">
              <caption className="visually-hidden">確信度の帯ごとの支援なし成功率</caption>
              <thead>
                <tr>
                  <th scope="col">確信度</th>
                  <th scope="col">件数</th>
                  <th scope="col">支援なし成功</th>
                </tr>
              </thead>
              <tbody>
                {bands.map((b) => (
                  <tr key={b.id}>
                    <th scope="row">{b.label}</th>
                    <td>{b.suppressed ? `${MIN_CELL}件未満` : b.n}</td>
                    <td>{b.suppressed ? '非表示' : `${b.pct}%（${b.ok}件）`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted">高い確信で失敗が続く帯があれば、Boundary の書き方を全体で見直します。</p>
        </div>

        <div className="card span6">
          <div className="card-head">
            <h2>再発している誤り</h2>
            <span className="pill">{rec.length} 件</span>
          </div>
          {rec.length === 0 ? (
            <EmptyState>同じカテゴリの再発はありません。</EmptyState>
          ) : (
            <div className="table-scroll">
              <table className="table">
                <caption className="visually-hidden">同一カテゴリで2回以上つまずいた記録</caption>
                <thead>
                  <tr>
                    <th scope="col">生徒</th>
                    <th scope="col">種類</th>
                    <th scope="col">回数</th>
                  </tr>
                </thead>
                <tbody>
                  {rec.slice(0, 12).map((r) => (
                    <tr key={`${r.student_id}-${r.error_category}`}>
                      <th scope="row">{studentById[r.student_id]?.pseudonym_id || r.student_id}</th>
                      <td>{ERROR_LABEL[r.error_category]}</td>
                      <td>{r.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card span6">
          <div className="card-head">
            <h2>支援に頼っている記録</h2>
            <span className="pill">{dep.length} 名</span>
          </div>
          {dep.length === 0 ? (
            <EmptyState>該当はありません。</EmptyState>
          ) : (
            <div className="table-scroll">
              <table className="table">
                <caption className="visually-hidden">支援ありの実施が2回以上ある生徒</caption>
                <thead>
                  <tr>
                    <th scope="col">生徒</th>
                    <th scope="col">支援ありの回数</th>
                  </tr>
                </thead>
                <tbody>
                  {dep.slice(0, 12).map((d) => (
                    <tr key={d.student_id}>
                      <th scope="row">{studentById[d.student_id]?.pseudonym_id || d.student_id}</th>
                      <td>{d.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="notice">
            支援を使った成功は失敗ではありません。3日後に同じ水準の別問題を出して、自力でできるかを見ます。
          </div>
        </div>
      </div>
    </>
  )
}

/* ------------------------------------------------------------------ */
/* 教師4：課題バンクと規則表（FR-15-012〜015 / 受入基準5・6・10）       */
/* ------------------------------------------------------------------ */
export function TeacherBank({ assignments }) {
  const shortage = templateShortage(assignments)
  const rejected = templatesAll
    .map((t) => ({ t, errors: validateTemplate(t) }))
    .filter((r) => r.errors.length > 0)

  const counts = {}
  PUBLISHABLE_TEMPLATES.forEach((t) => {
    const k = `${t.target_id}|${t.transfer_level}`
    counts[k] = (counts[k] || 0) + 1
  })

  return (
    <>
      <Head
        eyebrow="TASK BANK"
        title="足りないときは、AIではなく人に知らせる。"
        text="公開できる課題が足りない組み合わせを教師へ通知します。自動生成で埋めることはしません（FR-15-015）。"
      />
      <div className="grid">
        <div className="card span7">
          <div className="card-head">
            <h2>学習目標 × 転移水準ごとの在庫</h2>
            <span className="pill">公開可 {PUBLISHABLE_TEMPLATES.length} 件 / 全 {templatesAll.length} 件</span>
          </div>
          <div className="table-scroll">
            <table className="table">
              <caption className="visually-hidden">公開できる課題の在庫</caption>
              <thead>
                <tr>
                  <th scope="col">学習目標</th>
                  <th scope="col">near</th>
                  <th scope="col">far</th>
                  <th scope="col">boundary</th>
                </tr>
              </thead>
              <tbody>
                {targets.map((t) => (
                  <tr key={t.id}>
                    <th scope="row">{t.title}</th>
                    {['near', 'far', 'boundary'].map((lv) => {
                      const n = counts[`${t.id}|${lv}`] || 0
                      return (
                        <td key={lv}>
                          {n} 件{n < 3 && <span className="status"> 不足</span>}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {shortage.length > 0 && (
            <div className="notice">
              <AlertTriangle size={15} aria-hidden="true" /> 補充が必要：
              {shortage.map((s) => `${TARGET_TITLE[s.target_id]}／${s.transfer_level}（在庫${s.pool}）`).join('、')}
            </div>
          )}
        </div>

        <div className="card span5">
          <div className="card-head">
            <h2>公開できない課題</h2>
            <span className="pill">{rejected.length} 件</span>
          </div>
          {rejected.length === 0 ? (
            <EmptyState>検証に引っかかった課題はありません。</EmptyState>
          ) : (
            <div className="list">
              {rejected.map(({ t, errors }) => (
                <div className="row" key={t.id}>
                  <div>
                    <div className="row-title">
                      {t.id}（{TARGET_TITLE[t.target_id]}／{t.transfer_level}）
                    </div>
                    <div className="row-sub">{errors.join(' ／ ')}</div>
                  </div>
                  <StatusTag tone="bad">非公開</StatusTag>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card span12">
          <div className="card-head">
            <h2>スケジュール規則表（版 {RULES_VERSION}）</h2>
            <span className="pill">同版・同入力＝同出力</span>
          </div>
          <div className="table-scroll">
            <table className="table">
              <caption className="visually-hidden">スケジュール規則表</caption>
              <thead>
                <tr>
                  <th scope="col">行</th>
                  <th scope="col">現在の水準</th>
                  <th scope="col">結果</th>
                  <th scope="col">支援</th>
                  <th scope="col">次回まで</th>
                  <th scope="col">次の水準</th>
                  <th scope="col">課題の選び方</th>
                </tr>
              </thead>
              <tbody>
                {RULES.map((r) => (
                  <tr key={r.id}>
                    <th scope="row">{r.row}</th>
                    <td>{r.current_stage === 'any' ? 'すべて' : r.current_stage}</td>
                    <td>{r.outcome === null ? '—' : [].concat(r.outcome).map((o) => OUTCOME_LABEL[o] || o).join(' / ')}</td>
                    <td>{r.support_used === null ? '—' : r.support_used ? '使った' : '使わない'}</td>
                    <td>
                      {r.next_interval_kind === 'next_lesson_day' ? '次の授業日' : `${r.next_interval_days}日後`}
                    </td>
                    <td>{r.next_transfer_level === 'same' ? '同じ水準' : r.next_transfer_level}</td>
                    <td>{r.task_selection}</td>
                  </tr>
                ))}
                <tr>
                  <th scope="row">既定</th>
                  <td colSpan={6}>{FALLBACK_RULE.label_ja}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="muted">
            日付・水準・優先度はこの表だけから決まります。生徒の能力推定や、直近の点数は使いません。
          </p>
        </div>
      </div>
    </>
  )
}
