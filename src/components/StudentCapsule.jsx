import { useMemo, useState } from 'react'
import { CheckCircle2, Lightbulb, Lock, Undo2 } from 'lucide-react'

import cabExamples from '@data/cue_action_boundary_examples.json'
import { Head, ConfidenceInput } from './ui.jsx'
import { confidenceBand, validateConfidence, validateText } from '../lib/session.js'
import { computeNext, formatJa } from '../lib/schedule.js'

const SPEC = Object.fromEntries(cabExamples.map((c) => [c.field, c]))
const FIELDS = ['cue', 'action', 'boundary']

/**
 * カプセル登録（画面要件4 / FR-15-001〜005）。
 *
 * 元実装は3つの入力欄が `placeholder` だけで `value`/`onChange` を持たず、
 * 何を書いても確認画面が固定文字列を出していた。ここではすべて制御コンポーネントにし、
 * 確認画面は入力された state をそのまま映す。
 */
export default function StudentCapsule({ target, capsuleId, today, onLock, say }) {
  const [draft, setDraft] = useState({ cue: '', action: '', boundary: '' })
  const [confidence, setConfidence] = useState(50)
  const [step, setStep] = useState('input')
  const [openExample, setOpenExample] = useState('')

  const checks = useMemo(
    () => Object.fromEntries(FIELDS.map((f) => [f, validateText(draft[f], SPEC[f])])),
    [draft],
  )
  const confCheck = validateConfidence(confidence)
  const allOk = FIELDS.every((f) => checks[f].ok) && confCheck.ok

  /** 受入基準2：承認と同時に、規則表の1行目（登録直後 → 3日後 near）で最初の課題が決まる */
  const next = useMemo(
    () =>
      computeNext({
        stage: 'registered',
        outcome: null,
        supportUsed: false,
        baseDate: today,
        targetId: target.id,
        usedTemplateIds: [],
        capsuleId,
        sequence: 1,
      }),
    [today, target.id, capsuleId],
  )

  if (step === 'confirm') {
    return (
      <>
        <Head
          eyebrow="CAPSULE PREVIEW"
          title="この内容で、未来の自分へ渡します。"
          text="保存すると初期内容はロックされ、書き直しは新しい版として履歴に残ります（FR-15-005）。"
        />
        <div className="grid">
          <div className="card span8">
            <div className="card-head">
              <h2>入力した内容</h2>
              <span className="pill">{target.title}</span>
            </div>
            <div className="list">
              {FIELDS.map((f) => (
                <div className="row" key={f}>
                  <b>{SPEC[f].label_ja}</b>
                  <span>{draft[f].trim()}</span>
                </div>
              ))}
              <div className="row">
                <b>確信度</b>
                <span>
                  {confidence} / 100（{confidenceBand(confidence)}）
                </span>
              </div>
            </div>
            <div className="confirm-actions">
              <button type="button" className="ghost" onClick={() => setStep('input')}>
                <Undo2 size={15} aria-hidden="true" /> 書き直す
              </button>
              <button
                type="button"
                className="primary"
                onClick={() => {
                  onLock({
                    id: capsuleId,
                    target_id: target.id,
                    cue: draft.cue.trim(),
                    action: draft.action.trim(),
                    boundary: draft.boundary.trim(),
                    confidence,
                    version: 1,
                    locked_at: new Date().toISOString(),
                    status: 'active',
                    next,
                  })
                  say('カプセルをロック保存しました。次の課題が規則表どおりに割り当てられました')
                }}
              >
                <Lock size={15} aria-hidden="true" /> ロックして保存する
              </button>
            </div>
          </div>

          <div className="card span4">
            <span className="pill">NEXT · {next.transfer_level}</span>
            <div className="big-number" style={{ fontSize: 34, marginTop: 16 }}>
              {formatJa(next.due_at)}
            </div>
            <p className="muted">
              {next.rule_label}
              <br />
              規則版 {next.rules_version} / {next.rule_id}
            </p>
            <div className="notice">
              保存後、この画面と Cue・Action・Boundary は、次の課題に紙で解答するまで開けなくなります（FR-15-031）。
            </div>
          </div>
        </div>
      </>
    )
  }

  return (
    <>
      <Head
        eyebrow="CUE · ACTION · BOUNDARY"
        title="未来に使える、3つの要素へ。"
        text="紙に書いた文章を写すのではなく、いつ・何を・どこまで使うかを自分の言葉で書きます。"
      />
      <div className="grid">
        <div className="card span8">
          <div className="card-head">
            <h2>{target.title}</h2>
            <span className="pill">{target.unit}</span>
          </div>

          {FIELDS.map((f) => {
            const spec = SPEC[f]
            const check = checks[f]
            return (
              <div className="field" key={f}>
                <label htmlFor={`cap-${f}`}>{spec.label_ja}</label>
                <p className="muted" id={`cap-${f}-q`} style={{ margin: '0 0 6px' }}>
                  {spec.question_ja}
                </p>
                <textarea
                  id={`cap-${f}`}
                  rows={2}
                  value={draft[f]}
                  aria-describedby={`cap-${f}-q cap-${f}-count`}
                  aria-invalid={draft[f].length > 0 && !check.ok}
                  placeholder={`${spec.min_length}〜${spec.max_length}字で入力`}
                  onChange={(e) => setDraft((d) => ({ ...d, [f]: e.target.value }))}
                />
                <div className="row-sub" id={`cap-${f}-count`}>
                  {check.len} / {spec.max_length} 字
                  {draft[f].length > 0 && !check.ok && <> · {check.error}</>}
                  {check.ok && <> · 入力できています</>}
                </div>
                <button
                  type="button"
                  className="ghost"
                  aria-expanded={openExample === f}
                  onClick={() => setOpenExample(openExample === f ? '' : f)}
                >
                  <Lightbulb size={14} aria-hidden="true" /> 例と非例を見る
                </button>
                {openExample === f && (
                  <div className="confirm-box">
                    <p>{spec.guide_ja}</p>
                    <table className="table">
                      <caption className="visually-hidden">{spec.label_ja}の例と非例</caption>
                      <thead>
                        <tr>
                          <th scope="col">よい例</th>
                          <th scope="col">避けたい例</th>
                          <th scope="col">理由</th>
                        </tr>
                      </thead>
                      <tbody>
                        {spec.examples.map((ex) => (
                          <tr key={ex.id}>
                            <td>{ex.good}</td>
                            <td>{ex.bad}</td>
                            <td className="muted">{ex.why_bad}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )
          })}

          <ConfidenceInput
            id="cap-confidence"
            label={`確信度（0〜100の整数）：${confidenceBand(confidence)}`}
            value={confidence}
            onChange={setConfidence}
            describedBy="cap-conf-note"
          />
          <p className="muted" id="cap-conf-note">
            あとで「思っていたより解けた／解けなかった」を見比べるための数字です。成績には使いません。
          </p>

          <button
            type="button"
            className="primary full"
            disabled={!allOk}
            onClick={() => setStep('confirm')}
          >
            <CheckCircle2 size={16} aria-hidden="true" /> 入力内容を確認する
          </button>
          {!allOk && (
            <ul className="gate-notes plain">
              {FIELDS.filter((f) => !checks[f].ok).map((f) => (
                <li key={f}>
                  <b>{SPEC[f].label_ja}</b>
                  {checks[f].error}
                </li>
              ))}
              {!confCheck.ok && <li>{confCheck.error}</li>}
            </ul>
          )}
        </div>

        <div className="card span4">
          <div className="card-head">
            <h2>書かないこと</h2>
          </div>
          <ul className="gate-notes plain">
            <li>紙に書いた文章の全文（FR-15-002）</li>
            <li>ノートや答案の写真</li>
            <li>友達の名前など個人が分かる情報（§13）</li>
          </ul>
          <div className="notice" style={{ marginTop: 14 }}>
            画面に出ている例と非例は教師が用意した固定の教材です。学習内容そのものをAIが作ることはありません（FR-15-003）。
          </div>
        </div>
      </div>
    </>
  )
}
