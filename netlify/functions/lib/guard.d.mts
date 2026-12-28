export type Activity = { id: string; title: string; date: string }
export type Draft = { id: string; date: string; note: string }
export const UNCERTAIN: RegExp
export const ACTION: RegExp
export const LAST_NIGHT: RegExp
export const TODAY: RegExp
export const FORBIDDEN_SUPPLEMENTS: RegExp
export const FORBIDDEN_NOTE: string
export function evidenceFor(id: string, title?: string): RegExp | null
export function splitClauses(text: string): string[]
export function isUncertain(text: string): boolean
export function expectedDate(note: string, today: string): string
export function datedClauses(text: string, today: string): { clause: string; date: string }[]
export function validateDrafts(input: {
  drafts: unknown
  questions?: unknown[]
  transcript: string
  today: string
  activities: Activity[]
  max?: number
}): { drafts: Draft[]; questions: string[] }
export function withSafetyNote(answer: string): string
