// This function is embedded as a fixed script in the offline preview.
module.exports=function layout(){
  const figure=document.querySelector('figure');
  const links=[...figure.querySelectorAll('a')];
  function draw(){
    const {width:w,height:h}=figure.getBoundingClientRect();
    if(!w || !h) return;
    const occupied=[];
    for(const link of links){
      const x=+link.dataset.x*w,y=+link.dataset.y*h;
      let best,score=Infinity;
      for(let r=0;r<=Math.max(w,h);r+=8){
        for(let i=0;i<24;i++){
          const a=i*Math.PI/12;
          const X=Math.max(20,Math.min(w-20,x+r*Math.cos(a)));
          const Y=Math.max(20,Math.min(h-20,y+r*Math.sin(a)));
          const cost=Math.hypot(X-x,Y-y)+occupied.reduce((s,p)=>s+100*Math.max(0,44-Math.hypot(X-p.x,Y-p.y)),0);
          if(cost<score){best={x:X,y:Y};score=cost;}
        }
        if(score<=r+0.01) break;
      }
      occupied.push(best);
      link.style.left=best.x+'px';
      link.style.top=best.y+'px';
      const line=link.previousElementSibling;
      const distance=Math.hypot(best.x-x,best.y-y);
      line.style.width=distance+'px';
      line.style.transform='rotate('+Math.atan2(best.y-y,best.x-x)+'rad)';
      line.hidden=distance<20;
    }
  }
  new ResizeObserver(draw).observe(figure);
  draw();
};
