/** 画面をまたいで使う小さな部品。状態を持たない。 */

export function Head({ eyebrow, title, text, actions }) {
  return (
    <div className="hero">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
        {text && <p>{text}</p>}
      </div>
      {actions}
    </div>
  )
}

export function Metric({ n, l, d, hint }) {
  return (
    <div className="card span3 metric">
      <div className="label">{l}</div>
      <div className="value">{n}</div>
      {d && <div className="delta">{d}</div>}
      {hint && <div className="muted metric-hint">{hint}</div>}
    </div>
  )
}

/** 横棒グラフ。色だけに頼らず必ず数値を併記する（C9 / §12） */
export function BarChart({ rows, caption, unit = '件' }) {
  const max = Math.max(1, ...rows.map((r) => r.count))
  return (
    <div className="bar-chart" role="img" aria-label={caption}>
      {rows.map((r) => (
        <div className="bar-wrap" key={r.id}>
          <span className="bar-value">{r.display ?? r.count}</span>
          <div
            className={'bar ' + (r.suppressed ? 'alt' : '')}
            style={{ height: `${(r.count / max) * 100}%` }}
          />
          <span className="bar-label">{r.label}</span>
        </div>
      ))}
      <table className="visually-hidden">
        <caption>{caption}</caption>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <th scope="row">{r.label}</th>
              <td>
                {r.display ?? r.count}
                {unit}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/**
 * 水準の内訳。CSS の円は装飾で、判断に必要な情報は必ず数値表で出す（非機能要件）。
 */
export function LevelDonut({ mix }) {
  const { pct, counts, total } = mix
  const a = pct.near
  const b = pct.near + pct.far
  const style = {
    background: `conic-gradient(var(--accent) 0 ${a}%, var(--accent2) ${a}% ${b}%, #c9c4b6 ${b}% 100%)`,
  }
  return (
    <div>
      <div className="donut" style={style} role="img" aria-label={`水準の内訳。near ${counts.near}件、far ${counts.far}件、boundary ${counts.boundary}件、合計${total}件`} />
      <table className="table" style={{ marginTop: 12 }}>
        <caption className="visually-hidden">当日キューの水準内訳</caption>
        <thead>
          <tr>
            <th scope="col">水準</th>
            <th scope="col">件数</th>
            <th scope="col">割合</th>
          </tr>
        </thead>
        <tbody>
          {['near', 'far', 'boundary'].map((k) => (
            <tr key={k}>
              <th scope="row">{k}</th>
              <td>{counts[k]}</td>
              <td>{pct[k]}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function StatusTag({ tone = 'muted', children }) {
  const cls = tone === 'ok' ? 'status ok' : tone === 'bad' ? 'status' : 'status neutral'
  return <span className={cls}>{children}</span>
}

/** 転移水準。色だけでなく語で示す */
export function LevelTag({ level }) {
  const mark = { near: '◇', far: '◆', boundary: '◈' }[level] || '·'
  return (
    <span className="pill">
      <span aria-hidden="true">{mark}</span> {level}
    </span>
  )
}

export function EmptyState({ children }) {
  return <div className="empty">{children}</div>
}

/** 0〜100 の整数スライダ＋数値入力（§8.2 確信度） */
export function ConfidenceInput({ id, value, onChange, label, describedBy }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="range-row">
        <input
          id={id}
          type="range"
          min="0"
          max="100"
          step="1"
          value={value}
          aria-describedby={describedBy}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        <output htmlFor={id}>{value}</output>
        <input
          type="number"
          min="0"
          max="100"
          step="1"
          value={value}
          aria-label={`${label}（数値入力・0〜100の整数）`}
          style={{ width: 84 }}
          onChange={(e) => {
            const n = Math.round(Number(e.target.value))
            if (Number.isFinite(n)) onChange(Math.max(0, Math.min(100, n)))
          }}
        />
      </div>
    </div>
  )
}
