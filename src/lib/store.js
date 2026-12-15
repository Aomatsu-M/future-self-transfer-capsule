/**
 * append-only なイベントログ（C5 永続化）。
 * 既存要素を書き換えないことで「登録後の初期内容はロックし、修正は新バージョンとして保存する」
 * （FR-15-005 / C4）を構造的に担保する。UI から localStorage を直接触らない。
 */

const KEY = 'fsc.eventlog.v1'
const CLOCK_KEY = 'fsc.simclock.v1'

function readRaw() {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function writeRaw(events) {
  try {
    localStorage.setItem(KEY, JSON.stringify(events))
  } catch {
    /* 容量超過・プライベートモード等。UI は落とさない */
  }
}

export function loadEvents() {
  return readRaw()
}

/** イベントを1件追記する。既存要素は決して書き換えない */
export function appendEvent(type, payload) {
  const events = readRaw()
  const next = events.concat({
    seq: events.length + 1,
    type,
    at: new Date().toISOString(),
    payload,
  })
  writeRaw(next)
  return next
}

export function resetEvents() {
  try {
    localStorage.removeItem(KEY)
  } catch {
    /* noop */
  }
  return []
}

/* 日付シミュレーション（教材データ等/README.md §2.1）。
   遅延転移の期限到来を手元で確認するための開発用スイッチ */
export function loadDayOffset() {
  try {
    return Number(localStorage.getItem(CLOCK_KEY) || 0) || 0
  } catch {
    return 0
  }
}

export function saveDayOffset(days) {
  try {
    localStorage.setItem(CLOCK_KEY, String(days))
  } catch {
    /* noop */
  }
  return days
}
