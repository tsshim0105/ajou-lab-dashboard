import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {createWorker,fresh} from '../server/worker.mjs';import {validateSharedArtifact} from '../server/library-sharing.mjs';
const A='owner@example.test',B='student@example.test',C='other@example.test';
function setup(){const db=new DatabaseSync(':memory:');db.exec('CREATE TABLE lab_state(id INTEGER PRIMARY KEY,version INTEGER,payload TEXT)');const state=fresh();state.students=[B,C];state.studentNames={[B]:'Student B',[C]:'Student C'};db.prepare('INSERT INTO lab_state VALUES(1,0,?)').run(JSON.stringify(state));const wrap=(sql,args=[])=>({bind(...a){return wrap(sql,a)},async run(){const r=db.prepare(sql).run(...args);return {meta:{changes:Number(r.changes)}}},async first(){return db.prepare(sql).get(...args)||null},async all(){return {results:db.prepare(sql).all(...args)}}});const env={ADMIN_EMAIL:A,DB:{prepare:sql=>wrap(sql),batch:async statements=>{db.exec('BEGIN');try{const result=[];for(const s of statements)result.push(await s.run());db.exec('COMMIT');return result}catch(e){db.exec('ROLLBACK');throw e}}}};const worker=createWorker('test');return {db,async call(email,path,method='GET',body,csrf=true){return worker.fetch(new Request('https://lab.example/api/library/'+path,{method,headers:{...(email?{'oai-authenticated-user-id':'id-'+email,'oai-authenticated-user-email':email}:{}),...(method==='GET'?{}:{'Content-Type':'application/json',...(csrf?{'Origin':'https://lab.example','X-Lab-Request':'1'}:{})})},...(body?{body:JSON.stringify(body)}:{})}),env)}};}
const graph={name:'Graph',parsed:{names:['X','Y','dY'],data:[[0,1,.1],[1,2,.2]],errors:{2:{axis:'y',target:1}}},settings:{type:'line',width:400,height:400,hideLegend:true,legendX:.2,series:[{color:'#123456'}]}};
const table={name:'Table',model:{settings:{headerRows:1,width:960},rows:[['Name','Value'],['A','10']]}};
test('graphs and tables deliver only to selected approved accounts, independently, with idempotent retries',async()=>{const f=setup();for(const [kind,artifact] of [['graph',graph],['table',table]]){
 const body={kind,artifact,recipients:[B,C],requestId:'request-'+kind+'-123'};assert.equal((await f.call(A,'share','POST',body)).status,200);assert.equal((await f.call(A,'share','POST',body)).status,200);
 const b=await (await f.call(B,kind)).json(),c=await (await f.call(C,kind)).json(),a=await (await f.call(A,kind)).json();assert.equal(b.items.length,1);assert.equal(c.items.length,1);assert.equal(a.items.length,0);const item=b.items[0];assert.equal(item.sharedBy,'교수님');assert.equal(item.name,artifact.name);
 assert.equal((await f.call(C,kind+'/'+item.id,'PUT',{revision:1,artifact})).status,404);assert.equal((await f.call(A,kind+'/'+item.id,'DELETE',{revision:1})).status,404);
 assert.equal((await f.call(B,kind+'/'+item.id,'PUT',{revision:1,artifact:{...artifact,name:'Changed'}})).status,200);assert.equal((await f.call(B,kind+'/'+item.id,'PUT',{revision:1,artifact})).status,409);
 assert.equal((await (await f.call(C,kind)).json()).items[0].name,artifact.name);assert.equal((await f.call(B,kind+'/'+item.id,'DELETE',{revision:2})).status,200);assert.equal((await (await f.call(B,kind)).json()).items.length,0);assert.equal((await (await f.call(C,kind)).json()).items.length,1);
 }});
test('membership, recipient validation and CSRF apply to both artifact types',async()=>{const f=setup();assert.equal((await f.call(null,'members')).status,401);assert.equal((await f.call('unknown@example.test','members')).status,403);const members=await (await f.call(B,'members')).json();assert.deepEqual(members.members.map(m=>m.email),[A,C]);for(const [kind,artifact] of [['graph',graph],['table',table]]){const body={kind,artifact,recipients:[C],requestId:'valid-request-id'};assert.equal((await f.call(B,'share','POST',body,false)).status,403);assert.equal((await f.call(B,'share','POST',{...body,recipients:[C,'unknown@example.test']})).status,403);assert.equal((await (await f.call(C,kind)).json()).items.length,0);assert.equal((await f.call(B,'share','POST',body)).status,200);}
 const state=JSON.parse(f.db.prepare('SELECT payload FROM lab_state').get().payload);state.students=[B];f.db.prepare('UPDATE lab_state SET payload=?').run(JSON.stringify(state));assert.equal((await f.call(C,'graph')).status,403);});
