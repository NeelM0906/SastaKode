// Two matching layers crossfade without moving the horizon or the lookout.
function paintLookout(canvas, night) {
  const width=canvas.clientWidth, height=canvas.clientHeight;
  if(!width || !height) return;
  const W=canvas.width=Math.round(Math.min(1040,width*.72));
  const H=canvas.height=Math.round(W*height/width);
  const c=canvas.getContext('2d'), narrow=width<=700;
  const pick=(light,dark)=>night?dark:light;
  let seed=38091;
  const rand=()=>((seed=(1664525*seed+1013904223)>>>0)/4294967296);
  const round=Math.round, u=Math.min(H/490,W/540);
  const box=(x,y,w,h,color)=>{
    c.fillStyle=color; c.fillRect(round(x),round(y),Math.max(1,round(w)),Math.max(1,round(h)));
  };
  function line(x,y,X,Y,color,weight=1){
    const n=Math.ceil(Math.max(Math.abs(X-x),Math.abs(Y-y)))||1;
    for(let i=0;i<=n;i++)box(x+(X-x)*i/n,y+(Y-y)*i/n,weight,weight,color);
  }
  function disc(x,y,r,color){
    for(let i=-round(r);i<=round(r);i++){
      const len=Math.sqrt(Math.max(0,r*r-i*i));box(x-len,y+i,2*len,1,color);
    }
  }
  const gradient=c.createLinearGradient(0,0,0,H);
  const colors=pick(['#ffe7cb','#fff1d9','#ffe7bd','#ffb672','#ff8350','#de5140'],
                    ['#0d1029','#171e42','#343760','#6c5791','#bb6e83','#362b59']);
  [0,.3,.52,.696,.796,1].forEach((n,i)=>gradient.addColorStop(n,colors[i]));
  box(0,0,W,H,gradient);
  const sy=H*(narrow?.689:.7), sx=W*(narrow?.27:.285);
  const glow=c.createRadialGradient(sx,sy,1,sx,sy,W*.36);
  glow.addColorStop(0,pick('#ffffbcca','#dcbaff38'));glow.addColorStop(1,'#ffdea100');
  box(0,0,W,H,glow);
  for(let i=0;i<430;i++){
    const x=rand()*W,y=rand()*.7*H, a=rand();
    if(night){
      box(x,y,1,1,'rgba(255,247,218,'+(a*.7)+')');
      if(a>.97){box(x-1,y,3,1,'#fffee26b');box(x,y-1,1,3,'#fffee26b')}
    }
  }
  const radius=round((narrow?42:29)*u);
  if(night){
    for(let y=-radius;y<=radius;y++)for(let x=-radius;x<=radius;x++){
      if(x*x+y*y<=radius*radius && (x-radius*.4)**2+(y+radius*.3)**2>radius*radius*.88)
        box(sx+x,sy+y,1,1,'#fff4d8');
    }
  }else disc(sx,sy,radius,'#fffed8');
  // Thin shelves of sunlit cloud, kept away from the central copy.
  for(let i=0;i<55;i++){
    const x=rand()*W, y=(.41+.33*rand())*H;
    const len=(.03+rand()*.18)*W;
    if(x+len/2>W*.19 && x+len/2<W*.81 && y<H*.68)continue;
    const tone=pick(i%2?'#fff8dc77':'#ffb27a44',i%2?'#e1899361':'#cdb6eb30');
    for(let j=0;j<5;j++)box(x+len*rand()*.55,y-rand()*4*u,len*(.18+.35*rand()),1+rand()*2*u,tone);
  }
  function heights(points,noise){
    const out=[];let j=0;
    const texture=[7,18,46,105,231].map(freq=>Array.from({length:freq+2},()=>rand()-.5));
    for(let x=0;x<W;x++){
      const t=x/W;while(points[j+1][0]<t)j++;
      const [a,b]=points[j],[d,e]=points[j+1];
      let z=b+(e-b)*(t-a)/(d-a);
      texture.forEach((arr,k)=>{
        const p=t*(arr.length-2), m=Math.floor(p);
        z+=noise*(arr[m]+(arr[m+1]-arr[m])*(p-m))/(1+k*1.45);
      });
      out.push(round(z*H));
    }
    return out;
  }
  function ridge(p,noise,color,lit){
    const r=heights(p,noise);
    for(let x=0;x<W;x++){
      box(x,r[x],1,H,color);
      if(lit){
        const delta=r[Math.min(W-1,x+round(20*u))]-r[x];
        if(delta>1)box(x,r[x],1,delta*(.55+rand()*.45),lit);
      }
    }
    return r;
  }
  ridge([[0,.58],[.12,.675],[.18,.65],[.32,.742],[.43,.70],[.54,.746],[.71,.668],[.76,.685],[.94,.55],[1,.59]],.045,pick('#ffb06e','#7f6294'),pick('#ffca82','#ac7399'));
  ridge([[0,.66],[.085,.62],[.195,.73],[.26,.715],[.42,.78],[.55,.755],[.64,.71],[.69,.733],[.84,.615],[1,.54]],.055,pick('#f78a52','#584d80'),pick('#ffa65c','#716091'));
  ridge([[0,.63],[.15,.705],[.22,.754],[.28,.749],[.45,.811],[.53,.795],[.64,.766],[.85,.671],[1,.64]],.034,pick('#d86342','#3a396b'),pick('#e97642','#464473'));
  const water=pick('#ffbb71','#8272a2');
  box(0,.795*H,W,H,water);
  for(let i=0;i<470;i++)box(rand()*W,.795*H+rand()*H*.18,rand()*24*u,1,pick('#fff3b183','#eeb1bb59'));
  function pine(x,y,h,color){
    box(x,y-h,Math.max(1,h*.024),h,color);
    for(let i=1;i<h*.92;i++){
      const l=i*.222*(.66+.36*Math.sin(i/(h*.042)))+rand()*h*.025;
      box(x-l*(.75+rand()*.4),y-h+i,l*(1.55+rand()*.5),1,color);
      if(i%3===0)box(x+l*.7,y-h+i+1,l*.4,1,color);
    }
  }
  function forest(points,tone,max,rough){
    const r=ridge(points,rough,tone);
    for(let x=0;x<W;x+=1+Math.floor(rand()*max*u*.15)){
      const h=(.15+rand()**2*.9)*max*u;
      pine(x,r[x]+2,h,tone);
    }
    return r;
  }
  forest([[0,.68],[.21,.775],[.365,.815],[.59,.824],[.65,.79],[.74,.75],[1,.635]],pick('#b94836','#292b59'),11,.022);
  // Restore the far inlet between the two wooded banks.
  for(let i=0;i<H*.145;i++){
    const t=i/(H*.145),x=W*(.5-.096*Math.sin(t*6.5)+.035*t),span=(.008+.19*t)*W;
    box(x-span,.797*H+i,span*2,1,water);
    box(x-span+rand()*span*1.5,.797*H+i,span*rand()*.52,1,pick('#ffedab','#e0acc1'));
  }
  forest([[0,.704],[.15,.795],[.22,.79],[.35,.878],[.48,.96],[.59,.861],[.76,.762],[1,.74]],pick('#882f2c','#1b2145'),19,.024);
  const dark=pick('#4a2025','#10152f'), ink=pick('#271b23','#090e21');
  forest([[0,.76],[.15,.822],[.26,.883],[.505,.975],[.69,.866],[.78,.816],[.93,.77],[1,.676]],dark,31,.022);
  const ground=forest([[0,.84],[.1,.874],[.23,.94],[.45,1.014],[.605,.98],[.74,.89],[.82,.835],[.927,.837],[1,.79]],ink,18,.02);
  // Timber lookout with cross-braces, radio mast and lit panes.
  const X=round(W*(narrow?.774:.839)),Y=ground[X]+5, s=u*(narrow?1.34:1.02);
  function b(x,y,w,h,color=ink){box(X+x*s,Y+y*s,w*s,h*s,color)}
  function l(x,y,xx,yy,color=ink,w=1){line(X+x*s,Y+y*s,X+xx*s,Y+yy*s,color,s*w)}
  for(const k of [-1,1]){
    l(12*k,-70,20*k,6,ink,3);l(8*k,-70,11*k,6,ink,2);
    for(let i=0;i<3;i++)l((12+i*2)*k,-67+i*22,-(14+i*2)*k,-45+i*22,ink,1.5);
  }
  for(let i=0;i<3;i++)b(-14-i*2,-47+i*22,30+i*4,2);
  b(-28,-71,57,4);b(-29,-80,59,1);
  for(let i=-28;i<=29;i+=4)b(i,-80,1,10);
  b(-19,-90,39,19);b(-18,-89,37,10,pick('#fd873b','#ffae55'));
  for(let i=-18;i<=19;i+=6)b(i,-90,1.5,12);
  b(-10,-88,3,8,'#fff3a5');b(1,-87,3,7,'#ffda72');
  b(-23,-92,47,3);
  for(let i=0;i<9;i++)b(-22+2*i,-93-i,46-i*4,1.4);
  b(-1,-115,1,16);b(-4,-111,7,1);b(13,-119,1,25);
  b(12,-121,3,3,'#ff5132');b(11,-105,5,1);
  l(20,-67,35,-43);l(35,-43,15,-18);b(14,-43,23,2);
  for(let i=0;i<10;i++){b(20+1.55*i,-66+i*2.4,4,1);b(34-i*2,-43+i*2.5,4,1)}
  for(let i=0;i<2;i++){
    let lastX=X+26*s,lastY=Y-71*s+i*3;
    for(let x=lastX+1;x<W;x++){
      const t=(x-X-26*s)/(W-X-26*s);
      const y=Y-71*s+i*3+Math.sin(t*3.14)*s*17-30*t*s;
      line(lastX,lastY,x,y,ink);lastX=x;lastY=y;
    }
  }
  for(const [x,h] of [[.015,132],[.044,82],[.078,110],[.108,57],[.132,74],[.185,59],[.211,45],[.241,39],[.644,30],[.681,39],[.722,36],[.92,70],[.953,107],[.985,148]]){
    pine(round(x*W),ground[round(x*W)]+7,h*u,ink);
  }
  const layer=c.getImageData(0,0,W,H);
  for(let i=0;i<layer.data.length;i+=4){
    const grain=(rand()-.5)*9;
    for(let j=0;j<3;j++)layer.data[i+j]+=grain;
  }
  c.putImageData(layer,0,0);
}
