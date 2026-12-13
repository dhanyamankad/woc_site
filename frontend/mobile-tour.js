const status = document.querySelector('#status');
const chapters = [...document.querySelectorAll('main .chapter')];

async function startMobileTour() {
  const T = await import(
    'https://cdn.jsdelivr.net/npm/three@0.160.1/build/three.module.js'
  );

  const renderer = new T.WebGLRenderer({
    antialias: false,
    alpha: false,
    powerPreference: 'low-power'
  });

  renderer.setPixelRatio(1);
  renderer.domElement.id = 'mobileTourCanvas';
  document.body.prepend(renderer.domElement);

  const scene = new T.Scene();
  scene.background = new T.Color(0x172342);
  scene.fog = new T.Fog(0x172342, 16, 48);

  const camera = new T.PerspectiveCamera(40, 1, 0.1, 80);
  camera.position.set(8, 5.5, 12);
  camera.lookAt(0, 1.4, 0);

  scene.add(new T.HemisphereLight(0xdceaff, 0x53657c, 2.2));

  const light = new T.DirectionalLight(0xffdfb0, 2.5);
  light.position.set(5, 9, 6);
  scene.add(light);

  const ground = new T.Mesh(
    new T.CircleGeometry(22, 32),
    new T.MeshLambertMaterial({color: 0xdce9f7})
  );
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  let exhibit;
  let active = -1;

  function mesh(group, geometry, color, x, y, z) {
    const obj = new T.Mesh(
      geometry,
      new T.MeshLambertMaterial({color})
    );
    obj.position.set(x, y, z);
    group.add(obj);
    return obj;
  }

  function box(g, w, h, d, c, x, y, z) {
    return mesh(g, new T.BoxGeometry(w,h,d),c,x,y,z);
  }

  function ball(g, r, c, x,y,z) {
    return mesh(g,new T.SphereGeometry(r,10,8),c,x,y,z);
  }

  function cone(g,r,h,c,x,y,z,n=8) {
    return mesh(g,new T.ConeGeometry(r,h,n),c,x,y,z);
  }

  function tree(g,x,z,s=1) {
    box(g,.16*s,.8*s,.16*s,0x70462f,x,.4*s,z);

    for(let i=0;i<3;i++){
      const r=(.8-i*.18)*s;
      cone(g,r,1.25*s,0x19594d,x,(.9+i*.55)*s,z);
      cone(g,r*.83,.48*s,0xf3faff,x,(1.25+i*.55)*s,z);
    }
  }

  function lodge(g) {
    box(g,3.8,2.5,3,0x936244,0,1.25,0);

    const roof=cone(g,2.85,1.7,0xe9f3ff,0,3.05,0,4);
    roof.rotation.y=Math.PI/4;

    box(g,.8,1.5,.12,0x254b51,0,.75,1.54);

    for(const x of [-1.15,1.15]){
      box(g,.75,.85,.14,0xffca77,x,1.6,1.54);
    }

    box(g,4.4,.17,3.6,0xf4f8ff,0,.09,0);
    box(g,.48,1.1,.48,0x72504b,1.2,3.5,-.3);
  }

  function santa(g,x,z) {
    const s=new T.Group();
    s.position.set(x,0,z);

    ball(s,.43,0xb51b39,0,.78,0);
    ball(s,.27,0xf3bb94,0,1.35,0);
    ball(s,.24,0xfff8ec,0,1.23,.15);
    cone(s,.31,.55,0xb51b39,0,1.78,0);
    ball(s,.075,0xffffff,0,2.06,0);

    box(s,.66,.12,.58,0x24232a,0,.62,0);

    for(const a of [-.19,.19]){
      box(s,.24,.42,.28,0xb51b39,a,.29,0);
      box(s,.27,.19,.38,0x24232a,a,.1,.06);
    }

    g.add(s);
    return s;
  }

  function link(g,a,b,color=0x73e7ce) {
    const delta=new T.Vector3().subVectors(b,a);

    const obj=mesh(
      g,
      new T.CylinderGeometry(.045,.045,delta.length(),6),
      color,
      (a.x+b.x)/2,(a.y+b.y)/2,(a.z+b.z)/2
    );

    obj.quaternion.setFromUnitVectors(
      new T.Vector3(0,1,0),delta.normalize()
    );
  }

  function clearExhibit() {
    if(!exhibit)return;
    exhibit.traverse(o=>{
      if(o.geometry)o.geometry.dispose();
      if(o.material)o.material.dispose();
    });
    scene.remove(exhibit);
  }

  function build(index) {
    clearExhibit();

    exhibit=new T.Group();
    scene.add(exhibit);

    tree(exhibit,-3,-2,1.2);
    tree(exhibit,3,-2,1);
    tree(exhibit,-3.3,1,.8);
    tree(exhibit,3.4,1,.85);

    if(index===0 || index===5){
      lodge(exhibit);
      santa(exhibit,0,2.6);
    }

    if(index===1){
      for(let i=0;i<2;i++){
        const c=i?0xffd64c:0x337bb8;
        const x=i?.75:-.75;
        box(exhibit,1.5,.8,.9,c,x,1.7,0);
        box(exhibit,.8,1.6,.9,c,x,1.7,0);
        ball(exhibit,.10,0xffffff,x,2.25,.48);
      }
      santa(exhibit,-2,1.6);
    }

    if(index===2){
      const nodes=[];

      for(let layer=0;layer<3;layer++){
        const current=[];

        for(let i=0;i<4;i++){
          const p=new T.Vector3(
            (layer-1)*1.6,
            .65+i*.8,
            Math.sin(i*2+layer)*.35
          );
          ball(exhibit,.16,0x9af8dc,p.x,p.y,p.z);
          current.push(p);
        }

        if(nodes.length){
          for(const a of nodes[nodes.length-1]){
            for(const b of current)link(exhibit,a,b,0x6989d7);
          }
        }
        nodes.push(current);
      }
    }

    if(index===3){
      for(let r=0;r<3;r++){
        const x=(r-1)*1.45;
        box(exhibit,1.15,3,1.1,0x24374e,x,1.5,0);

        for(let i=0;i<6;i++){
          box(exhibit,.94,.28,.08,0x48677f,x,.35+i*.43,.59);
          ball(exhibit,.065,0x80ffc4,x+.32,.35+i*.43,.66);
        }
      }
    }

    if(index===4){
      const center=new T.Vector3(0,2.1,0);
      ball(exhibit,.42,0xf3c76c,0,2.1,0);

      for(let i=0;i<6;i++){
        const a=i*Math.PI/3;
        const p=new T.Vector3(
          Math.cos(a)*2.1,.9+((i%2)*.7),Math.sin(a)*2.1
        );
        box(exhibit,.65,.65,.65,0x52bdb0,p.x,p.y,p.z);
        link(exhibit,center,p);
      }
    }

    active=index;
  }

  function resize(){
    const w=innerWidth;
    const h=Math.round(innerHeight*.52);

    renderer.setSize(w,h);
    camera.aspect=w/h;
    camera.updateProjectionMatrix();
  }

  resize();
  addEventListener('resize',resize,{passive:true});

  renderer.domElement.addEventListener('webglcontextlost',e=>{
    e.preventDefault();
    document.body.classList.add('no3d');
    renderer.domElement.style.display='none';
  });

  let last=0;
  function frame(now){
    requestAnimationFrame(frame);

    if(document.hidden ||
       document.body.classList.contains('world-open') ||
       document.body.classList.contains('no3d'))return;

    if(now-last<41)return;
    last=now;

    let best=0;
    let distance=Infinity;

    chapters.forEach((el,i)=>{
      const r=el.getBoundingClientRect();
      const d=Math.abs(r.top+r.height/2-innerHeight/2);

      if(d<distance){
        distance=d;
        best=i;
      }
    });

    if(best!==active)build(best);

    exhibit.rotation.y=Math.sin(now*.00035)*.18;
    renderer.render(scene,camera);
  }

  build(0);
  if(status)status.hidden=true;
  requestAnimationFrame(frame);
}

startMobileTour().catch(()=>{
  document.body.classList.add('no3d');
  if(status)status.hidden=true;
});