test('validation preserves data/style/error columns but drops forged ownership and markup metadata',()=>{const clean=validateSharedArtifact('graph',{...graph,recipient:C,id:'evil',settings:{...graph.settings,html:'<script>'}});assert.deepEqual(clean.parsed.errors,graph.parsed.errors);assert.equal(clean.settings.hideLegend,true);assert.equal(clean.settings.html,undefined);assert.equal(clean.recipient,undefined);assert.throws(()=>validateSharedArtifact('graph',{...graph,parsed:{...graph.parsed,data:[[0,1,-2]]}}));assert.throws(()=>validateSharedArtifact('table',{...table,model:{...table.model,rows:[['only header']]}}));assert.throws(()=>validateSharedArtifact('graph',{...graph,settings:{width:99999999}}));});
test('shared graphs preserve symbol fill and normalized title positions',()=>{const clean=validateSharedArtifact('graph',{...graph,settings:{...graph.settings,series:[{fill:'hollow',shape:'triangle'}],titlePositions:{x:{x:.6,y:.9},y:{x:.1,y:.4}}}});assert.equal(clean.settings.series[0].fill,'hollow');assert.deepEqual(clean.settings.titlePositions,{x:{x:.6,y:.9},y:{x:.1,y:.4}});});

test('sharing keeps each new directional symbol',()=>{for(const shape of ['triangleDown','triangleLeft','triangleRight'])assert.equal(validateSharedArtifact('graph',{...graph,settings:{series:[{shape,fill:'hollow'}]}}).settings.series[0].shape,shape);});

test('personal graphs and tables belong to authenticated accounts across sessions; imports never overwrite or resurrect',async()=>{const f=setup();for(const [kind,artifact] of [['graph',graph],['table',table]]){const id=crypto.randomUUID(),body={id,artifact,owner:B};assert.equal((await f.call(B,kind,'POST',body,false)).status,403);assert.equal((await f.call(null,kind,'POST',body)).status,401);assert.equal((await f.call(C,kind,'POST',body)).status,409);assert.equal((await f.call(B,kind,'POST',body)).status,200);assert.equal((await f.call(B,kind,'POST',body)).status,200);assert.equal((await (await f.call(A,kind)).json()).items.length,0);let item=(await (await f.call(B,kind)).json()).items[0];assert.equal(item.id,id);assert.equal(item.revision,1);assert.equal((await f.call(C,kind+'/'+id,'PUT',{revision:1,artifact})).status,404);assert.equal((await f.call(C,kind,'POST',{id,artifact})).status,409);assert.equal((await f.call(B,kind+'/'+id,'PUT',{revision:1,artifact:{...artifact,name:'New'}})).status,200);assert.equal((await f.call(B,kind+'/'+id,'PUT',{revision:1,artifact})).status,409);assert.equal((await f.call(B,kind,'POST',{...body,import:true})).status,200);item=(await (await f.call(B,kind)).json()).items[0];assert.equal(item.name,'New');assert.equal(item.revision,2);assert.equal((await f.call(B,kind+'/'+id,'DELETE',{revision:2})).status,200);const tombstone=await (await f.call(B,kind,'POST',{...body,import:true})).json();assert.equal(tombstone.deleted,true);assert.equal((await (await f.call(B,kind)).json()).items.length,0);assert.equal((await f.call(B,kind,'POST',body)).status,409);}});

