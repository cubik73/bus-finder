// Independent check: a plain connection scan (max 3 buses ignored) must never beat, nor be beaten by, the planner's rules.
const fs=require('fs'),{Router:R}=require('../docs/router.js');
const N=R.load(JSON.parse(fs.readFileSync((process.argv[2]||__dirname+'/../docs/data')+'/network.json')));
// the first Tuesday at least a week after the data was built
const D=new Date(Date.parse(N.built)+7*864e5);while(D.getUTCDay()!==2)D.setUTCDate(D.getUTCDate()+1);
const date=D.toISOString().slice(0,10),d=R.dayIndex(N,date);let bad=0,trips=0,n=0,none=0,more=0;
const conn=[];N.P.forEach(p=>p.trips.forEach((t,ti)=>[-1,0,1].forEach(o=>{if(t.m[d+o]!=='1')return;const b=t.b+o*1440,id=trips++;
 for(let i=0;i<p.stops.length-1;i++)conn.push([b+t.f.dep[i],b+t.f.arr[i+1],p.stops[i],p.stops[i+1],id,p.noOn.has(i),p.noOff.has(i+1),i]);})));
conn.sort((a,b)=>a[0]-b[0]||a[4]-b[4]||a[7]-b[7]);
let seed=7;const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647;
const near=N.S.filter(s=>s.lat>53.88&&s.lat<54.05&&s.lon>-1.2&&s.lon<-.95);
for(let q=0;q<250;q++){const a=near[rnd()*near.length|0],b=near[rnd()*near.length|0],t0=420+(rnd()*840|0);if(R.metres(a.lat,a.lon,b.lat,b.lon)<1500)continue;n++;const pace=['slow','average','fast'][q%3];
 const ready=new Float64Array(N.S.length).fill(1e9),on=new Set(),eg=new Map();
 N.S.forEach(s=>{const w=R.walkMins(R.metres(a.lat,a.lon,s.lat,s.lon),pace),e=R.walkMins(R.metres(b.lat,b.lon,s.lat,s.lon),pace);if(w<=10)ready[s.id]=t0+w;if(e<=10)eg.set(s.id,e);});
 let best=1e9;for(const c of conn){if(c[0]<t0)continue;if(!on.has(c[4])&&!(ready[c[2]]<=c[0]&&!c[5]))continue;on.add(c[4]);if(c[6])continue;
  if(eg.has(c[3]))best=Math.min(best,c[1]+eg.get(c[3])*1.5);ready[c[3]]=Math.min(ready[c[3]],c[1]+2);N.foot[c[3]].forEach(([s,m])=>{const w=R.walkMins(m,pace);ready[s]=Math.min(ready[s],c[1]+w+2);});}
 const r=R.plan(N,{from:a,to:b,date,time:t0,by:'leave',walk:10,pace});
 for(const o of r.options){let t=o.leave+o.wIn;if(o.leave<t0)bad++;for(const l of o.legs){const x=(l===o.legs[0]?0:(l.walk||0)+2);if(l.dep<t+x||l.arr<l.dep)bad++;t=l.arr;}}
 if(!r.options.length){none++;if(best<1300)console.log('missed',a.name,b.name,t0,best);continue;}
 const got=Math.min(...r.options.map(o=>o.arr+o.wOut*.5));if(got<best-.01){bad++;console.log('impossible',a.name,b.name,t0,got,best);}if(got>best+10)more++,console.log('slower',a.name,'>',b.name,t0,got,best);}
console.log({pairs:n,bad,none,slowerThan10:more});
if(bad||n<200||none>n*.2||more>n*.03){console.error('Planner check failed');process.exit(1);}
