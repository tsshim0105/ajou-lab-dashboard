import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const ctx=vm.createContext({TextEncoder,Uint8Array,DataView,Blob});
for(const f of ['data-export.js','data-table.js','data-plot.js'])vm.runInContext(readFileSync(new URL('../'+f,import.meta.url),'utf8'),ctx);
const T=vm.runInContext('DataTable',ctx),E=vm.runInContext('DataExport',ctx);
function zipEntries(bytes){const out={};let i=0;const d=new DataView(bytes.buffer);while(d.getUint32(i,true)===0x04034b50){const n=d.getUint16(i+26,true),extra=d.getUint16(i+28,true),size=d.getUint32(i+18,true),start=i+30+n+extra;out[new TextDecoder().decode(bytes.slice(i+30,i+30+n))]=new TextDecoder().decode(bytes.slice(start,start+size));i=start+size;}return out;}
test('publication table has exactly three horizontal lines, no body grid, and grouped titles',()=>{const m=T.example(),s=T.svg(m);assert.equal((s.match(/<line /g)||[]).length,3);assert.equal((s.match(/Content \(wt%\)/g)||[]).length,1);assert.match(s,/22,646/);assert.match(s,/gmol⁻¹/);});
test('paste expands rows and columns, preserves textual numbers and rejects excess',()=>{const m={settings:{headerRows:1},rows:[['A'],['0']]};const p=T.pasted(m,'001\t2.50\nX\t<Y>',1,0);assert.equal(p.rows[1][0],'001');assert.equal(p.rows[2][1],'<Y>');assert.throws(()=>T.pasted(m,Array(13).fill('x').join('\t'),0,0));assert.throws(()=>T.normalize({settings:{headerRows:2},rows:[['A'],['B']]}));});
test('DOCX contains editable text, merged header cells, repeat headers and only intended borders',()=>{const m=T.example();m.rows[2][0]='한글 <A & B>';const files=zipEntries(T.docx(m)),xml=files['word/document.xml'];assert.ok(files['[Content_Types].xml']);assert.match(files['_rels/.rels'],/word\/document.xml/);assert.match(xml,/한글 &lt;A &amp; B&gt;/);assert.match(xml,/<w:gridSpan w:val="2"/);assert.match(xml,/<w:insideH w:val="nil"/);assert.equal((xml.match(/<w:tblHeader\/>/g)||[]).length,2);assert.equal((xml.match(/<w:tcBorders>/g)||[]).length,5);});
test('QTI exports numeric data, literal escaped text, dual axes and inward ticks without executable scripts',()=>{const p={names:['Time','A<1','Temp','B'],x2Index:2,data:[[0,1,20,3],[1,2,40,4]]},s=E.qti(p,{});assert.match(s,/<!DOCTYPE qti>/);assert.match(s,/data="0;1;"/);assert.match(s,/xAxis="3" yAxis="1"/);assert.match(s,/maj="3" majl="6" min="3" minl="4"/);assert.match(s,/A&lt;1/);assert.doesNotMatch(s,/<script[ >]/);assert.equal((s.match(/<curve /g)||[]).length,2);});
test('QTI legend anchors use the same canvas geometry as SVG, including outer margins',()=>{const P=vm.runInContext('DataPlot',ctx),p={names:['X','Very long legend label','X2','B'],x2Index:2,data:[[0,1,20,30],[10,20,40,80]]};for(const settings of [{},{legendX:0,legendY:0},{legendX:1,legendY:1},{legendX:.4,legendY:.3,width:1200,height:675,font:60,title:'Large title'}]){let g;P.svg(p,settings,v=>g=v);const q=E.qti(p,settings),item=q.match(/<item type="2" x="([^"]+)" y="([^"]+)"/);assert.ok(item);assert.ok(Math.abs(g.L+(+item[1]-g.xa)/(g.xb-g.xa)*g.pw-g.legendX)<1e-8);assert.ok(Math.abs(g.T+(g.yb-+item[2])/(g.yb-g.ya)*g.ph-g.legendY)<1e-8);assert.match(q,new RegExp(`<canvas x="${g.L}" y="${g.T}"`));}});
test('multi-level headers are bold in SVG and editable DOCX while body stays normal',()=>{const m=T.example();m.rows.splice(2,0,['unit','%','%','g/mol','g/mol']);m.settings.headerRows=3;const svg=T.svg(m);assert.match(svg,/font-weight="bold"[^>]*><tspan[^>]*>unit/);assert.match(svg,/font-weight="normal"[^>]*><tspan[^>]*>AA0/);assert.equal((svg.match(/<line /g)||[]).length,3);const xml=zipEntries(T.docx(m))['word/document.xml'];assert.equal((xml.match(/<w:tblHeader\/>/g)||[]).length,3);const trs=xml.match(/<w:tr>.*?<\/w:tr>/g);assert.ok(trs.slice(0,3).every(r=>r.includes('<w:b/>')));assert.ok(trs.slice(3).every(r=>!r.includes('<w:b/>')));});
test('range copy is rectangular in either drag direction and preserves blank cells',()=>{const R=vm.runInContext('SheetRange',ctx),b=R.bounds({r:2,c:2},{r:0,c:1});assert.equal(R.text([['a','001',''],['b','2','3'],['c','4','5']],b),'001\t\n2\t3\n4\t5');});
test('QTI preserves categorical labels, bar spacing and numeric X precision',()=>{const P=vm.runInContext('DataPlot',ctx),d=P.parse('Sample\tValue\nPristine\t10\nAA0\t20');const q=E.qti(d,{type:'bar'});assert.match(q,/type="1" table="HubData" col="XLabels0"/);assert.match(q,/data="Pristine;AA0;"/);assert.match(q,/from="0.5" to="2.5" step="1"/);const n=E.qti(P.parse('0\t1\n5\t2'),{xmin:'0.0',xmax:'5.0'});assert.match(n,/<axis id="2" on="1" type="0" format="1" prec="1"/);});

