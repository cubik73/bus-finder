// Tests live times with simulated buses: made-up positions on real trips, sent through the real Worker code as SIRI-VM XML.
const fs=require('fs'),path=require('path'),{Router:R}=require('../docs/router.js'),{Live:L}=require('../docs/live.js');
const N=R.load(JSON.parse(fs.readFileSync(path.join(__dirname,'../docs/data/network.json'))));
const d=new Date(Date.parse(N.built)+7*864e5);while(d.getUTCDay()!==2)d.setUTCDate(d.getUTCDate()+1);
const date=d.toISOString().slice(0,10),day=R.dayIndex(N,date);
// epoch seconds for a London clock time on that day
let zero=Date.parse(date+'T00:00Z')/1000;zero-=Math.round(L.clock(N,zero)-day*1440)*60;
const iso=m=>new Date((zero+m*60)*1000).toISOString().replace('.000Z','+00:00');
const xml=v=>`<Siri xmlns="http://www.siri.org.uk/siri" version="2.0"><ServiceDelivery><VehicleMonitoringDelivery>${v.map(b=>`<VehicleActivity><RecordedAtTime>${iso(b.now)}</RecordedAtTime><MonitoredVehicleJourney><LineRef>${b.line}</LineRef><DirectionRef>outbound</DirectionRef><PublishedLineName>${b.line}</PublishedLineName><OperatorRef>FYOR</OperatorRef><OriginRef>${b.from}</OriginRef>${b.code?'':`<OriginAimedDepartureTime>${iso(b.start)}</OriginAimedDepartureTime>`}<VehicleLocation><Longitude>${b.lon}</Longitude><Latitude>${b.lat}</Latitude></VehicleLocation></MonitoredVehicleJourney>${b.code?`<Extensions><VehicleJourney><Operational><TicketMachine><JourneyCode>${b.code}</JourneyCode></TicketMachine></Operational></VehicleJourney></Extensions>`:''}</VehicleActivity>`).join('')}</VehicleMonitoringDelivery></ServiceDelivery></Siri>`;
module.exports={N,day,date,zero,xml,R,L};
if(require.main===module)(async()=>{
 const W=(await import('data:text/javascript;base64,'+fs.readFileSync(path.join(__dirname,'../worker/src/index.js')).toString('base64'))).default;
 const assert=require('assert');let body='',calls=0,seen='',store=new Map(),code=200;
 global.caches={default:{match:async r=>store.get(r.url)?.clone(),put:async(r,x)=>{store.set(r.url,x)}}};
 global.fetch=async u=>{calls++;seen=String(u);return new Response(body,{status:code})};
 const ctx={waitUntil(){}},env={BODS_API_KEY:'k&y'},ask=(e=env,o='https://cubik73.github.io',p='/',m='GET')=>W.fetch(new Request('https://w.example'+p,{method:m,headers:{Origin:o}}),e,ctx);
 // Worker behaviour
 assert.equal((await ask({})).status,503);assert.equal((await ask(env,undefined,'/x')).status,404);assert.equal((await ask(env,undefined,'/','POST')).status,405);
 code=401;let r=await ask();assert.equal(r.status,502);assert(!(await r.text()).includes('k&y'));code=200;body='<html>';assert.equal((await ask()).status,502);
 body=xml([]);calls=0;r=await ask();assert.equal(r.status,200);assert.equal(r.headers.get('access-control-allow-origin'),'https://cubik73.github.io');assert(seen.includes('api_key=k%26y'));
 r=await ask(env,'https://evil.example');assert.equal(r.headers.get('access-control-allow-origin'),null);assert.equal(calls,1);
 // Matching: random trips, random stop, random lateness
 let seed=11;const rnd=n=>(seed=(seed*16807)%2147483647)%n,all=[];
 N.P.forEach(p=>p.trips.forEach(t=>{if(t.m[day]==='1'&&t.b>=300&&t.b<1380&&p.stops.length>9&&p.route!=='UN1')all.push([p,{b:t.b,dep:t.f.dep,arr:t.f.arr}])}));
 let ok=0,close=0,silent=0,wrong=[],n=0;const T0=Date.now();
 for(let q=0;q<400;q++){const[p,t]=all[rnd(all.length)],i=2+rnd(p.stops.length-5),late=rnd(25)-2,s=N.S[p.stops[i]],now=t.b+t.dep[i]+late,useCode=q%4===0;
  if(s.lat<53.8||s.lat>54.15||s.lon<-1.35||s.lon>-.75)continue;n++;
  store.clear();body=xml([{line:p.route,start:t.b,from:N.S[p.stops[0]].atco,lat:s.lat+(rnd(60)-30)/111320,lon:s.lon,now,code:useCode?String(t.b/60|0).padStart(2,0)+String(t.b%60).padStart(2,0):''}]);
  const live=await(await ask()).json(),secs=zero+now*60,x=L.index(N,live.buses,secs),st=L.status(N,x,day,p,t,i+1,day*1440+now);
  if(st&&st.state==='live'&&Math.abs(st.late-late)<=1)ok++;else if(st&&st.state==='live'&&Math.abs(st.late-late)<=4)close++;else if(!st)silent++;else wrong.push(`${p.route} ${s.name} late ${late} got ${JSON.stringify(st)}`);
  if(q===1){const far=L.index(N,[{...live.buses[0],lat:53.8,lon:-1.3}],secs);assert.notEqual(L.status(N,far,day,p,t,i+1,day*1440+now)?.state,'live');
   assert.equal(L.index(N,live.buses,secs+400).size,0);}}
 console.log({simulated:n,within1min:ok,within4min:close,silent,wrong:wrong.length,ms:Date.now()-T0});wrong.slice(0,12).forEach(w=>console.log(w));
 if(ok<n*.85||wrong.length>n*.02){console.error('Live check failed');process.exit(1);}
 // size: 300 buses must parse well inside the free plan's 10 ms
 const big=xml(Array.from({length:300},()=>({line:'1',start:540,from:'3290YYA00141',lat:53.95,lon:-1.08,now:545})));const M=await import('data:text/javascript;base64,'+fs.readFileSync(path.join(__dirname,'../worker/src/index.js')).toString('base64'));
 for(let k=0;k<3;k++)M.parse(big);const a=performance.now();M.parse(big);console.log('300 buses parsed in',(performance.now()-a).toFixed(1)+'ms');
})().catch(e=>{console.error(e);process.exit(1)});
