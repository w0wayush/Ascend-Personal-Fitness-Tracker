import {defineConfig,loadEnv} from 'vite'
import {readFileSync} from 'node:fs'
import {parseEnv} from 'node:util'
import {handle} from './netlify/functions/lib/handler.mjs'
export default defineConfig(({mode})=>{
 function attach(server){
 const local=loadEnv(mode,process.cwd(),'ASCEND_')
 // Only the coach variables are copied from .env.local (or the file named by ASCEND_PROVIDER_ENV) into the server process.
 // Nothing else in those files is read, and nothing is exposed to the browser bundle.
 const allowed=['GROQ_API_KEY','GROQ_MODEL','OPENAI_API_KEY','OPENAI_MODEL','ASCEND_PROVIDER']
 for(const file of [local.ASCEND_PROVIDER_ENV,'.env.local'].filter(Boolean)){
 let parsed={};try{parsed=parseEnv(readFileSync(file,'utf8'))}catch{continue}
 for(const k of allowed)if(!process.env[k]&&parsed[k])process.env[k]=parsed[k]
 }
 server.middlewares.use('/api/coach',async(req,res)=>{
 if(!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)||req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host){res.writeHead(403).end();return}
 try{let data='';for await(const chunk of req){data+=chunk;if(data.length>64000){res.writeHead(413).end();return}}
 const result=await handle(new Request('http://localhost/api/coach',{method:req.method,headers:{'Content-Type':'application/json'},...(req.method==='POST'?{body:data}:{})}),{local:true});res.writeHead(result.status,Object.fromEntries(result.headers));res.end(await result.text())
 }catch{res.writeHead(502).end('Coach unavailable')}}
 )
 }
 return {plugins:[{name:'local-coach',configureServer:attach,configurePreviewServer:attach}]}
})

