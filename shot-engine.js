/* Conservative 2-D rim-crossing estimator. Coordinates in rim widths, y positive down. */
(function(root){
class ShotEngine{
 constructor(){this.reset()}
 reset(){this.prev=null;this.path=[];this.cross=null;this.cooldown=-Infinity}
 update(p,t){
  const events=[];const finish=(event)=>{this.cross=null;this.path=[];this.cooldown=t+550;events.push(event)};
  if(this.cross&&t-this.cross.t>220)finish('uncertain');
  if(!p){if(this.prev&&t-this.prev.t>150){this.prev=null;this.path=[];if(this.cross)finish('uncertain')}return events}
  if(!Number.isFinite(p.x)||!Number.isFinite(p.y))return events;
  const old=this.prev;this.prev={...p,t};
  if(t<this.cooldown)return events;
  if(!old||t-old.t>150||t<=old.t){this.path=[this.prev];return events}
  const dt=(t-old.t)/1000,dx=p.x-old.x,dy=p.y-old.y;
  const badSize=p.size&&old.size&&(p.size/old.size>2.3||old.size/p.size>2.3);
  if(badSize||Math.hypot(dx,dy)>Math.max(.34,17*dt)){
   if(this.cross)finish('uncertain');this.path=[this.prev];return events
  }
  this.path.push(this.prev);this.path=this.path.filter(q=>t-q.t<=400).slice(-12);
  if(this.cross){
   if(dy<-.07||Math.abs(p.x)>.47){finish('uncertain');return events}
   // Require another observation moving below the rim, not a single guessed crossing.
   if(dy>.015&&p.y>=.19&&p.y<=1.15&&Math.abs(p.x)<=.38){finish('make')}
   return events
  }
  if(old.y<0&&p.y>=0&&dy>.025){
   const x=old.x+(p.x-old.x)*(-old.y)/dy;
   const above=this.path.slice(0,-1).filter(q=>q.y<-.09&&Math.abs(q.x)<1.05);
   const first=above.reduce((a,b)=>!a||b.y<a.y?b:a,null),last=above[above.length-1];
   const consistent=above.length>=2&&first.y<-.27&&last.t>first.t&&last.y-first.y>.06&&t-first.t<=360;
   if(consistent&&Math.abs(x)<=.37&&Math.abs(p.x)<=.43){this.cross={t};}
   else if(consistent){finish('uncertain')}
  }
  return events
 }
}
root.ShotEngine=ShotEngine;if(typeof module!=='undefined')module.exports=ShotEngine;
})(typeof window!=='undefined'?window:globalThis);