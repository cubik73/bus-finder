// Compare departures with bustimes.org pages saved as DIR/<atco>_<date>.html (time=09:00 or 17:00)
const fs=require('fs'),dir=process.argv[2],{Router:R}=require('../docs/router.js');
const N=R.load(JSON.parse(fs.readFileSync(__dirname+'/../docs/data/network.json')));let ok=0,miss=0,extra=0;
for(const f of fs.readdirSync(dir).filter(f=>f.endsWith('.html')).sort()){const[at,date,h]=f.replace('.html','').split('_');
 const rows=(fs.readFileSync(dir+'/'+f,'utf8').match(/<tr[^]*?<\/tr>/g)||[]).map(r=>(r.match(/<td[^]*?<\/td>/g)||[]).map(c=>c.replace(/<[^>]+>|\s+/g,' ').trim())).filter(c=>c.length>=3).map(c=>c[0].split(' ')[0]+' '+(c.at(-1).match(/\d\d:\d\d/)||c.join(' ').match(/\d\d:\d\d/)||[''])[0]);
 if(!rows.length){console.log(f,'no rows');continue}
 const last=rows.at(-1).split(' ')[1],s=N.S.find(s=>s.atco===at),mine=R.board(N,[s.id],date,+h*60,80).map(x=>x.p.route+' '+String((x.dep/60|0)%24).padStart(2,0)+':'+String(x.dep%60).padStart(2,0)).filter(x=>x.split(' ')[1]<last);
 const th=rows.filter(x=>x.split(' ')[1]<last),m=mine.slice(),mi=[];for(const x of th){const i=m.indexOf(x);if(i<0)mi.push(x);else{m.splice(i,1);ok++}}miss+=mi.length;extra+=m.length;
 if(mi.length||m.length)console.log(s.name,s.ind,date,'missing:',mi.join(', ')||'-','| extra:',m.join(', ')||'-');}
console.log({ok,miss,extra});
