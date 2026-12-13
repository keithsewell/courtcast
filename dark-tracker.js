/* Fixed-camera, dark-ball background subtraction. */
(function(root){
class DarkTracker{
 constructor(){this.reset()}
 reset(){this.bg=null}
 detect(data,w,h,rw){const n=w*h,g=new Float32Array(n),mask=new Uint8Array(n),q=new Int32Array(n);for(let j=0,i=0;j<n;j++,i+=4)g[j]=.299*data[i]+.587*data[i+1]+.114*data[i+2];if(!this.bg||this.bg.length!==n){this.bg=g;return null}for(let i=0;i<n;i++){mask[i]=this.bg[i]-g[i]>35&&g[i]<80?1:0;this.bg[i]+=.025*(g[i]-this.bg[i])}let best=null,rankBest=-Infinity;for(let i=0;i<n;i++){if(!mask[i])continue;let head=0,tail=1,sx=0,sy=0,minx=w,miny=h,maxx=0,maxy=0;q[0]=i;mask[i]=0;while(head<tail){let k=q[head++],x=k%w,y=k/w|0;sx+=x;sy+=y;minx=Math.min(minx,x);maxx=Math.max(maxx,x);miny=Math.min(miny,y);maxy=Math.max(maxy,y);if(x>0&&mask[k-1]){mask[k-1]=0;q[tail++]=k-1}if(x<w-1&&mask[k+1]){mask[k+1]=0;q[tail++]=k+1}if(y>0&&mask[k-w]){mask[k-w]=0;q[tail++]=k-w}if(y<h-1&&mask[k+w]){mask[k+w]=0;q[tail++]=k+w}}let bw=maxx-minx+1,bh=maxy-miny+1,size=Math.max(bw,bh),fill=tail/(bw*bh),ratio=bw/bh;if(tail<12||size<rw*.24||size>rw*.8||ratio<.43||ratio>2.3||fill<.32)continue;let rank=fill-Math.abs(Math.log(ratio))*.5-Math.abs(size/rw-.42)*.6;if(rank>rankBest){rankBest=rank;best={x:sx/tail,y:sy/tail,size,score:fill}}}return best}
}
root.DarkTracker=DarkTracker;if(typeof module!=='undefined')module.exports=DarkTracker;
})(typeof window!=='undefined'?window:globalThis);