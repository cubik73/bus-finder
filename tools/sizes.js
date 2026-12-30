// Refuse new data that has lost a lot of buses or places: usually a broken download. Usage: sizes.js OLDDIR NEWDIR
const fs=require('fs'),[,,A,B]=process.argv,rd=(d,f)=>fs.existsSync(d+'/'+f)?JSON.parse(fs.readFileSync(d+'/'+f)):null;
// buses in the first full week of each operator with a meaningful service
const week=n=>{const c={};n.patterns.forEach(p=>{const op=n.routes[p[0]][1];for(let i=2;i<p[5].length;i+=3)c[op]=(c[op]||0)+[...n.masks[p[5][i]].slice(8,15)].filter(x=>x==='1').length});return c};
const o=week(rd(A,'network.json')),n=week(rd(B,'network.json'));let bad=false;
for(const k in o){console.log(k,o[k],'->',n[k]||0);if(o[k]>=300&&(n[k]||0)<o[k]*.5)bad=true;}
const p=rd(A,'places.json'),q=rd(B,'places.json');if(q){console.log('places',p.length,'->',q.length);if(q.length<p.length*.8)bad=true;}
if(bad){console.error('Too much is missing, so the current data stays');process.exit(1);}
