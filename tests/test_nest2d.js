const assert = require('node:assert/strict');
const N = require('../src/nest2d.js');
const box = (x,y,w,h) => [[x,y],[x+w,y],[x+w,y+h],[x,y+h]];
const eps = 1e-6;
const parts = [
  { id:'plate', qty:23, polys:[box(-5,12,27,13)], cut:80, pierces:1, rect:true },
  { id:'bracket', qty:11, polys:[[[0,0],[45,0],[45,8],[9,8],[9,32],[0,32]]],
    cut:154, pierces:1, solids:[box(0,0,45,8),box(0,8,9,24)] },
  { id:'frame', qty:3, polys:[box(0,0,73,53),box(6,6,61,41)], cut:456, pierces:2,
    solids:[box(0,0,73,6),box(0,47,73,6),box(0,6,6,41),box(67,6,6,41)] },
  { id:'oversize', qty:2, polys:[box(0,0,500,500)] }
];
function bounds(poly,[a,b,c,d,e,f]) {
  const xs=poly.map(([x,y])=>a*x+c*y+e), ys=poly.map(([x,y])=>b*x+d*y+f);
  return [Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)];
}
// Проверяем реальное расстояние между участками металла независимо от растровых масок.
function verify(opt) {
  const result=N.nest(parts,opt), counts=new Map(parts.map(p=>[p.id,0]));
  assert.deepEqual(result.unplaced.map(u=>[u.id,u.n]),[['oversize',2]]);
  for(const sheet of result.sheets) {
    let cut=0,pierces=0;
    const previous=[];
    for(const item of sheet.items) {
      const part=parts.find(p=>p.id===item.id);
      counts.set(item.id,counts.get(item.id)+sheet.count);
      cut+=part.cut; pierces+=part.pierces;
      assert(opt.mirror || !item.mir);
      assert(opt.rotStep ? item.ang%opt.rotStep===0 : item.ang===0);
      const filled=opt.mode==='rect'||!part.solids||(!opt.holes&&part.polys.length>1);
      const blocks=(filled?[part.polys[0]]:part.solids).map(poly=>bounds(poly,item.m));
      for(const [x,y,right,top] of blocks) {
        assert(Math.min(x,y,opt.W-right,opt.H-top)>=opt.margin-eps);
        for(const [x0,y0,x1,y1] of previous) {
          const dx=Math.max(x0-right,x-x1), dy=Math.max(y0-top,y-y1);
          assert(dx>=-eps||dy>=-eps);
          assert(Math.hypot(Math.max(0,dx),Math.max(0,dy))>=opt.gap-eps);
        }
      }
      previous.push(...blocks);
    }
    assert.equal(sheet.pierces,pierces);
    assert.equal(sheet.cut,cut);
    assert(Math.abs(sheet.usedX-Math.max(...previous.map(b=>b[2])))<eps);
  }
  for(const p of parts.slice(0,3)) assert.equal(counts.get(p.id),p.qty);
}
let cases=0;
for(const [W,H] of [[120,80],[167.4,113.8],[220,125]])
  for(const mode of ['rect','shape']) for(const gap of [0,1.5,5])
    for(const margin of [0,2.1]) for(const rotStep of [0,90]) for(const mirror of [false,true])
      for(const holes of mode==='shape'?[false,true]:[false]) {
        verify({W,H,mode,gap,margin,rotStep,mirror,holes}); cases++;
      }
console.log('Смешанные партии:',cases);
for(const [w,h,W,H,qty,margin,shared] of [[50,50,100.2,100.2,4,0.1,200],[20,70,140,100,10,0,660]]) {
  const part={id:'rect',qty,polys:[box(0,0,w,h)],rect:true,cut:2*(w+h)};
  const result=N.nest([part],{W,H,margin,gap:5,mode:'rect',common:true,rotStep:90});
  assert.equal(result.sheets.length,1);
  const sheet=result.sheets[0];
  assert.equal(sheet.items.length,qty);
  assert(Math.abs(sheet.shared-shared)<eps);
  assert(Math.abs(sheet.cut-(qty*part.cut-shared))<eps);
}
const rounded=[[0,0],[12,-0.04],[24,0],[25,1],[25,12],[24,13],[1,13],[0,12]];
const batch=[{id:'square',qty:10003,polys:[box(0,0,20,20)],rect:true}];
for(const mode of ['rect','shape']) {
  const r=N.nest([{id:'edge',qty:3,polys:[rounded]}],{W:100,H:60,margin:5,gap:2,rotStep:0,mode});
  assert.equal(r.sheets[0].items.length,3);
  for(const item of r.sheets[0].items) assert(bounds(rounded,item.m)[1]>=5-eps);
  for(const [W,H,capacity] of [[110,88,20],[220,110,50],[110,88,20]]) {
    const result=N.nest(batch,{W,H,mode,gap:2,margin:1,rotStep:90});
    assert.deepEqual(result.unplaced,[]);
    assert.deepEqual(result.sheets.map(s=>[s.count,s.items.length]),[[10000/capacity,capacity],[1,3]]);
    for(const sheet of result.sheets) for(const item of sheet.items) {
      const [x,y,right,top]=bounds(batch[0].polys[0],item.m);
      assert(Math.min(x,y,W-right,H-top)>=1-eps);
    }
  }
}
for(const holes of [false,true]) {
  const r=N.nest([parts[2],parts[0]].map(p=>({...p,qty:1})),{W:75,H:55,mode:'shape',holes,gap:2,margin:1,rotStep:0});
  assert.deepEqual(r.unplaced,[]);
  assert.equal(r.sheets.length,holes?1:2);
}
