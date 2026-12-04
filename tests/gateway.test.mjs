import test from 'node:test';import assert from 'node:assert/strict';import {gatewayRequest,mountDashboardText} from '../server/gateway.mjs';
const env={NISML_GATEWAY_SECRET:'test-secret'},input={method:'GET',path:'/api/data',email:'student@example.test',id:'id1',origin:'https://nisml.ajou.ac.kr'};
const req=(i=input,key='test-secret')=>new Request('https://backend.test/__nisml_gateway',{method:'POST',headers:{Authorization:'Bearer '+key},body:JSON.stringify(i)});
test('bridge rejects absent or wrong secrets and malformed identities',async()=>{for(const r of [req(input,''),req({...input,email:''}),req({...input,path:'//evil.test/'}),req({...input,origin:'https://evil.test'})])assert.equal((await gatewayRequest(r,env)).status,403)});
test('bridge keeps authenticated identity and scopes mounted paths',async()=>{const r=await gatewayRequest(req(),env);assert.equal(r.url,'https://nisml.ajou.ac.kr/api/data');assert.equal(r.headers.get('oai-authenticated-user-id'),'homepage:id1');assert.equal(r.headers.get('oai-authenticated-user-email'),input.email);const html=mountDashboardText("fetch('/api/data');register('/service-worker.js',{scope:'/'})");assert.match(html,/dashboard\/api\/data/);assert.match(html,/scope:'\/dashboard\/'/)});
test('bridge carries mutations with same-origin CSRF headers',async()=>{const r=await gatewayRequest(req({...input,method:'PUT',body:'{"version":1}'}),env);assert.equal(r.headers.get('Origin'),input.origin);assert.equal(r.headers.get('X-Lab-Request'),'1');assert.equal(await r.text(),'{"version":1}')});

test('bridge allows shared graph/table IDs for owner mutations without widening other routes',async()=>{for(const kind of ['graph','table'])for(const method of ['PUT','DELETE']){const path='/api/library/'+kind+'/shared_12345678-1234-1234-1234-123456789abc';const r=await gatewayRequest(req({...input,path,method,body:'{}'}),env);assert.ok(r instanceof Request);assert.equal(new URL(r.url).pathname,path);assert.equal(r.headers.get('oai-authenticated-user-email'),input.email);}for(const path of ['/api/library/graph/shared_bad','/api/library/graph/shared_12345678-1234-1234-1234-123456789abc/other','/api/private_123'])assert.equal((await gatewayRequest(req({...input,path}),env)).status,403);});

test('bridge allows account-owned artifact UUIDs',async()=>{for(const kind of ['graph','table'])assert.ok(await gatewayRequest(req({...input,path:'/api/library/'+kind+'/12345678-1234-1234-1234-123456789abc',method:'PUT',body:'{}'}),env) instanceof Request);});

test('shared hosted-route validator permits folder moves and folder edits but rejects malformed paths',async()=>{
 const uuid='12345678-1234-1234-1234-123456789abc';
 for(const kind of ['graph','table'])for(const path of ['/api/library/folders/'+kind,'/api/library/folders/'+kind+'/'+uuid,'/api/library/filing/'+kind+'/'+uuid,'/api/library/filing/'+kind+'/shared_'+uuid]){
  for(const method of ['GET','POST','PUT','DELETE'])assert.ok(await gatewayRequest(req({...input,path,method,body:'{}'}),env) instanceof Request,path);
 }
 for(const path of ['/api/library/filing/graph/shared_bad','/api/library/folders/graph/'+uuid+'/extra','/api/library/filing/other/'+uuid,'/api/library/folders/graph/shared_'+uuid])assert.equal((await gatewayRequest(req({...input,path,method:'PUT',body:'{}'}),env)).status,403,path);
});
