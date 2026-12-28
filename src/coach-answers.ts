// On-device, rule-based coach answers. No network, no account. English, Hindi and Hinglish.
import {clockAt,fmt,schedule,shift,totals,type DB,type Product} from './model'
import {names} from './release'
import {FORBIDDEN_NOTE,FORBIDDEN_SUPPLEMENTS} from '../netlify/functions/lib/guard.mjs'
const clock12=(t:string)=>{const [h,m]=t.split(':').map(Number);return (h%12||12)+':'+String(m).padStart(2,'0')+' '+(h<12?'AM':'PM')}
export const isHindi=(q:string)=>/[\u0900-\u097F]|\b(?:aaj|raat|kharid|khareed|baal|kya|kitna|kitni|maine|mujhe|baaki|nahi|lagana|lagau|paani|chahiye)\b/i.test(q)
// 01:00 wind-down and 02:00 sleep belong to the night after the listed date.
const late=(t:string)=>t<'05:00'
const due=(t:{time:string},now:string)=>!late(t.time)&&t.time<=now
const pname=(db:DB,id:string)=>db.products.find(p=>p.id===id)?.name
const product=(p:Product)=>'• '+p.name+(p.brand?' ('+p.brand+')':'')+(p.size?' · '+p.size:'')+' — '+(p.url?(p.merchant||'link saved')+(p.offerPrice?', listed ₹'+p.offerPrice:'')+(p.verified?'':', link not yet verified'):'no link saved yet')
export function buyList(db:DB,hi=false){
 const need=db.products.filter(p=>p.status==='Need to purchase'),ordered=db.products.filter(p=>p.status==='Ordered'),hold=db.products.filter(p=>p.status==='Conditional')
 const out=[need.length?(hi?'खरीदने हैं:':'To buy:')+'\n'+need.map(product).join('\n'):hi?'अभी कुछ खरीदने की सूची में नहीं है।':'Nothing is on your buy list right now.']
 if(ordered.length)out.push((hi?'ऑर्डर हो चुके (डिलीवरी बाकी):':'Ordered, awaiting delivery:')+'\n'+ordered.map(p=>'• '+p.name).join('\n'))
 if(!db.bodyMoisturizer)out.push(hi?'आपने अभी बॉडी मॉइस्चराइज़र नहीं चुना है। Products में जोड़ें, फिर Routines → Care guide में चुनें।':'You have not chosen a body moisturizer yet. Add it in Products, then select it in Routines, Care guide.')
 if(hold.length)out.push((hi?'जब तक आप अप्रूव नहीं करते, इन्हें रोका गया है:':'On hold until you review or approve them:')+' '+hold.map(p=>p.name).join(', ')+'.')
 return out.join('\n\n')
}
export function tonightPlan(db:DB,d:string,hi=false){
 const rows=schedule(db,d).filter(t=>['Skincare','Body care','Haircare'].includes(t.category)&&t.time>='18:00')
 if(!rows.length)return hi?'आज रात के लिए कुछ निर्धारित नहीं है।':'Nothing is scheduled for tonight.'
 const lines=rows.map(t=>clock12(t.time)+' · '+t.title+(t.status==='Completed'?(hi?' ✓ हो गया':' ✓ done'):t.status==='Skipped'?' (skipped)':'')+(t.products.length?' — '+t.products.map(id=>pname(db,id)).filter(Boolean).join(', '):''))
 const pm=rows.find(t=>t.id==='pm'),post=rows.find(t=>t.id==='post-shower')
 const rule=pm?.title==='Retinol night'?(hi?'आज रात रेटिनॉल है, इसलिए सैलिसिलिक एसिड नहीं।':'Retinol night, so no salicylic acid tonight.'):pm?.title==='Salicylic acid night'?(hi?'आज रात सैलिसिलिक एसिड है, इसलिए रेटिनॉल नहीं।':'Salicylic acid night, so no retinol tonight.'):(hi?'आज रात न रेटिनॉल, न एसिड।':'No retinol or acid tonight.')
 return lines.join('\n')+'\n\n'+rule+(post?'\n'+post.instructions:'')
}
export function missingToday(db:DB,d:string,now:string,hi=false){
 const pending=schedule(db,d).filter(t=>t.status==='Pending'),overdue=pending.filter(t=>due(t,now)),later=pending.filter(t=>!due(t,now)&&!late(t.time))
 const list=(a:typeof pending)=>a.map(t=>clock12(t.time)+' · '+t.title).join('\n')
 return (overdue.length?(hi?'अभी बाकी:\n':'Overdue now:\n')+list(overdue):hi?'अभी कुछ भी बाकी नहीं है।':'Nothing is overdue right now.')+(later.length?'\n\n'+(hi?'आगे आने वाले:\n':'Still to come:\n')+list(later.slice(0,6)):'')
}
export function localAnswer(q:string,db:DB,d:string,now=clockAt(db.profile.zone)){
 const hi=isHindi(q),tasks=schedule(db,d),p=db.profile
 const how=(id:string)=>{const t=tasks.find(t=>t.id===id);return t?t.title+' · '+clock12(t.time)+'. '+t.instructions:hi?'कोई मेल खाती गतिविधि निर्धारित नहीं है।':'No matching activity is scheduled.'}
 if(FORBIDDEN_SUPPLEMENTS.test(q))return FORBIDDEN_NOTE.trim()
 if(/\b(?:buy|purchase|shopping|need to (?:get|order))\b|खरीद|kharid|khareed/i.test(q))return buyList(db,hi)
 if(/tonight|आज रात|aaj raat|raat (?:ko|mein)|रात (?:को|में)/i.test(q)&&!/workout|gym|supplement|creatine/i.test(q))return tonightPlan(db,d,hi)
 if(/miss|pending|left|remaining|बाकी|baaki|छूट|chhut/i.test(q)&&/today|aaj|आज/i.test(q))return missingToday(db,d,now,hi)
 if(/protein|प्रोटीन/i.test(q)){const left=Math.max(0,Math.round(p.protein-totals(db,d).protein));return hi?'आपके '+p.protein+' g न्यूनतम लक्ष्य तक अभी '+left+' g प्रोटीन बाकी है।':left+' g remain to reach your '+p.protein+' g minimum today.'}
 if(/water|hydrat|paani|पानी/i.test(q)){const l=db.water[d]||0;return hi?'आज '+l+' L पानी दर्ज है, लक्ष्य '+p.water+' L।':'Water logged today: '+l+' L of your '+p.water+' L target.'}
 if(/supplement|creatine|whey|b12|vitamin|magnesium|omega|सप्लीमेंट|क्रिएटिन/i.test(q))return db.supplements.map(s=>names[s.id]+' · '+s.review+(s.review==='Approved'?'':' (not scheduled)')+' · today: '+(db.tasks[d+'/'+(s.id==='creatine'?'supp':'supp-'+s.id)]?.status||'unrecorded')).join('\n')+'\n'+(hi?'B12, D3 और मैग्नीशियम तब तक pending रहते हैं जब तक आप टेस्ट रिज़ल्ट या डॉक्टर की सलाह दर्ज नहीं करते।':'B12, D3 and magnesium stay pending until you record a relevant test result or confirm clinician guidance.')
 if(/moisturi|lotion|shower|body|नहा|लोशन/i.test(q))return [how('body'),how('post-shower')].join('\n')
 if(/skin|retinol|acid|salicylic|रेटिनॉल/i.test(q))return how('pm')
 if(/hair|baal|बाल/i.test(q))return how('hair')
 if(/workout|training|gym|वर्कआउट|कसरत/i.test(q))return how('gym')
 if(/miss|consisten|maintain/i.test(q)){
  const rows=Array.from({length:7},(_,i)=>shift(d,-i)).filter(k=>db.history[k]).flatMap(k=>schedule(db,k).filter(t=>k<d||(due(t,now))).map(t=>({...t,date:k})))
  return 'Recorded week · '+rows.filter(t=>t.status==='Completed').length+' completed of '+rows.length+' due activities. Open or skipped: '+(rows.filter(t=>t.status!=='Completed').slice(0,8).map(t=>fmt(t.date,{day:'numeric',month:'short'})+' '+t.title).join(', ')||'none')+'.'
 }
 if(/sleep|tired|recovery|नींद/i.test(q))return 'Your sleep target is '+p.sleepGoal+' hours. '+(db.sleep[d]?'Last logged sleep: '+db.sleep[d].hours+' hours. ':'')+'If you slept poorly, shorten evening project work and protect wind-down time.'
 if(/today|schedule|next|aaj|आज/i.test(q))return tasks.filter(t=>t.status==='Pending'&&!late(t.time)).map(t=>clock12(t.time)+' · '+t.title).join('\n')||'All activities have a recorded status.'
 return 'I can check tonight’s care, today’s pending routines, what to buy, training, protein, water, supplements and sleep on this device. For an open-ended question, turn on online AI.'
}
