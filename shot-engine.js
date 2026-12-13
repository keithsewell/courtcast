/* CourtCast local shot-state engine. Input coordinates are normalized to the calibrated rim width. */
(function(root){
class ShotEngine{
constructor(){this.reset()}
reset(){this.prev=null;this.shot=null;this.cooldown=-Infinity;this.lastSeen=-Infinity}
update(p,t){
 const events=[];
 if(this.shot&&t-this.shot.start>1500){events.push('uncertain');this.shot=null;this.cooldown=t+250}
 if(!p){if(this.shot&&t-this.lastSeen>260){events.push('uncertain');this.shot=null;this.cooldown=t+250}if(t-this.lastSeen>240)this.prev=null;return events}
 const prev=this.prev;this.prev={...p,t};this.lastSeen=t;
 if(!prev||t-prev.t>240||t<=prev.t){return events}
 const dt=(t-prev.t)/1000,dy=p.y-prev.y,dx=p.x-prev.x;
 if(Math.hypot(dx,dy)>Math.max(.40,14*dt)){if(this.shot){events.push('uncertain');this.shot=null;this.cooldown=t+250}return events}
 if(!this.shot&&t>=this.cooldown&&prev.y<-.23&&p.y<-.10&&Math.abs(p.x)<.9&&dy>0.012){
 this.shot={start:t,above:2,crossed:false,below:0};return ['attempt']}
 const s=this.shot;if(!s)return events;
 if(p.y<-.10&&dy>0&&Math.abs(p.x)<.9)s.above++;
 if(!s.crossed&&prev.y<0&&p.y>=0&&s.above>=2&&dy>0){
 const crossing=prev.x+(p.x-prev.x)*(-prev.y)/(p.y-prev.y);
 if(Math.abs(crossing)>.38){this.shot=null;this.cooldown=t+450;return ['miss']}
 s.crossed=true;s.crossTime=t;
 }
 if(s.crossed){
 if(p.y>0.05&&p.y<.85&&Math.abs(p.x)<.46&&dy>0)s.below++;
 if(s.below>=2&&p.y>=.24){this.shot=null;this.cooldown=t+600;return ['make']}
 if(Math.abs(p.x)>.62||p.y<-.12||t-s.crossTime>450){this.shot=null;this.cooldown=t+450;return ['uncertain']}
 }else if(p.y>.25||Math.abs(p.x)>1.15){this.shot=null;this.cooldown=t+450;return ['miss']}
 return events;
}
}
root.ShotEngine=ShotEngine;
if(typeof module!=='undefined')module.exports=ShotEngine;
})(typeof window!=='undefined'?window:globalThis);