test('QTI uses centered horizontal category labels for lines',()=>{const P=vm.runInContext('DataPlot',ctx),q=E.qti(P.parse('Sample\tValue\n감자\t10\n고구마\t20'),{type:'lineonly'});assert.match(q,/type="1" table="HubData" col="XLabels0"/);assert.match(q,/<labels space="2"[^>]+align="0"\/>/);assert.doesNotMatch(q,/rot="-45"/);});
test('QTI preserves error bars as explicit editable lines without adding legend entries',()=>{
 const data={names:['X','A','dY'],data:[[1,10,2],[2,20,null]],errors:{2:{axis:'y',target:1}}};const q=E.qti(data,{});assert.match(q,/name="HubErrors"/);assert.equal((q.match(/<curve /g)||[]).length,4);assert.match(q,/from="4" to="5"/);const legend=q.match(/<item type="2"[^>]*text="([^"]*)"/)[1];assert.doesNotMatch(legend,/dY/);assert.match(legend,/A/);
});

test('QTI logarithmic axes and dragged legend retain the SVG geometry',()=>{
 const P=vm.runInContext('DataPlot',ctx),d=P.parse('1\t2\n10\t20\n100\t200');
 for(const xScale of ['linear','log'])for(const yScale of ['linear','log']){
 const s={xScale,yScale,legendX:.7,legendY:.2};let g;P.svg(d,s,v=>g=v);const q=E.qti(d,s),m=q.match(/<item type="2" x="([^"]+)" y="([^"]+)"/);
 assert.ok(Math.abs(g.L+P.fraction(+m[1],g.xa,g.xb,xScale)*g.pw-g.legendX)<1e-7);
 assert.ok(Math.abs(g.T+(1-P.fraction(+m[2],g.ya,g.yb,yScale))*g.ph-g.legendY)<1e-7);
 assert.equal((q.match(/<div [^>]*type="1"/g)||[]).length,(xScale==='log'?2:0)+(yScale==='log'?2:0));
 }
});

test('QTI hollow symbols preserve white interiors and colored outlines',()=>{const P=vm.runInContext('DataPlot',ctx),q=E.qti(P.parse('1\t2\n2\t3'),{type:'scatter',series:[{color:'#ff0000',fill:'hollow'}]});assert.match(q,/<symbol [^>]*lc="#ff0000"[^>]*brc="#ffffff"/);});

test('QTI preserves the three directional triangle symbols',()=>{const P=vm.runInContext('DataPlot',ctx);for(const [shape,style] of [['triangleDown',5],['triangleLeft',7],['triangleRight',8]])assert.match(E.qti(P.parse('1\t2\n2\t3'),{type:'scatter',series:[{shape,fill:'hollow'}]}),new RegExp('<symbol style="'+style+'"[^>]*brc="#ffffff"'));});

test('QTI native symbol IDs never use None for visible symbols; minor lengths are integers',()=>{const P=vm.runInContext('DataPlot',ctx);for(const [shape,id] of [['circle',1],['square',2],['diamond',3],['triangle',4],['triangleDown',5],['triangleLeft',7],['triangleRight',8],['cross',10]]){const q=E.qti(P.parse('1\t2\n2\t3'),{type:'scatter',xScale:'log',yScale:'log',series:[{shape}]});assert.match(q,new RegExp('<symbol style="'+id+'"'));for(const tick of q.matchAll(/<ticks [^>]*minl="([^"]+)"/g))assert.equal(tick[1],'4');}});

test('QTI keeps frame axes but disables top/right ticks and separates title/label fonts',()=>{
 const P=vm.runInContext('DataPlot',ctx),q=E.qti(P.parse('1\t2\n2\t3'),{font:40,tickFont:12});
 for(const [,id,body] of q.matchAll(/<axis id="(\d)"[^>]*>(.*?)<\/axis>/g)){
  assert.match(body,new RegExp('<ticks maj="'+(['1','3'].includes(id)?0:3)+'"'));
  assert.match(body,/<title [^>]*font="Arial,-1,40,/);
  if(['0','2'].includes(id))assert.match(body,/<labels [^>]*font="Arial,-1,12,/);
 }
});
