(() => {
  "use strict";
  const PROFILES = [
    [4,4.2,6.8,8.2,5.4,3.2,4.4,6.4,4.1],
    [4.8,7,8.4,5,2.8,3.4,6.8,7.8,4.6],
    [3.8,3.2,4.6,7.6,9,7.2,4.4,3.4,4.2],
    [5,5.2,5.6,6,5.8,5.4,5,4.8,4.6],
    [4.4,7.8,5,3,4,8.2,5.4,3.4,4.6],
    [4,3,3.4,6.4,8.8,6.2,3.6,3.2,4.2]
  ];
  const gaussian=(x,c,w)=>Math.exp(-0.5*((x-c)/w)**2);
  function generate(random,count=421,min=1.8,max=12.8) {
    if(typeof random!=="function") throw new TypeError("A seeded random function is required");
    if(!Number.isInteger(count)||count<9) throw new RangeError("sampleCount must be at least 9");
    const anchors=PROFILES[Math.floor(random()*PROFILES.length)].map((y,i)=>({x:i/8,y:y+(random()-.5)*.45}));
    const features=[];
    const featureCount=5+Math.floor(random()*4);
    for(let i=0;i<featureCount;i++){
      const center=.07+random()*.86, kind=random(), width=.018+random()*.055;
      const amplitude=kind<.43?3.8+random()*3.4:kind<.78?-(2.8+random()*2.8):4.8+random()*3.2;
      features.push({center,width:kind>.78?width*.48:width,amplitude});
    }
    const result=new Array(count); let segment=0;
    for(let i=0;i<count;i++){
      const x=i/(count-1);
      while(segment<anchors.length-2&&anchors[segment+1].x<x)segment++;
      const a=anchors[segment],b=anchors[segment+1],t=(x-a.x)/(b.x-a.x);
      let h=a.y+(b.y-a.y)*t;
      for(const f of features)h+=f.amplitude*gaussian(x,f.center,f.width);
      h+=(random()-.5)*.7+(random()-.5)*.28;
      result[i]=Math.max(min,Math.min(max,h));
    }
    const smooth=result.slice();
    for(let pass=0;pass<2;pass++){const src=smooth.slice();for(let i=1;i<count-1;i++)smooth[i]=src[i-1]*.12+src[i]*.76+src[i+1]*.12;}
    return smooth;
  }
  const api={generate};
  if(typeof module!=="undefined"&&module.exports)module.exports=api;
  if(typeof window!=="undefined")window.LandscapeGenerator=api;
})();