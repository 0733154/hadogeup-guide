// 키스콘 공시(공공데이터포털 15061362)를 받아 kiscon 폴더에 저장합니다. GitHub Actions가 매일 실행합니다.
// API 키는 GitHub의 Secret(KISCON_KEY)으로만 받고, 화면과 파일에 남기지 않습니다.
// 대표자, 전화번호, 상세주소는 저장하지 않습니다.
import {readFile,writeFile,mkdir} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import "./kname.js";
const {norm,shard}=globalThis.KNAME,env=process.env;
// 받을 공시 종류. path는 공공데이터포털 활용가이드의 호출 이름입니다.
const OPS=[{id:"reg",name:"건설업체 등록",path:"GongsiReg"}];
const DIR=env.OUT_DIR||fileURLToPath(new URL("kiscon/",import.meta.url)),BASE=env.KISCON_BASE||"https://apis.data.go.kr/1613000/ConAdminInfoSvc1/";
const FROM=env.KISCON_FROM||"20030101",MAX=+(env.KISCON_MAX_CALLS||1500),ROWS=+(env.KISCON_ROWS||500),WAIT=+(env.KISCON_WAIT_MS??120),LIMIT=+(env.KISCON_TIMEOUT_MS||30000);
let key=(env.KISCON_KEY||"").trim();
if(!key){console.error("KISCON_KEY가 없습니다. 저장소 Settings > Secrets and variables > Actions에서 넣으세요.");process.exit(1)}
if(/%[0-9A-Fa-f]{2}/.test(key))key=decodeURIComponent(key); // 인코딩 키와 디코딩 키를 모두 받음
const read=async(f,d)=>{let t;try{t=await readFile(DIR+f,"utf8")}catch(e){if(e.code==="ENOENT")return d;throw e}return JSON.parse(t)};
const ymd=d=>d.toISOString().slice(0,10).replace(/-/g,"");
const plus=(s,n)=>ymd(new Date(Date.UTC(+s.slice(0,4),+s.slice(4,6)-1,+s.slice(6,8)+n)));
const monthEnd=s=>ymd(new Date(Date.UTC(+s.slice(0,4),+s.slice(4,6),0)));
const today=ymd(new Date(Date.now()+9*36e5)); // 한국 날짜
class Limit extends Error{} // 내일 이어 받으면 되는 멈춤
class Fatal extends Error{} // 사람이 확인해야 하는 멈춤
let calls=0;
async function page(op,a,b,n){
  for(let t=1;;t++){
    if(calls>=MAX)throw new Limit("이번 실행의 호출 한도에 도달했습니다");
    calls++;await new Promise(r=>setTimeout(r,WAIT));
    try{
      const q=new URLSearchParams({serviceKey:key,pageNo:n,numOfRows:ROWS,sDate:a,eDate:b,_type:"json"});
      let r,x;try{r=await fetch(BASE+op.path+"?"+q,{signal:AbortSignal.timeout(LIMIT)});x=await r.text()}catch{throw new Error("공공데이터포털이 GitHub 서버의 접속에 응답하지 않습니다")}
      let j;try{j=JSON.parse(x)}catch{
        if(/LIMITED_NUMBER/.test(x))throw new Limit("하루 호출 한도를 넘었습니다");
        if(/SERVICE_KEY|UNREGISTERED|ACCESS_DENIED|DEADLINE/.test(x)||r.status===401||r.status===403)throw new Fatal("API 키가 아직 등록되지 않았거나 활용신청이 되어 있지 않습니다");
        throw new Error(`공공데이터포털 응답을 읽지 못했습니다 (${r.status})`)}
      const h=j.response?.header,bd=j.response?.body,total=Number(bd?.totalCount??NaN);
      if(!/^0+$/.test(String(h?.resultCode))||!Number.isFinite(total))throw new Error(`공공데이터포털 오류 ${String(h?.resultCode??"").slice(0,10)}`);
      const it=bd.items?.item;return{total,rows:it?[].concat(it):[]};
    }catch(e){if(e instanceof Limit||e instanceof Fatal||t>=3)throw e;await new Promise(r=>setTimeout(r,WAIT*20*t))}
  }
}
const FIELDS={n:"ncrGsKname",i:"ncrItemName",m:"ncrItemregno",d:"ncrGsDate",r:"ncrGsRegdate",f:"ncrGsFlag",w:"ncrGsReason",a:"ncrAreaName",b:"ncrAreaDetailName",g:"ncrGsNumber",q:"ncrGsSeq"};
const slim=(op,x)=>{const o={o:op.id};for(const[k,f]of Object.entries(FIELDS)){const v=String(x[f]??"").trim();if(v)o[k]=v}return o};
const id=o=>[o.o,o.q,o.g,o.m,o.d,o.i,o.f,o.n].join("|");
const fresh=[];
async function range(op,a,b){ // 한 구간을 끝까지 받았을 때만 저장 대상으로 넘김
  const got=[];let total=0;
  for(let n=1;;n++){const p=await page(op,a,b,n);total=p.total;got.push(...p.rows);if(got.length>=total||!p.rows.length)break}
  if(got.length<total)throw new Error(`${a}~${b} 공시 ${total}건 중 ${got.length}건만 받았습니다`);
  const s=got.map(x=>slim(op,x));if(s.some(o=>!o.n))throw new Fatal("업체명 항목이 비어 있습니다. API 항목이 바뀌었는지 확인이 필요합니다");
  for(const o of s)fresh.push(o);
}
const meta=await read("meta.json",{ops:{}});let err="";
const live=OPS.map(op=>({op,st:{...(meta.ops[op.id]||{})}}));
const attempt=async(x,f)=>{try{await f();return true}catch(e){x.stop=true;if(e instanceof Limit)console.log(`${x.op.name}: ${e.message}. 다음 실행에서 이어 받습니다.`);else{err=e.message;console.error(`${x.op.name}: ${e.message}`)}return false}};
// 최근 공시부터 받고, 남은 호출로 과거를 한 달씩 거슬러 채움
for(const x of live){const{op,st}=x;let a=st.to?plus(st.to,-45):today.slice(0,6)+"01";if(a<FROM)a=FROM;const first=a;
  while(a<=today&&!x.stop){const e=monthEnd(a),b=e<today?e:today;if(await attempt(x,()=>range(op,a,b))){st.from??=first;if(b>(st.to||""))st.to=b;a=plus(b,1)}}}
