// Проверяем размеры проката независимо от габарита обработанной детали.
const X = require('../src/xtcut.js'), C = require('../src/calc.js');
const ST = global.STEP = require('../src/step.js'), I = global.IGES = require('../src/iges.js');
const S2 = require('../src/step2iges.js'), G = require('./gen_step.js');
const rotations = [null, G.rot([1,2,3],0.7), G.rot([-2,1,0.5],2.1)];
function makeSection(a,b,t,R,depths,split) {
  const section = G.sections.rect(a,b,t,R), lp = section.loops[0];
  const point = (s,ang) => [s.c[0]+R*Math.cos(ang),s.c[1]+R*Math.sin(ang)];
  for (let k=0; k<4; k++) {
    if (!depths[k]) continue;
    const prev=lp[(2*k+7)%8], next=lp[2*k+1], line=lp[2*k];
    const angle=Math.acos(1-depths[k]/R);
    prev.a1-=angle; next.a0+=angle;
    prev.b=line.a=point(prev,prev.a1);
    next.a=line.b=point(next,next.a0);
  }
  // Один и тот же профиль после экспорта из САПР может иметь разное число граней.
  if (split) section.loops[0]=lp.flatMap((s,i)=>{
    if (i>1) return [s];
    if (s.t==='L') {
      const mid=s.a.map((v,j)=>(v+s.b[j])/2);
      return [{...s,b:mid},{...s,a:mid}];
    }
    const angle=(s.a0+s.a1)/2, mid=point(s,angle);
    return [{...s,b:mid,a1:angle},{...s,a:mid,a0:angle}];
  });
  return section;
}
let count=0, errors=[];
for (const [a,b,t,R,depths,split=false,expected=[a,b]] of [
  [40,40,4,8,[0.2],true], [60,40,3,6,[0,0.15],true],
  [40,40,4,8,[0.1,0,0.2]], [80,50,4,8,[0.2,0.25]],
  [100,60,5,10,[0.1,0.3,0.2,0.15]], [30,20,2,4,[0,0,0,0.1]],
  [40,39.8,4,8,[],true], [60.3,39.7,3.5,7,[]],
  [40,40,4,8,[1],false,[40,39]], [50,50,3,6,[]]
]) {
  for (const [i,rot] of rotations.entries()) {
    const sec=makeSection(a,b,t,R,depths,split);
    const {bytes,cut}=G.build(sec,800,{rot,seed:i+2,shift:[-231,77,93]});
    for(const [format,model] of [['STEP',ST.toModel(bytes)],['IGES',I.toModel(S2.convert(bytes))]]) {
      count++;
      const r=X.analyzeModel(model), p=r.prof, summary=C.summarize(r,'both');
      if (p.type!=='rect' || p.a!==expected[0] || p.b!==expected[1] || p.t!==t ||
          Math.abs(r.length-800)>0.01 || summary.pierces!==2 || Math.abs(summary.total-cut)>0.03)
        errors.push({format,i,a,b,t,depths,profile:r.profile,cut:summary.total,expectedCut:cut});
    }
  }
}
console.log('Проверка номинала труб:',count,'ошибок:',errors.length);
if(errors.length) throw Error(JSON.stringify(errors.slice(0,10)));
