/* Daily archive for the FCV dashboard. Run by .github/workflows/snapshot.yml; no packages needed.
   Writes, in data/:
     latest.csv            every value held today (its older versions are in the git history)
     snapshots/DATE.csv    the full set, on the first day and each day when something changed
     changes.csv           each value a source added, revised or removed, with the date we saw it
     log.csv               one line per indicator per run
     status.json           summary read by the website
   A source that does not answer never deletes anything: its last known values are kept.
   This file is generated together with index.html, so both use the same countries, indicators and checks. */
import fs from 'node:fs';
const COUNTRIES=[
  {name:'Kenya',iso:'404',wb:'KEN',rw:'kenya',region:'Africa'},
  {name:'Guinea',iso:'324',wb:'GIN',rw:'guinea',region:'Africa'},
  {name:'Somalia',iso:'706',wb:'SOM',rw:'somalia',region:'Africa'},
  {name:'South Sudan',iso:'728',wb:'SSD',rw:'south-sudan',region:'Africa'},
  {name:'São Tomé & Príncipe',iso:'678',wb:'STP',rw:'sao-tome-and-principe',region:'Africa'},
  {name:'Burundi',iso:'108',wb:'BDI',rw:'burundi',region:'Africa'},
  {name:'CAR',iso:'140',wb:'CAF',rw:'central-african-republic',region:'Africa'},
  {name:'Mali',iso:'466',wb:'MLI',rw:'mali',region:'Africa'},
  {name:'Zimbabwe',iso:'716',wb:'ZWE',rw:'zimbabwe',region:'Africa'},
  {name:'Comoros',iso:'174',wb:'COM',rw:'comoros',region:'Africa'},
  {name:'Lebanon',iso:'422',wb:'LBN',rw:'lebanon',region:'Middle East/CIS'},
  {name:'Jordan',iso:'400',wb:'JOR',rw:'jordan',region:'Middle East/CIS'},
  {name:'Yemen',iso:'887',wb:'YEM',rw:'yemen',region:'Middle East/CIS'},
  {name:'Iran',iso:'364',wb:'IRN',rw:'iran',region:'Middle East/CIS'},
  {name:'Syria',iso:'760',wb:'SYR',rw:'syrian-arab-republic',region:'Middle East/CIS'},
  {name:'Palestine',iso:'275',wb:'PSE',rw:'occupied-palestinian-territory',region:'Middle East/CIS'},
  {name:'Armenia',iso:'051',wb:'ARM',rw:'armenia',region:'Middle East/CIS'},
  {name:'Papua New Guinea',iso:'598',wb:'PNG',rw:'papua-new-guinea',region:'Asia'},
  {name:'Timor-Leste',iso:'626',wb:'TLS',rw:'timor-leste',region:'Asia'},
  {name:'Solomon Islands',iso:'090',wb:'SLB',rw:'solomon-islands',region:'Asia'},
];
const UNHCR_CODE={GIN:'GUI',CAF:'CAR',ZWE:'ZIM',COM:'COI',LBN:'LEB',PSE:'GAZ',TLS:'TMP',SLB:'SOL'};
const MEASURES=[
  {id:'refugees',u:0,en:'Refugees (by origin)',ko:'난민 (출신국 기준)',unit:'people',trend:1,table:1,brief:1,chart:1},
  {id:'idps',u:1,en:'IDPs',ko:'국내실향민',unit:'people',trend:1,table:1,brief:1,chart:1},
  {id:'population',wb:'SP.POP.TOTL',en:'Population',ko:'인구',unit:'people',table:1,brief:1},
  {id:'water',wb:'SH.H2O.BASW.ZS',en:'Basic drinking water',ko:'기초 식수 이용률',unit:'% of population',trend:1,table:1,brief:1,chart:1},
  {id:'sanitation',wb:'SH.STA.BASS.ZS',en:'Basic sanitation',ko:'기초 위생시설 이용률',unit:'% of population',trend:1,table:1,brief:1},
  {id:'electricity',wb:'EG.ELC.ACCS.ZS',en:'Electricity access',ko:'전력 접근률',unit:'% of population',trend:1,table:1,brief:1},
  {id:'gdp_pc',wb:'NY.GDP.PCAP.CD',en:'GDP per capita',ko:'1인당 GDP',unit:'current US$',trend:1,table:1,brief:1},
  {id:'hospital_beds',wb:'SH.MED.BEDS.ZS',en:'Hospital beds per 1,000',ko:'인구 1천 명당 병상',unit:'per 1,000 people',brief:1},
  {id:'primary_enrolment',wb:'SE.PRM.ENRR',en:'Primary enrolment (gross)',ko:'초등 총취학률',unit:'% gross',brief:1},
  {id:'gov_effectiveness',wb:'GOV_WGI_GE_EST',en:'Government effectiveness',ko:'정부 효과성',unit:'score, about -2.5 to +2.5',trend:1,table:1,brief:1},
  {id:'political_stability',wb:'GOV_WGI_PV_EST',en:'Political stability',ko:'정치적 안정성',unit:'score, about -2.5 to +2.5',trend:1,table:1,brief:1,chart:1},
  {id:'corruption_control',wb:'GOV_WGI_CC_EST',en:'Control of corruption',ko:'부패 통제',unit:'score, about -2.5 to +2.5',brief:1},
  {id:'rule_of_law',wb:'GOV_WGI_RL_EST',en:'Rule of law',ko:'법치',unit:'score, about -2.5 to +2.5',brief:1}
];
/* ══ DATA CHECKS ══ shared by the website and the daily archive (snapshot.mjs).
   Input: one entry per indicator
     {id, ok, saved?, seen:[ISO3], series:{ISO3:{year:value}}, zeros:{ISO3:[year]}, latest:{ISO3:{value,year}}}
   Output: flags {rule, level, iso, id, year, current, en, ko}
     level 'fault'  = the data probably reached us wrongly
     level 'review' = unusual or old; may well be real
   A pass means "nothing unusual found". It does not prove that the source is right. */