for(let on=true;on;){on=false;for(const x of live){const{op,st}=x;if(x.stop||!st.to||st.from<=FROM)continue;
  const b=plus(st.from,-1);let a=b.slice(0,6)+"01";if(a<FROM)a=FROM;if(await attempt(x,()=>range(op,a,b))){st.from=a;on=true}}}
await mkdir(DIR,{recursive:true});
const by=new Map;for(const o of fresh){const k=shard(norm(o.n));if(!by.has(k))by.set(k,[]);by.get(k).push(o)}
let added=0;
for(const[k,list]of by){const f=k+".json",m=new Map((await read(f,[])).map(o=>[id(o),o])),n=m.size;for(const o of list)m.set(id(o),o);added+=m.size-n;
  await writeFile(DIR+f,"[\n"+[...m.entries()].sort((p,q)=>p[0]<q[0]?-1:1).map(e=>JSON.stringify(e[1])).join(",\n")+"\n]\n")}
const ops={...meta.ops};for(const{op,st}of live)if(st.to)ops[op.id]={name:op.name,from:st.from,to:st.to};
await writeFile(DIR+"meta.json",JSON.stringify({at:new Date().toISOString(),goal:FROM,count:(meta.count||0)+added,...(err?{err}:{}),ops},null,1)+"\n");
console.log(`호출 ${calls}회, 새 공시 ${added}건`);
if(err)process.exitCode=1;
