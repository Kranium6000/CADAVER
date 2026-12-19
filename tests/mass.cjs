const T=require("../ui/three.min.js"),V=T.Vector3,assert=require("node:assert/strict");
const s=require("fs").readFileSync("ui/app.js","utf8");
const {solids,motionPlan,approach,recoil}=new Function("T","V","fx",
 s.slice(s.indexOf("function minJerk"),s.indexOf("// Area-weighted STL"))+
 s.slice(s.indexOf("function solids("),s.indexOf("function settle("))+
 "return {solids,motionPlan,approach,recoil}")(T,V,{stiff:100,damp:100,force:100});
function merge(...items){
 const g=new T.BufferGeometry();
 g.setAttribute("position",new T.Float32BufferAttribute(items.flatMap(item=>Array.from(item.attributes.position.array)),3));
 return g;
}
const box=(x,h)=>new T.BoxGeometry(20,40,h).toNonIndexed().translate(x,0,h/2);
const lid=box(80,3),old=merge(box(0,20),lid),next=merge(lid,box(0,40));
const plan=motionPlan(old,next,.6);
assert.equal(plan.length,1);
assert.deepEqual(plan[0].b.com.toArray(),[0,0,20]);
assert.ok(plan[0].velocity.z>0);
const before=old.attributes.position.array,after=next.attributes.position.array;
const temp=before.slice();
approach(plan,before,temp,.5);
assert.equal(Math.max(...temp.filter((_,i)=>i%3===2)),30);
assert.deepEqual(temp.slice(108),before.slice(108));
const out=after.slice(),motion=recoil(plan,after,.6,0);
motion.apply(out,.035);
assert.deepEqual(out.slice(0,108),after.slice(0,108));
assert.notDeepEqual(out,after);
motion.apply(out,.58);assert.deepEqual(out,after);
const diagonal=motionPlan(merge(box(10,32)),merge(box(-5,12).translate(0,6,0)),.45);
assert.deepEqual(diagonal[0].delta.toArray(),[-15,6,-10]);
assert.ok(motionPlan(old,next,1)[0].velocity.z>motionPlan(old,next,0)[0].velocity.z);
const pyramid=new T.ConeGeometry(10,12,4).toNonIndexed().translate(100,30,-40);
assert.ok(solids(pyramid)[0].com.distanceTo(new V(100,27,-40))<1e-5);
assert.equal(motionPlan(old,merge(box(-3,24),box(83,4)),.6).length,2);