const CHECK_LIMITS={staleYears:5,peopleRatio:2,peopleMin:10000,gdpRatio:1.5,pctPoints:15,score:1};
const CHECK_RULES=[
  {id:'source',en:'Source answered',ko:'자료원 응답',how:'Each indicator was received from its source today'},
  {id:'coverage',en:'All countries present',ko:'국가 누락',how:'All 20 countries are in the answer, even when their value is empty'},
  {id:'range',en:'Possible value',ko:'가능한 값의 범위',how:'Shares are 0–100%, scores −3.5 to +3.5, counts not negative'},
  {id:'stale',en:'Recent enough',ko:'자료의 나이',how:`The latest value is at most ${CHECK_LIMITS.staleYears} years old`},
  {id:'jump',en:'No sudden change',ko:'급격한 변화',how:'People: doubled or halved in a year. GDP: up by half or down by a third. Shares: 15 points. Scores: 1 point'},
  {id:'zero',en:'Zero is not a gap',ko:'0과 미보고 구분',how:'An IDP figure does not turn into 0, which UNHCR also uses for “no figure”'},
  {id:'cross',en:'Fits the population',ko:'인구와의 비교',how:'Refugees plus IDPs do not exceed the population'}
];
const checkKind=m=>/^%/.test(m.unit)?'pct':/^score/.test(m.unit)?'score':m.id==='gdp_pc'?'gdp':m.unit==='people'?'people':'other';
function runChecks(data,measures,countries,thisYear){
  const flags=[],L=CHECK_LIMITS,num=v=>Math.abs(v)>=1000?Math.round(v).toLocaleString('en-US'):String(+v.toFixed(2));
  const D=Object.fromEntries(data.map(d=>[d.id,d]));
  measures.forEach(m=>{
    const d=D[m.id];if(!d)return;
    const add=(rule,level,iso,year,en,ko)=>flags.push({rule,level,iso,id:m.id,year,current:year==null||year===d.latest?.[iso]?.year,en:`${m.en}: ${en}`,ko:`${m.ko}: ${ko}`});
    if(d.saved)add('source','fault',null,null,'the source did not answer; a saved copy is shown','자료원이 응답하지 않아 저장해 둔 값을 표시함');
    if(!d.ok){add('source','fault',null,null,'the source did not answer','자료원이 응답하지 않음');return}
    if(d.seen)countries.filter(c=>!d.seen.includes(c.wb)).forEach(c=>add('coverage','fault',c.wb,null,'country missing from the source’s answer','자료원의 응답에서 국가가 빠짐'));
    const kind=checkKind(m);
    countries.forEach(({wb:iso})=>{
      const s={...(d.series[iso]||{})},last=d.latest[iso];
      if(last)s[last.year]=last.value;
      const ys=Object.keys(s).map(Number).sort((a,b)=>a-b);
      ys.forEach(y=>{
        const v=s[y],hi=m.id==='primary_enrolment'?200:kind==='pct'?100:kind==='score'?3.5:Infinity,lo=kind==='score'?-3.5:0;
        if(!Number.isFinite(v)||v<lo-1e-9||v>hi+1e-6)add('range','fault',iso,y,`${num(v)} in ${y} is outside the possible range`,`${y}년 값 ${num(v)}이(가) 가능한 범위를 벗어남`);
        const p=s[y-1];if(p==null)return;
        const big=(r,min)=>Math.max(v,p)>=min&&(Math.min(v,p)<=0||Math.max(v,p)/Math.min(v,p)>=r);
        const jump=kind==='pct'?Math.abs(v-p)>=L.pctPoints:kind==='score'?Math.abs(v-p)>=L.score:kind==='people'?big(L.peopleRatio,L.peopleMin):kind==='gdp'?big(L.gdpRatio,0):false;
        if(jump)add('jump','review',iso,y,`large change, ${num(p)} in ${y-1} to ${num(v)} in ${y}`,`급격한 변화, ${y-1}년 ${num(p)} → ${y}년 ${num(v)}`);
      });
      if(last&&thisYear-last.year>L.staleYears)add('stale','review',iso,last.year,`latest value is from ${last.year}`,`최신 값이 ${last.year}년 자료임`);
      (d.zeros?.[iso]||[]).forEach(y=>{if(s[y-1]>0){
        add('zero','review',iso,y,`${num(s[y-1])} in ${y-1}, then 0 in ${y}; treated as not reported`,`${y-1}년 ${num(s[y-1])} → ${y}년 0; 미보고로 처리함`);
        if(y===d.zeroYear)flags[flags.length-1].current=true;
      }});
    });
  });
  const R=D.refugees,I=D.idps,P=D.population;
  if(R?.ok&&I?.ok&&P?.ok)countries.forEach(({wb:iso})=>{
    const p=P.latest[iso]?.value,t=(R.latest[iso]?.value||0)+(I.latest[iso]?.value||0);
    if(p&&t>p)flags.push({rule:'cross',level:'fault',iso,id:'population',year:P.latest[iso].year,current:true,
      en:`Refugees plus IDPs (${num(t)}) exceed the population (${num(p)})`,ko:`난민과 국내실향민의 합(${num(t)})이 인구(${num(p)})보다 많음`});
  });
  return flags;
}

