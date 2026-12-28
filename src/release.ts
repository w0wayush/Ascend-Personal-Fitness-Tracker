import {z} from 'zod'
export const names={creatine:'Creatine monohydrate',whey:'Whey protein',b12:'Vitamin B12',d3:'Vitamin D3',magnesium:'Magnesium',omega3:'Algae-derived omega-3'} as const
export type SupplementID=keyof typeof names
export const suppIds=Object.keys(names) as SupplementID[]
export const taskId=(id:SupplementID)=>id==='creatine'?'supp':'supp-'+id
export const supplementSchema=z.object({
 id:z.enum(['creatine','whey','b12','d3','magnesium','omega3']),productId:z.string(),dose:z.string(),units:z.string(),purpose:z.string(),
 review:z.enum(['Pending','Approved','Not approved']),evidence:z.string(),clinician:z.boolean(),start:z.iso.date().or(z.literal('')),stop:z.iso.date().or(z.literal('')),
 observations:z.array(z.object({date:z.iso.date(),text:z.string().min(1)}))
}).superRefine((s,ctx)=>{
 if(s.start&&s.stop&&s.stop<s.start)ctx.addIssue({code:'custom',message:'Stop date must follow the start date.'})
 if(s.review==='Approved'&&['b12','d3','magnesium'].includes(s.id)&&!s.evidence.trim()&&!s.clinician)ctx.addIssue({code:'custom',message:'Record a relevant test result or confirm clinician guidance.'})
 if(s.review==='Approved'&&(!s.dose.trim()||!Number.isFinite(Number(s.dose))||Number(s.dose)<=0||!s.units.trim()))ctx.addIssue({code:'custom',message:'Enter your approved dose and units.'})
})
export type Supplement=z.infer<typeof supplementSchema>
// Seeded purchase links live in offers.json. `check` records what scripts/check-links.mjs actually
// observed on 2026-12-07: only a loaded page with a matching title counts as "match", and a price
// or size is stored only when the page confirmed it. Unknown values stay empty.
import offerData from './offers.json'
export type Offer={id:string,merchant:string,url:string,size:string,price:number|null,check:'match'|'unverified',note:string}
export const offers:Record<string,Offer>=Object.fromEntries((offerData as Offer[]).map(o=>[o.id,o]))
export const OFFER_CHECKED='2026-12-07'