test('folder names and filing are account-owned and isolated between graphs and tables',async()=>{
 const f=setup();
 for(const [kind,artifact] of [['graph',graph],['table',table]]){
  const item=crypto.randomUUID();await f.call(B,kind,'POST',{id:item,artifact});
  assert.equal((await f.call(B,'folders/'+kind,'POST',{name:'내 실험'},false)).status,403);
  const created=await f.call(B,'folders/'+kind,'POST',{name:'내 실험'});assert.equal(created.status,200);const {id}=await created.json();
  assert.equal((await f.call(B,'folders/'+kind,'POST',{name:'내 실험'})).status,409);
  assert.equal((await f.call(B,'folders/'+kind,'POST',{name:'미분류'})).status,400);
  assert.equal((await f.call(B,'folders/'+kind,'POST',{name:' '.repeat(10)})).status,400);
  assert.equal((await f.call(C,'folders/'+kind,'POST',{name:'내 실험'})).status,200);
  assert.equal((await f.call(C,'filing/'+kind+'/'+item,'PUT',{folder:id})).status,404);
  const other=crypto.randomUUID();await f.call(C,kind,'POST',{id:other,artifact});
  assert.equal((await f.call(C,'filing/'+kind+'/'+other,'PUT',{folder:id})).status,404);
  assert.equal((await f.call(B,'filing/'+kind+'/'+item,'PUT',{folder:id,owner:C})).status,409);
  assert.equal((await f.call(B,'filing/'+kind+'/'+item,'PUT',{folder:id})).status,200);
  assert.equal((await f.call(B,'folders/'+kind+'/'+id,'PUT',{name:'측정 결과',revision:1})).status,200);
  assert.equal((await f.call(B,'folders/'+kind+'/'+id,'PUT',{name:'오래된 변경',revision:1})).status,409);
  let view=await(await f.call(B,'folders/'+kind)).json();assert.equal(view.folders[0].name,'측정 결과');assert.equal(view.assignments[item],id);
  assert.deepEqual((await(await f.call(A,'folders/'+kind)).json()).folders,[]);
  assert.equal((await f.call(B,kind+'/'+item,'PUT',{revision:1,artifact:{...artifact,name:'Edited'}})).status,200);
  assert.equal((await(await f.call(B,'folders/'+kind)).json()).assignments[item],id);
  assert.equal((await f.call(B,'folders/'+kind+'/'+id,'DELETE',{revision:1})).status,409);
  assert.equal((await f.call(B,'folders/'+kind+'/'+id,'DELETE',{revision:2})).status,200);
  view=await(await f.call(B,'folders/'+kind)).json();assert.deepEqual(view.assignments,{});assert.equal(view.folders.length,0);
  const items=(await(await f.call(B,kind)).json()).items;assert.equal(items.length,1);assert.equal(items[0].name,'Edited');assert.equal(items[0].revision,2);
 }
});
test('shared graph and table copies always start unclassified without sender folder metadata',async()=>{
 const f=setup();for(const [kind,artifact] of [['graph',graph],['table',table]]){
  const own=crypto.randomUUID();await f.call(B,kind,'POST',{id:own,artifact});
  const {id:folder}=await(await f.call(B,'folders/'+kind,'POST',{name:'학생별 정리'})).json();await f.call(B,'filing/'+kind+'/'+own,'PUT',{folder});
  const {id:recipientFolder}=await(await f.call(C,'folders/'+kind,'POST',{name:'학생별 정리'})).json();
  await f.call(B,'share','POST',{kind,artifact:{...artifact,folderId:folder,folder},recipients:[C],requestId:'folder-share-'+kind});
  const item=(await(await f.call(C,kind)).json()).items[0];assert.equal(item.folder,undefined);assert.equal(item.folderId,undefined);
  assert.deepEqual((await(await f.call(C,'folders/'+kind)).json()).assignments,{});
  await f.call(C,'filing/'+kind+'/'+item.id,'PUT',{folder:recipientFolder});
  await f.call(C,kind+'/'+item.id,'PUT',{revision:1,artifact:{...artifact,name:'Recipient edit'}});
  assert.equal((await(await f.call(C,'folders/'+kind)).json()).assignments[item.id],recipientFolder);
  await f.call(C,'filing/'+kind+'/'+item.id,'PUT',{folder:null});assert.deepEqual((await(await f.call(C,'folders/'+kind)).json()).assignments,{});
  assert.equal((await(await f.call(B,'folders/'+kind)).json()).assignments[own],folder);
 }
});
test('folder routes reject nonmembers and cannot file into the other artifact type',async()=>{
 const f=setup();assert.equal((await f.call(null,'folders/graph')).status,401);assert.equal((await f.call('outsider@example.test','folders/graph')).status,403);
 const {id:folder}=await(await f.call(B,'folders/graph','POST',{name:'임의의 이름'})).json();const item=crypto.randomUUID();await f.call(B,'table','POST',{id:item,artifact:table});assert.equal((await f.call(B,'filing/table/'+item,'PUT',{folder})).status,404);
 assert.equal((await f.call(C,'folders/graph/'+folder,'DELETE',{revision:1})).status,404);
 assert.equal((await(await f.call(B,'folders/table')).json()).folders.length,0);
});
