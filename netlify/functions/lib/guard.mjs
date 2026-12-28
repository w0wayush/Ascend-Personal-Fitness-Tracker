// Deterministic safety checks for coach output. Shared by the server function and the app.
// Model output is never trusted on its own: a draft survives only when the user's own words
// support it. Everything here is pure and works for English, Hindi and Hinglish.

// Hedges, questions, intentions, negations and unresolved relative dates.
export const UNCERTAIN =
  /\?|\b(?:maybe|perhaps|might|may|if|will|going to|gonna|plan to|planning|should|could|would|need to|want to|(?:did|do|does|had|has|have|could|would|should|was|were|is|are|ca|wo)n['’]?t|did not|not|no|without|almost|nearly|supposed|instead|except|never|have not|yet|later|tomorrow|tonight|skip(?:ped)?|forgot|nahi|nahin|nhi|shayad|kal(?! raat)|baad mein|karunga|karungi|karna hai|lena hai|lunga|lungi|chahiye)\b|नहीं|शायद|क्या|करूंगा|करूँगा|करूंगी|लूंगा|लूँगा|बाद में|कल(?! रात)|चाहिए|भूल/iu
// A first-person completed action (English, Hindi, Hinglish).
export const ACTION =
  /\b(?:did|done|took|taken|had|used|applied|washed|completed|finished|drank|ate|wore|put|massaged|trained|worked out|showered|bathed|moisturi[sz]ed|lagaya|lagayi|liya|kiya|dhoye|dhoya|li|le li|kar liya)\b|लगाया|लगाई|लिया|किया|धोए|धोया|ली|ले ली|कर लिया|नहाया/iu
export const LAST_NIGHT = /last night|yesterday|kal raat|बीती रात|कल रात/iu
export const TODAY = /\b(?:today|this (?:morning|afternoon|evening)|just now|aaj)\b|आज/iu
export const FORBIDDEN_SUPPLEMENTS = /ashwagandha|अश्वगंधा|biotin|बायोटिन|\biron\b|आयरन|\bferrous\b/iu
export const FORBIDDEN_NOTE =
  ' ASCEND does not recommend ashwagandha, iron or biotin. Use them only on a clinician’s advice or after a relevant test result.'

const EVIDENCE = {
  supp: /creatine|क्रिएटिन|क्रिएटीन/iu,
  'supp-whey': /whey|व्हे|वे प्रोटीन|protein (?:shake|powder)/iu,
  'supp-b12': /\bb[\s-]?12\b|cobalamin|बी[\s-]?12/iu,
  'supp-d3': /\bd[\s-]?3\b|vitamin d|विटामिन डी|डी[\s-]?3/iu,
  'supp-magnesium': /magnesium|मैग्नीशियम/iu,
  'supp-omega3': /omega|algae|ओमेगा/iu,
  'step/hair/wash': /wash(?:ed)?\s+(?:my\s+)?hair|hair wash|shampoo|baal\s+dho|बाल\s+धो|शैम्पू/iu,
  'step/hair/conditioner': /conditioner|कंडीशनर/iu,
  'step/pm/retinol': /retinol|रेटिनॉल|रेटिनोल/iu,
  'step/pm/acid': /salicylic|\bacid\b|सैलिसिलिक/iu,
  'step/body/wash': /body\s*wash|shower(?:ed)?|bathed|नहा|nahaya/iu,
  // A bare "moisturizer" could mean the face product, so only body-specific wording counts.
  'post-shower': /body\s+(?:moisturi[sz]|lotion|cream|butter)|lotion|post[- ]?shower|after (?:the |my )?shower|बॉडी\s+(?:लोशन|मॉइस्चर|मॉइश्चर)|लोशन/iu,
  gym: /workout|work out|worked out|gym|training|trained|exercise|वर्कआउट|कसरत|जिम/iu,
  am: /(?:morning|am)\s+(?:skin\s?care|routine)|सुबह\s+(?:की|का)\s+(?:स्किन|रूटीन)/iu,
  pm: /(?:evening|night|pm)\s+(?:skin\s?care|routine)|रात\s+(?:की|का)\s+(?:स्किन|रूटीन)/iu,
  wake: /woke|wake|daylight|उठा/iu,
  breakfast: /breakfast|नाश्ता/iu,
  lunch: /lunch|खाना/iu,
  dinner: /dinner|रात का खाना/iu,
  move: /walk|movement|stretch|टहल/iu,
  hair: /hair (?:refresh|part)|style[d]? my hair/iu,
}
const STEP = {
  cleanser: /cleans|face\s?wash|facewash/iu,
  moist: /moisturi[sz]|मॉइस्चर|मॉइश्चर/iu,
  spf: /sunscreen|\bspf\b|सनस्क्रीन/iu,
  lip: /lip balm|lips?\b/iu,
  jelly: /petroleum jelly|vaseline|jelly/iu,
  shampoo: /shampoo|शैम्पू/iu,
  conditioner: /conditioner|कंडीशनर/iu,
  heat: /heat (?:protect|spray)/iu,
  cream: /styling cream|hair cream|\bcream\b/iu,
  retinol: /retinol|रेटिनॉल/iu,
  acid: /salicylic|\bacid\b/iu,
}
const STOP = new Set(['your', 'with', 'then', 'time', 'daily', 'routine', 'block'])
export function evidenceFor(id, title = '') {
  if (EVIDENCE[id]) return EVIDENCE[id]
  if (id === 'note') return /./u
  if (id.startsWith('step/')) {
    const [, rid, product] = id.split('/')
    if (STEP[product]) return STEP[product]
    if (rid === 'post-shower') return EVIDENCE['post-shower']
  }
  const words = String(title).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3 && !STOP.has(w))
  return words.length ? new RegExp(words.map((w) => '(?=.*\\b' + w + ')').join(''), 'iu') : null
}

const shiftDay = (d, n) => new Date(Date.parse(d + 'T12:00Z') + 86400000 * n).toISOString().slice(0, 10)
export const splitClauses = (text) =>
  String(text).split(/(?:(?:[;।\n]|\.(?!\d))+|\s+(?:and|aur|और|then|phir|फिर)\s+)/iu).map((s) => s.trim()).filter(Boolean)
export const isUncertain = (text) => UNCERTAIN.test(text)
export function expectedDate(note, today) {
  if (LAST_NIGHT.test(note)) return shiftDay(today, -1)
  const iso = String(note).match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0]
  return iso && iso <= today && Number.isFinite(Date.parse(iso)) ? iso : today
}
// "Yesterday I trained and took creatine": within one sentence a later clause keeps the date already
// stated unless it names its own. A new sentence starts again from today.
export function datedClauses(text, today) {
  return String(text).split(/(?:[;।\n]|\.(?!\d))+/u).flatMap((sentence) => {
    let current = today
    return splitClauses(sentence).map((clause) => {
      if (LAST_NIGHT.test(clause) || TODAY.test(clause) || /\b\d{4}-\d{2}-\d{2}\b/.test(clause)) current = expectedDate(clause, today)
      return { clause, date: current }
    })
  })
}