const NOW=new Date(),DATE=NOW.toISOString().slice(0,10),THIS_YEAR=NOW.getUTCFullYear(),FROM=2015,DIR='data';

if(process.argv.includes('--verify')){          // last workflow step: a red run makes GitHub notify the owner
  const s=JSON.parse(fs.readFileSync(`${DIR}/status.json`,'utf8'));
  if(s.failed.length){console.error('No answer for: '+s.failed.join(', '));process.exit(1)}
  console.log('All sources answered.');process.exit(0);
}
async function getJSON(url){
  for(let i=0;;i++){
    try{
      const r=await fetch(url,{signal:AbortSignal.timeout(40000),headers:{accept:'application/json'}});
      if(!r.ok)throw new Error('HTTP '+r.status);
      return await r.json();
    }catch(e){if(i>=2)throw e;await new Promise(f=>setTimeout(f,3000*(i+1)))}
  }
}
const num=v=>typeof v==='number'&&Number.isFinite(v);
async function worldBank(m){
  const base=`https://api.worldbank.org/v2/country/${COUNTRIES.map(c=>c.wb).join(';')}/indicator/${m.wb}?format=json`;
  const read=async q=>{const d=await getJSON(base+q);if(!Array.isArray(d)||!Array.isArray(d[1])||d[0].pages>1)throw new Error('Unexpected answer');return d[1]};
  const [hist,last]=[await read(`&date=${FROM}:${THIS_YEAR}&per_page=1000`),await read('&mrnev=1&per_page=100')];
  const series={},latest={};
  hist.forEach(i=>{if(num(i.value))(series[i.countryiso3code]??={})[+i.date]=i.value});
  last.forEach(i=>{if(num(i.value))latest[i.countryiso3code]={value:i.value,year:+i.date}});
  return{id:m.id,ok:true,seen:[...new Set(hist.map(i=>i.countryiso3code))],series,latest,zeros:{}};
}
async function unhcr(ms){
  const codes=COUNTRIES.map(c=>UNHCR_CODE[c.wb]||c.wb).join(',');
  const d=await getJSON(`https://api.unhcr.org/population/v1/population/?limit=1000&yearFrom=${FROM}&yearTo=${THIS_YEAR}&coo=${codes}&columns[]=refugees&columns[]=idps`);
  if(!Array.isArray(d.items)||!d.items.length||d.maxPages>1)throw new Error('Unexpected answer');
  const years={};d.items.forEach(i=>(years[i.year]??={})[i.coo_iso]=i);
  const desc=Object.keys(years).map(Number).sort((a,b)=>b-a);
  // comparison year: the last one with all 20 countries, otherwise the fullest one
  const full=desc.find(y=>COUNTRIES.every(c=>years[y][c.wb]))??desc.reduce((a,b)=>Object.keys(years[b]).length>Object.keys(years[a]).length?b:a);
  return ms.map(m=>{
    const o={id:m.id,ok:true,seen:Object.keys(years[full]),series:{},partial:{},latest:{},zeros:{},zeroYear:full};
    desc.forEach(y=>Object.entries(years[y]).forEach(([iso,i])=>{
      const raw=i[m.id],v=raw==null||raw===''||raw==='-'?null:Number(raw);if(!num(v))return;
      if(y>full){(o.partial[iso]??={})[y]=v;return}
      if(m.id==='idps'&&v===0){(o.zeros[iso]??=[]).push(y);return}
      (o.series[iso]??={})[y]=v;if(y===full)o.latest[iso]={value:v,year:y};
    }));
    return o;
  });
}

