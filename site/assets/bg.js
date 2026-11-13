/* Живой фон: дым в боксе, лучи от потолочных ламп, пыль в лучах. Только ч/б.
   WebGL без библиотек. Низкое разрешение (дым всё равно мягкий), пауза во вкладке
   в фоне, 30 fps на телефонах. При prefers-reduced-motion - один статичный кадр. */
(() => {
'use strict';
const canvas = document.createElement('canvas');
canvas.className = 'bg-live';
canvas.setAttribute('aria-hidden', 'true');
const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, powerPreference: 'low-power' });
if (!gl) return;
document.body.prepend(canvas);

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const mobile = matchMedia('(max-width: 760px), (pointer: coarse)').matches;
const SCALE = mobile ? 0.33 : 0.5;

const vs = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
const fs = `
precision mediump float;
uniform vec2 r; uniform float t; uniform float m; uniform float s;
float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<5;i++){v+=a*n(p);p=p*2.03+vec2(1.7,9.2);a*=.5;}return v;}
float beam(vec2 u,float c,float w,float sl){float x=u.x-c+(1.-u.y)*sl;return smoothstep(w,0.,abs(x))*smoothstep(-.2,1.,u.y);}
void main(){
  vec2 u=gl_FragCoord.xy/r; float ar=r.x/r.y; vec2 q=vec2(u.x*ar,u.y);
  float tt=t*.04;
  // дым: деформированный fbm
  vec2 w=vec2(fbm(q*1.6+vec2(tt,-tt*.6)),fbm(q*1.6+vec2(-tt*.8,tt*.5)+3.1));
  float sm=fbm(q*2.2+w*1.8+vec2(tt*.7,tt*.25));
  // лучи: медленно гуляют, немного тянутся за курсором
  float sway=sin(t*.07)*.03;
  float b=beam(u,.22+sway+m*.03,.07,.18)*.9+beam(u,.5-sway*.6+m*.05,.11,.06)*1.2+beam(u,.8+sway*.8+m*.03,.06,-.16)*.75;
  b*=(.35+.9*sm)*s;
  // пыль в лучах
  vec2 g=q*vec2(70.,70.)+vec2(0.,-t*1.2); vec2 id=floor(g); vec2 fp=fract(g)-.5;
  float hh=h(id); vec2 o=vec2(h(id+3.1),h(id+7.7))-.5;
  float dust=step(.955,hh)*smoothstep(.06,0.,length(fp-o*.6))*(.5+.5*sin(t*1.5+hh*40.));
  dust*=clamp(b*3.,0.,1.);
  // основа: графит, а не чистый чёрный
  vec3 base=vec3(.055,.059,.066);
  float light=sm*.05+b*.22+dust*.3;
  // мокрый пол: еле заметное отражение лучей снизу
  float floorR=smoothstep(.22,0.,u.y)*b*.25*(.6+.4*sin(u.x*90.+t*.8+sm*6.));
  vec3 col=base+vec3(light+floorR)*vec3(.97,.98,1.);
  // виньетка
  vec2 d=u-.5; col*=1.-dot(d,d)*.9;
  gl_FragColor=vec4(col,1.);
}`;

const sh = (type, src) => { const o = gl.createShader(type); gl.shaderSource(o, src); gl.compileShader(o); return o; };
const pr = gl.createProgram();
gl.attachShader(pr, sh(gl.VERTEX_SHADER, vs));
gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, fs));
gl.linkProgram(pr);
if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { canvas.remove(); return; }
gl.useProgram(pr);
const buf = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, buf);
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
const loc = gl.getAttribLocation(pr, 'p');
gl.enableVertexAttribArray(loc);
gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
const U = { r: gl.getUniformLocation(pr, 'r'), t: gl.getUniformLocation(pr, 't'), m: gl.getUniformLocation(pr, 'm'), s: gl.getUniformLocation(pr, 's') };

let mouse = 0, mouseT = 0, strength = 1;
const resize = () => {
  const w = Math.max(1, Math.round(innerWidth * SCALE)), hgt = Math.max(1, Math.round(innerHeight * SCALE));
  if (canvas.width !== w || canvas.height !== hgt) { canvas.width = w; canvas.height = hgt; gl.viewport(0, 0, w, hgt); }
  gl.uniform2f(U.r, w, hgt);
};
addEventListener('resize', resize, { passive: true });
resize();
if (!mobile) addEventListener('pointermove', e => { mouseT = (e.clientX / innerWidth - .5) * 2; }, { passive: true });
// чуть приглушаем лучи, когда ушли с первого экрана, чтобы фон не спорил с контентом
addEventListener('scroll', () => { strength = scrollY < innerHeight ? 1 : .7; }, { passive: true });

const draw = time => {
  mouse += (mouseT - mouse) * .03;
  gl.uniform1f(U.t, time / 1000);
  gl.uniform1f(U.m, mouse);
  gl.uniform1f(U.s, strength);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
};

if (reduced) { draw(20000); return; }
let raf = 0, last = 0;
let scene3d = 0;
if ('IntersectionObserver' in window) {
  const io = new IntersectionObserver(es => es.forEach(e => { scene3d += e.isIntersecting ? 1 : -1; scene3d = Math.max(0, scene3d); }));
  ['story', 'protection', 'tint'].forEach(id => { const el = document.getElementById(id); if (el) io.observe(el); });
}
const frame = now => {
  raf = requestAnimationFrame(frame);
  if (scene3d && mobile) return;                         // фон под 3D-сценой не виден - не грузим видеокарту телефона
  if (mobile && now - last < 33) return;
  last = now;
  draw(now);
};
raf = requestAnimationFrame(frame);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) cancelAnimationFrame(raf); else raf = requestAnimationFrame(frame);
});
})();
