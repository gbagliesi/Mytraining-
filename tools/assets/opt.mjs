import {NodeIO} from '@gltf-transform/core';import {ALL_EXTENSIONS} from '@gltf-transform/extensions';import {dedup,prune,resample,textureCompress,quantize,weld} from '@gltf-transform/functions';import sharp from 'sharp';import fs from 'fs';
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS);const out='/home/user/Mytraining-/public/models';fs.mkdirSync(out,{recursive:true});
const KEEP=['eyeBlinkLeft','eyeBlinkRight','jawOpen','mouthSmile'];
const R={Idle:'idle',Walk:'walk',Run:'run','Coach: clap and point':'clap','Thumbs up':'thumbs','Talk with gestures':'talk',Wave:'wave',Cheer:'cheer'};
for(const f of fs.readdirSync('raw')){const n=f.replace('.glb','');const d=await io.read('raw/'+f);
 for(const m of d.getRoot().listMeshes()){const names=m.getExtras().targetNames||[];
  for(const p of m.listPrimitives()){const t=p.listTargets();const by={};t.forEach((x,i)=>{by[names[i]]=x});t.forEach(x=>p.removeTarget(x));
   if(names.length){for(const k of KEEP){const x=by[k];if(!x)throw k;x.setAttribute('NORMAL',null);p.addTarget(x)}}
   if(n=='giulia'||n=='atleta_f'){const pos=p.getAttribute('POSITION');if(p.getIndices().getCount()/3===3436){const c=new Float32Array(pos.getCount()*4);let lo=0;for(let i=0;i<pos.getCount();i++){const y=pos.getElement(i,[])[1];const dark=y<1.1;lo+=dark;const v=dark?.035:1;c.set([v,dark?.04:v,dark?.05:v,1],i*4)}
     p.setAttribute('COLOR_0',d.createAccessor().setType('VEC4').setArray(c).setBuffer(d.getRoot().listBuffers()[0]));console.log(n,'tinted',lo,pos.getCount())}}}
  if(names.length){m.setWeights(KEEP.map(()=>0));m.setExtras({targetNames:KEEP})}}
 for(const nd of d.getRoot().listNodes())if(nd.getWeights().length)nd.setWeights([]);
 for(const a of d.getRoot().listAnimations()){a.setName(R[a.getName()]||a.getName());for(const c of a.listChannels())if(c.getTargetPath()==='weights')c.dispose()}
 await d.transform(resample(),prune(),dedup(),weld(),textureCompress({encoder:sharp,targetFormat:'webp',resize:[1024,1024],quality:82}),quantize({quantizePosition:14,quantizeColor:8}));
 await io.write(`${out}/${n}.glb`,d);console.log(n,(fs.statSync(`${out}/${n}.glb`).size/1e6).toFixed(2),'MB',d.getRoot().listAnimations().map(a=>a.getName()).join())}