/* ── fetch ── */
const errors={},data=[],us=MEASURES.filter(m=>!m.wb);
const miss=(m,e)=>{errors[m.id]=e.message;data.push({id:m.id,ok:false,series:{},latest:{},zeros:{}})};
try{data.push(...await unhcr(us))}catch(e){us.forEach(m=>miss(m,e))}
for(const m of MEASURES.filter(m=>m.wb)){try{data.push(await worldBank(m))}catch(e){miss(m,e)}}

/* ── flat rows: key iso|indicator|year → [value, status] ── */
const now=new Map(),put=(iso,id,y,v,s)=>now.set(`${iso}|${id}|${y}`,[v,s]);
data.filter(d=>d.ok).forEach(d=>COUNTRIES.forEach(({wb:iso})=>{
  Object.entries(d.series[iso]||{}).forEach(([y,v])=>put(iso,d.id,y,v,'ok'));
  const l=d.latest[iso];if(l)put(iso,d.id,l.year,l.value,'ok');
  Object.entries(d.partial?.[iso]||{}).forEach(([y,v])=>put(iso,d.id,y,v,'partial_year'));
  (d.zeros[iso]||[]).forEach(y=>put(iso,d.id,y,0,'zero_not_reported'));
}));

/* ── compare with the last run ── */
fs.mkdirSync(`${DIR}/snapshots`,{recursive:true});
const file=n=>`${DIR}/${n}`,read=n=>fs.existsSync(file(n))?fs.readFileSync(file(n),'utf8').trim().split(/\r?\n/).slice(1).filter(Boolean).map(l=>l.split(',')):null;
const before=read('latest.csv'),old=new Map((before||[]).map(([iso,id,y,v,s])=>[`${iso}|${id}|${y}`,[+v,s]]));
const failed=new Set(data.filter(d=>!d.ok).map(d=>d.id)),changes=[];
const same=(a,b)=>Math.abs(a-b)<=1e-9*Math.max(1,Math.abs(a),Math.abs(b));
old.forEach((o,k)=>{
  const [iso,id,y]=k.split('|');
  if(failed.has(id)){now.set(k,o);return}
  const n=now.get(k);
  if(!n)changes.push([DATE,iso,id,y,'removed',o[0],'',o[1],'']);
  else if(!same(o[0],n[0])||o[1]!==n[1])changes.push([DATE,iso,id,y,'revised',o[0],n[0],o[1],n[1]]);
});
// an indicator held for the first time is a starting point, not a change made by the source
const known=new Set([...old.keys()].map(k=>k.split('|')[1]));
now.forEach((n,k)=>{const [iso,id,y]=k.split('|');if(!old.has(k)&&known.has(id))changes.push([DATE,iso,id,y,'added','',n[0],'',n[1]])});

