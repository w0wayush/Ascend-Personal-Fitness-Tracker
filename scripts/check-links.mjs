// Checks each seeded purchase URL from your own network and prints what the page really says.
// Usage: node scripts/check-links.mjs   (writes scripts/link-check-results.json)
// A URL counts as "reachable-match" only when it answers HTTP 200 and its title or product data
// contains every expected keyword. A listed price is only reported when the page publishes it
// as structured data. Nothing here edits app data: results are a record you can review.
import {readFileSync,writeFileSync} from 'node:fs'
const offers=JSON.parse(readFileSync(new URL('../src/offers.json',import.meta.url),'utf8'))
const UA='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36'
const text=h=>h.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi,' ').replace(/<[^>]+>/g,' ').replace(/&amp;/g,'&').replace(/&#39;|&rsquo;/g,"'").replace(/\s+/g,' ').trim()
function structured(html){
 const out=[]
 for(const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)){
 try{const walk=n=>{if(Array.isArray(n))return n.forEach(walk);if(n&&typeof n==='object'){if(n['@type']==='Product'||n.offers)out.push({name:n.name,offers:[].concat(n.offers||[]).map(o=>({price:o.price??o.lowPrice,currency:o.priceCurrency,availability:o.availability}))});Object.values(n).forEach(walk)}};walk(JSON.parse(m[1]))}catch{}
 }
 return out
}
const results=[]
for(const o of offers){
 const row={id:o.id,url:o.url,checkedAt:new Date().toISOString()}
 try{
 const res=await fetch(o.url,{redirect:'follow',headers:{'user-agent':UA,'accept-language':'en-IN,en;q=0.9','accept':'text/html'},signal:AbortSignal.timeout(25000)})
 row.status=res.status;row.finalUrl=res.url
 const html=await res.text()
 row.title=(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]||'').replace(/\s+/g,' ').trim().slice(0,160)
 const product=structured(html)[0]
 row.productData=product?{name:product.name,offers:product.offers.slice(0,3)}:null
 const hay=(row.title+' '+(product?.name||'')+' '+text(html).slice(0,4000)).toLowerCase()
 row.keywordsFound=o.expect.filter(k=>hay.includes(k.toLowerCase()))
 row.listedPrice=product?.offers?.find(x=>Number(x.price)>0&&(!x.currency||x.currency==='INR'))?.price??null
 const full=(row.title+' '+(product?.name||'')+' '+text(html)).toLowerCase().replace(/\s+/g,'')
 row.sizeFound=o.size?full.includes(o.size.toLowerCase().replace(/\s+/g,'').replace(/^(\d+)(ml|g)$/,'$1$2')):null
 row.priceMatchesSeed=o.price==null?null:Number(row.listedPrice)===o.price
 row.verdict=res.status===200&&row.keywordsFound.length===o.expect.length?'reachable-match':res.status===200?'reachable-but-unmatched':'not-verified'
 }catch(e){row.verdict='not-verified';row.error=String(e.cause?.code||e.message||e).slice(0,120)}
 results.push(row);console.log(row.id.padEnd(12),String(row.status??'ERR').padEnd(4),row.verdict.padEnd(24),'price:',row.listedPrice??'-','|',(row.title||row.error||'').slice(0,70))
}
writeFileSync(new URL('./link-check-results.json',import.meta.url),JSON.stringify(results,null,1))