// Returns only the drafts the user's own words support, plus clarifying questions for the rest.
export function validateDrafts({ drafts, questions = [], transcript, today, activities, max = 8 }) {
  const text = String(transcript || '').toLowerCase()
  const clauses = datedClauses(transcript || '', today)
  const datesFor = (note) => {
    const found = clauses.filter((c) => c.clause.toLowerCase().includes(note.toLowerCase())).map((c) => c.date)
    return found.length ? found : [expectedDate(note, today)]
  }
  const kept = []
  const asks = questions.filter((q) => typeof q === 'string' && q.trim()).slice(0, 5)
  const refuse = (note) => asks.push('Please confirm what you did and on which date: ' + String(note || '').slice(0, 120))
  for (const d of Array.isArray(drafts) ? drafts : []) {
    const note = typeof d?.note === 'string' ? d.note.trim() : ''
    const activity = activities.find((a) => a.id === d?.id && a.date === d?.date)
    if (!note || !text.includes(note.toLowerCase()) || !activity) { refuse(note); continue }
    const evidence = evidenceFor(activity.id, activity.title)
    if (
      splitClauses(note).length !== 1 ||
      (activity.id !== 'note' && (isUncertain(note) || !evidence || !evidence.test(note))) ||
      !datesFor(note).includes(d.date)
    ) { refuse(note); continue }
    if (!kept.some((x) => x.id === d.id && x.date === d.date) && kept.length < max) kept.push({ id: d.id, date: d.date, note })
  }
  // Recover an explicitly completed, single-action clause if the model omitted it.
  // This makes multi-update parsing reliable while keeping the same evidence/date
  // checks and the existing user review step for every resulting draft.
  for (const { clause, date } of clauses) {
    if (kept.length >= max || isUncertain(clause) || !ACTION.test(clause)) continue
    const matches = activities.filter((a) => {
      const evidence = evidenceFor(a.id, a.title)
      // The generic observation choice matches any text, so it must not make a clear match ambiguous.
      return a.id !== 'note' && a.date === date && evidence && evidence.test(clause)
    })
    if (matches.length !== 1) continue
    const { id } = matches[0]
    if (kept.some((x) => x.id === id && x.date === date)) continue
    kept.push({ id, date, note: clause })
  }
  return { drafts: kept, questions: [...new Set(asks)] }
}
/** “at 4”, “4:15”, “11 baje”, “noon”: the text says when something happened. */
export const CLOCK = /\b\d{1,2}[:.][0-5]\d\b|\b\d{1,2}\s*(?:[ap]\.?\s?m\b|baje|o['’]?clock)|\b(?:at|around|by|from|till|until)\s+\d{1,2}\b|\bnoon\b|\bmidnight\b|बजे/iu
const said = (note, time) => {
  const h = +time.slice(0, 2), m = +time.slice(3)
  if (/noon/iu.test(note) && h === 12 && !m) return true
  if (/midnight/iu.test(note) && !h && !m) return true
  // The other half of the day must not be stated alone.
  const am = /\d\s*a\.?\s?m\b/iu.test(note), pm = /\d\s*p\.?\s?m\b/iu.test(note)
  if ((am && !pm && h >= 12) || (pm && !am && h < 12)) return false
  if (/half|quarter|sadhe|sava|paune|साढ़े|सवा|पौने/iu.test(note)) return m % 15 === 0
  return [...note.matchAll(/(?<![\d:.-])(\d{1,2})(?:[:.]([0-5]\d))?(?![\d-])/g)].some((x) => +x[1] < 25 && +x[1] % 12 === h % 12 && +(x[2] || 0) === m)
}
// A dictated day, read by the online model. It may work out which activity is meant, but the words, the
// time and the date must all be the user's own. Everything kept is still reviewed before it is saved.
export function validateDay({ drafts, transcript, today, activities, max = 24 }) {
  const text = String(transcript || '').toLowerCase()
  const stated = [today, ...(LAST_NIGHT.test(text) ? [shiftDay(today, -1)] : []), ...(text.match(/\b\d{4}-\d{2}-\d{2}\b/g) || [])]
  // Going to bed is often reported with the morning after it.
  const nights = [...stated, ...stated.map((d) => shiftDay(d, -1))]
  const kept = []
  for (const d of Array.isArray(drafts) ? drafts : []) {
    const note = typeof d?.note === 'string' ? d.note.trim() : ''
    const activity = activities.find((a) => a.id === d?.id && a.date === d?.date)
    if (!note || !activity || activity.id === 'note' || activity.id.startsWith('step/') || !text.includes(note.toLowerCase())) continue
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(d.time || '') || !said(note, d.time) || isUncertain(note)) continue
    if (!(['sleep', 'wind'].includes(activity.id) ? nights : stated).includes(d.date)) continue
    // Supplements are never inferred: the user has to name them.
    if (activity.id.startsWith('supp') && !evidenceFor(activity.id, activity.title)?.test(note)) continue
    if (kept.length < max && !kept.some((x) => x.id === d.id && x.date === d.date)) kept.push({ id: d.id, date: d.date, time: d.time, note })
  }
  return kept
}
export const withSafetyNote = (answer) =>
  FORBIDDEN_SUPPLEMENTS.test(answer) && !answer.includes(FORBIDDEN_NOTE.trim()) ? answer + '\n\n' + FORBIDDEN_NOTE.trim() : answer
