import fs from 'node:fs'; import * as THREE from 'three';
globalThis.window ??= globalThis; globalThis.document ??= {createElementNS:()=>({addEventListener(){},removeEventListener(){},set src(v){},style:{}})};
console.warn=()=>{};
const {FBXLoader}=await import('three/examples/jsm/loaders/FBXLoader.js');
const b=fs.readFileSync(process.argv[2]);
const r=new FBXLoader().parse(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),''); r.updateMatrixWorld(true);
const v=new THREE.Vector3();
for(const n of process.argv.slice(3)){const o=r.getObjectByName(n),p=o.geometry.attributes.position,N=p.count;const map=new Map(),id=new Int32Array(N),pos=[];
 for(let i=0;i<N;i++){v.fromBufferAttribute(p,i).applyMatrix4(o.matrixWorld);const k=v.toArray().map(x=>Math.round(x*200)).join();let q=map.get(k);if(q===undefined){q=pos.length;map.set(k,q);pos.push(v.clone())}id[i]=q}
 const par=pos.map((_,i)=>i),find=i=>{while(par[i]!==i){par[i]=par[par[i]];i=par[i]}return i};
 for(let i=0;i<N;i+=3){const a=find(id[i]);par[find(id[i+1])]=a;par[find(id[i+2])]=a}
 const cs=new Map();for(let i=0;i<N;i+=3){const a=find(id[i]);let c=cs.get(a);if(!c)cs.set(a,c={t:0,b:new THREE.Box3()});c.t++;for(let j=0;j<3;j++)c.b.expandByPoint(pos[id[i+j]])}
 console.log('\n'+n,cs.size,'components');[...cs.values()].filter(c=>c.b.max.x>0).sort((a,b)=>b.t-a.t).slice(0,9).forEach(c=>console.log('  t',c.t,'x',c.b.min.x.toFixed(1),c.b.max.x.toFixed(1),'y',c.b.min.y.toFixed(1),c.b.max.y.toFixed(1),'z',c.b.min.z.toFixed(1),c.b.max.z.toFixed(1)));}