/* ── write ── */
const HEAD='iso3,indicator,year,value,status\n';
const body=HEAD+[...now].map(([k,v])=>[...k.split('|'),...v]).sort((a,b)=>a[0].localeCompare(b[0])||a[1].localeCompare(b[1])||a[2]-b[2]).map(r=>r.join(',')).join('\n')+'\n';
const grew=[...now.keys()].some(k=>!old.has(k));
if(now.size){
  fs.writeFileSync(file('latest.csv'),body);
  if(changes.length||grew)fs.writeFileSync(file(`snapshots/${DATE}.csv`),body);
}
const append=(n,head,rows)=>{if(!fs.existsSync(file(n)))fs.writeFileSync(file(n),head+'\n');if(rows.length)fs.appendFileSync(file(n),rows.map(r=>r.join(',')).join('\n')+'\n')};
append('changes.csv','date_seen,iso3,indicator,year,change,old_value,new_value,old_status,new_status',changes);
const flags=runChecks(data,MEASURES,COUNTRIES,THIS_YEAR);
append('log.csv','run_utc,indicator,answered,values_held,added,revised,removed,flags,error',MEASURES.map(m=>{
  const c=t=>changes.filter(x=>x[2]===m.id&&x[4]===t).length;
  return[NOW.toISOString(),m.id,failed.has(m.id)?'no':'yes',[...now.keys()].filter(k=>k.split('|')[1]===m.id).length,c('added'),c('revised'),c('removed'),flags.filter(f=>f.id===m.id).length,(errors[m.id]||'').replace(/[,\r\n]/g,' ')];
}));
const days=[...new Set(read('log.csv').map(r=>r[0].slice(0,10)))],all=read('changes.csv');
fs.writeFileSync(file('status.json'),JSON.stringify({
  lastRun:NOW.toISOString(),firstDay:days[0],days:days.length,values:now.size,failed:[...failed],
  changes:{added:all.filter(r=>r[4]==='added').length,revised:all.filter(r=>r[4]==='revised').length,removed:all.filter(r=>r[4]==='removed').length,
    recent:all.filter(r=>r[4]!=='added').slice(-40).reverse().map(([date,iso,id,year,kind,from,to])=>({date,iso,id,year:+year,kind,from:from===''?null:+from,to:to===''?null:+to}))},
  flags
},null,1)+'\n');
console.log(`${DATE}: ${now.size} values, ${changes.length} changes, ${flags.length} flags, ${failed.size} indicators without an answer`);
