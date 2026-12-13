/* Local rim-zone estimator; tuned against a private mini-hoop test video. */
(function(root){
class ShotEngine{
constructor(){this.reset()}
reset(){this.path=[];this.prev=null;this.cooldown=-Infinity;this.nearAt=-Infinity;this.aboveAt=-Infinity;this.nearPoint=null}
update(p,t){
if(!p){if(this.prev&&t-this.prev.t>160){this.prev=null;this.path=[];this.nearAt=this.aboveAt=-Infinity;this.nearPoint=null}return []}
if(!Number.isFinite(p.x)||!Number.isFinite(p.y))return [];
const old=this.prev;this.prev={...p,t};if(t<this.cooldown)return [];
const gap=old?t-old.t:Infinity,badSize=old&&p.size&&old.size&&(p.size/old.size>2.5||old.size/p.size>2.5);
if(!old||gap>160||gap<=0||badSize||Math.hypot(p.x-old.x,p.y-old.y)>Math.max(.35,18*gap/1000)){this.path=[];this.nearAt=this.aboveAt=-Infinity;this.nearPoint=null}
const dy=old?p.y-old.y:0;this.path.push(this.prev);this.path=this.path.filter(q=>t-q.t<=750);
if(Math.abs(p.x)>1.3&&p.y>-.2){this.nearAt=this.aboveAt=-Infinity;this.nearPoint=null;return []}
if(p.y<-.12&&p.y> -2.2&&Math.abs(p.x)<1.65)this.aboveAt=t;
if(t-this.aboveAt<700){if(Math.abs(p.x)<=.46&&p.y>=-.35&&p.y<=.25){this.nearAt=t;this.nearPoint=this.prev}else if(old&&gap<=150&&old.y<0&&p.y>=0&&dy>.02){const x=old.x+(p.x-old.x)*(-old.y)/dy;if(Math.abs(x)<=.36){this.nearAt=t;this.nearPoint={x,y:0,t}}}}
if(t-this.nearAt<500&&t-this.aboveAt<750&&Math.abs(p.x)<=.46&&p.y>=.27&&p.y<1.4&&dy>.025&&this.path.length>=3&&this.path.some(q=>q.y<-.12&&Math.abs(q.x)<1.65)){this.cooldown=t+800;this.path=[];this.nearAt=this.aboveAt=-Infinity;this.nearPoint=null;return ['make']}
return []
}}
root.ShotEngine=ShotEngine;if(typeof module!=='undefined')module.exports=ShotEngine;
})(typeof window!=='undefined'?window:globalThis);