// Lê os posts (posts/posts.json) e os aparelhos que ativaram os avisos (coleção "push" no Supabase)
// e manda a notificação ANTECEDENCIA_MIN minutos antes de cada post. Horários de Brasília (UTC-3).
import fs from 'node:fs';
import webpush from 'web-push';
const VAPID_PUBLIC='BJQZfmyMWEmA9aXhiuBWVz-q-PDo6qP_JbeS7qovOwDSSZDW46wW9gXSyc2tQoCcreKef1hKR-OzfifV82JtdDo';
const {SUPABASE_URL:URL_,SUPABASE_SECRET:KEY,VAPID_PRIVATE}=process.env;
if(!KEY||!VAPID_PRIVATE){console.log('Faltam os segredos SUPABASE_SECRET e VAPID_PRIVATE no GitHub.');process.exit(0)}
webpush.setVapidDetails('https://hpcontrucao.github.io/hp-empreiteira/',VAPID_PUBLIC,VAPID_PRIVATE);
const H={apikey:KEY,'Content-Type':'application/json',...(KEY.startsWith('eyJ')?{Authorization:'Bearer '+KEY}:{})};
const sb=async(path,opt={})=>{const r=await fetch(URL_+'/rest/v1/'+path,{...opt,headers:{...H,...(opt.headers||{})}});if(!r.ok)throw new Error(r.status+' '+await r.text());return r.status===204?null:r.json().catch(()=>null)};
const leads=(process.env.ANTECEDENCIA_MIN||'60,30').split(',').map(x=>+x.trim()).filter(x=>x>0).sort((a,b)=>b-a);
const JANELA=60*60e3; // se o robô atrasar, ainda avisa até 1h depois do horário do aviso (mas nunca depois do post)
const posts=JSON.parse(fs.readFileSync('posts/posts.json','utf8')).posts;
const now=Date.now();
const due=[];
for(const p of posts){const t=Date.parse(`${p.data}T${p.hora}:00-03:00`);
 leads.forEach((L,i)=>{const a=t-L*60e3,fim=i+1<leads.length?t-leads[i+1]*60e3:t;if(now>=a&&now<Math.min(a+JANELA,fim))due.push({p,L})})}
if(!due.length){console.log('Nenhum aviso agora.');process.exit(0)}
const rows=await sb('docs?col=in.(push,pushlog,posts)&select=col,id,data');
const subs=rows.filter(r=>r.col==='push'&&r.data&&r.data.sub);
const log=new Set(rows.filter(r=>r.col==='pushlog').map(r=>r.id));
const resp=rows.filter(r=>r.col==='posts').map(r=>r.data);
const fmtL=L=>L>=60?Math.floor(L/60)+'h'+(L%60?String(L%60).padStart(2,'0'):''):L+' min';
const fmtH=h=>{const [a,b]=h.split(':');return +a+'h'+(b!=='00'?b:'')};
for(const {p,L} of due){const id=p.id+'~'+L;if(log.has(id))continue;
 const r=resp.filter(x=>x&&x.post===p.id);
 const st=r.some(x=>x.status==='alterar')?'Tem pedido de alteração.':r.filter(x=>x.status==='aprovado').length>=2?'Aprovado.':'Ainda não foi aprovado.';
 const msg=JSON.stringify({title:`${p.tipo==='feed'?'Post do feed':'Story'} às ${fmtH(p.hora)} · faltam ${fmtL(L)}`,body:`${p.tipo==='feed'?p.titulo:'Story do dia'}. ${st}`,tag:id,url:'./#posts'});
 let ok=0;
 for(const s of subs){try{await webpush.sendNotification(s.data.sub,msg,{TTL:3600});ok++}
  catch(e){console.log('falhou',s.id,e.statusCode||e.message);if(e.statusCode===404||e.statusCode===410)await sb(`docs?col=eq.push&id=eq.${encodeURIComponent(s.id)}`,{method:'DELETE'}).catch(()=>{})}}
 await sb('docs',{method:'POST',headers:{Prefer:'resolution=merge-duplicates'},body:JSON.stringify({col:'pushlog',id,data:{post:p.id,antes:L,em:new Date().toISOString(),enviados:ok},atualizado:new Date().toISOString()})});
 console.log('aviso',id,'enviado para',ok,'aparelho(s)');
}
