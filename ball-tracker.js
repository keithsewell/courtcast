/* Fast calibrated color + motion candidate detector. No ML download. */
(function(root){
class BallTracker{
constructor(){this.hue=25;this.sat=.42;this.prev=null;this.last=null;this.missing=0}
reset(){this.prev=null;this.last=null;this.missing=0}
static hsv(r,g,b){let hi=Math.max(r,g,b),lo=Math.min(r,g,b),d=hi-lo;let h=d?(hi===r?((g-b)/d+6)%6:hi===g?(b-r)/d+2:(r-g)/d+4)*60:0;return [h,hi?d/hi:0,hi/255]}
calibrate(data){let h=[],s=[];for(let i=0;i<data.length;i+=4){let p=BallTracker.hsv(data[i],data[i+1],data[i+2]);if(p[1]>.20&&p[2]>.15){h.push(p[0]);s.push(p[1])}}if(h.length<3)return false;let a=0,b=0;for(const n of h){a+=Math.cos(n*Math.PI/180);b+=Math.sin(n*Math.PI/180)}this.hue=(Math.atan2(b,a)*180/Math.PI+360)%360;this.sat=s.sort((a,b)=>a-b)[s.length>>1];this.reset();return true}
detect(data,w,h,rw){
const n=w*h,mask=new Uint8Array(n),motion=new Uint8Array(n),q=new Int32Array(n),prev=this.prev;this.prev=new Uint8ClampedArray(data);if(!prev||prev.length!==data.length)return null;
for(let j=0,i=0;j<n;j++,i+=4){const r=data[i],g=data[i+1],b=data[i+2],hi=Math.max(r,g,b),lo=Math.min(r,g,b),d=hi-lo;if(hi<40||d<20||d/hi<Math.max(.19,this.sat*.45))continue;const hue=(hi===r?((g-b)/d+6)%6:hi===g?(b-r)/d+2:(r-g)/d+4)*60,delta=Math.abs(hue-this.hue);if(Math.min(delta,360-delta)>26)continue;mask[j]=1;motion[j]=Math.abs(r-prev[i])+Math.abs(g-prev[i+1])+Math.abs(b-prev[i+2])>36?1:0}
let best=null,bestRank=-Infinity;
for(let i=0;i<n;i++){if(!mask[i])continue;let head=0,tail=1,sx=0,sy=0,minx=w,miny=h,maxx=0,maxy=0,m=0;q[0]=i;mask[i]=0;while(head<tail){const k=q[head++],x=k%w,y=(k/w)|0;sx+=x;sy+=y;m+=motion[k];minx=Math.min(minx,x);maxx=Math.max(maxx,x);miny=Math.min(miny,y);maxy=Math.max(maxy,y);if(x>0&&mask[k-1]){mask[k-1]=0;q[tail++]=k-1}if(x<w-1&&mask[k+1]){mask[k+1]=0;q[tail++]=k+1}if(y>0&&mask[k-w]){mask[k-w]=0;q[tail++]=k-w}if(y<h-1&&mask[k+w]){mask[k+w]=0;q[tail++]=k+w}}
const bw=maxx-minx+1,bh=maxy-miny+1,diam=Math.max(bw,bh),fill=tail/(bw*bh),ratio=bw/bh,moving=m/tail;if(tail<5||diam<Math.max(3,rw*.13)||diam>rw*.95||ratio<.43||ratio>2.3||fill<.30||moving<.13)continue;
const p={x:sx/tail,y:sy/tail,size:diam,score:Math.min(.99,.35+fill*.3+moving*.3)};const distance=this.last?Math.hypot(p.x-this.last.x,p.y-this.last.y)/rw:0;const rank=fill+moving*.8-Math.abs(Math.log(ratio))*.5-Math.abs(diam/rw-.46)*.7-Math.min(2,distance)*.22;if(rank>bestRank){bestRank=rank;best=p}}
if(best){this.last=best;this.missing=0}else if(++this.missing>5)this.last=null;return best
}}
root.BallTracker=BallTracker;if(typeof module!=='undefined')module.exports=BallTracker;
})(typeof window!=='undefined'?window:globalThis);