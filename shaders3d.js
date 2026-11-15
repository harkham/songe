// shaders3d.js — Shaders de la descente en 3D. Les ciels et les matières des peintres
// viennent de shaders.js / decors.js (SKY_LIB, TERRAIN_LIB) : ici on les projette sur une
// voûte céleste et sur un relief, puis un filtre de Kuwahara fond le tout en peinture.

import { NOISE, SKY_LIB, TERRAIN_LIB } from './shaders.js';

/* -------------------------------------------------------------------------- */
/*  Voûte céleste                                                              */
/* -------------------------------------------------------------------------- */

export const SKY3D_VERT = /* glsl */ `
varying vec3 vDir;
varying vec2 vLocal;
void main(){
  vDir = position;
  vLocal = vec2(0.0);
  vec4 p = projectionMatrix*viewMatrix*vec4(position*800.0 + cameraPosition, 1.0);
  gl_Position = p.xyww;                       // toujours au fond
}
`;

export const SKY3D_FRAG = SKY_LIB + /* glsl */ `
uniform vec3 uCam;
uniform vec4 uPortal;      // cadre : (x, y bas, z, demi-largeur)
uniform float uPortalTop;
uniform vec3 uHazeA;
uniform vec3 uHazeB;
uniform float uBlancSky;   // le Blanc gagne aussi le ciel
varying vec3 vDir;

void main(){
  vec3 d = normalize(vDir);
  float az = atan(d.x, -d.z);                 // 0 : droit devant, dans le sens de la descente
  float el = asin(clamp(d.y, -1.0, 1.0));
  vec2 q = vec2(az*30.0, el*30.0 + 2.0);      // la toile du ciel, enroulée autour du monde
  vec2 off = vec2(0.0);

  // à travers le cadre, on voit déjà le ciel du tableau suivant
  float m = 0.0;
  if(uSeamOn > 0.5 && d.z < -0.001){
    float t = (uPortal.z - uCam.z)/d.z;
    vec3 h = uCam + d*t;
    m = step(0.0,t)*step(abs(h.x - uPortal.x), uPortal.w)*step(uPortal.y, h.y)*step(h.y, uPortalTop);
  }
  gM = m;
  gProg = uProgA; gSeed = uSeedA;
  vec3 col = skyStyle(uStyleA, q, off);
  if(uSeamOn > 0.5){
    gProg = 0.0; gSeed = uSeedB;
    col = mix(col, skyStyle(uStyleB, q, off), m);
  }
  float wK = ((uStyleA == 3) ? (1.0 - m) : 0.0) + ((uStyleB == 3) ? m : 0.0);
  float kw = max(wK, max(uFever, uGrace)*0.9);
  if(kw > 0.01){
    vec4 ks = kandShapes(q);
    col = col*(1.0 - ks.a*kw) + ks.rgb*kw;
  }
  // l'horizon se fond dans la brume du tableau
  col = mix(col, mix(uHazeA, uHazeB, m), smoothstep(0.10,-0.06,el)*0.85);
  col = mix(col, vec3(0.93,0.90,0.83), uBlancSky);
  gl_FragColor = vec4(col, 1.0);
}
`;

/* -------------------------------------------------------------------------- */
/*  Relief peint                                                               */
/* -------------------------------------------------------------------------- */

// Effets communs à tout ce qui est posé dans le monde : brume, frontière, le Blanc
const WORLD_FX = /* glsl */ `
uniform vec3 uOriginW;     // origine flottante
uniform float uSeamZ;      // plan du cadre (monde)
uniform float uSeamOn3;
uniform float uBlancZ;     // front de toile vierge (monde)
uniform float uBlancOn;
uniform vec3 uHazeA;
uniform vec3 uHazeB;
uniform vec3 uSun;

// 1 au-delà du cadre : le monde y appartient déjà au tableau suivant
float beyondSeam(vec3 w){
  if(uSeamOn3 < 0.5) return 0.0;
  return smoothstep(-0.5, 0.5, (uSeamZ - w.z) + 1.4*snoise(vec2(w.x*0.13, w.y*0.2)));
}
vec3 applyHaze(vec3 col, float dist, float m){
  float f = 1.0 - exp(-pow(dist*0.0017, 1.35));
  return mix(col, mix(uHazeA, uHazeB, m), f);
}
// la toile vierge avale le monde derrière soi
vec3 applyBlanc(vec3 col, vec3 w){
  if(uBlancOn < 0.5) return col;
  float k = smoothstep(-10.0, 6.0, (w.z - uBlancZ) + 7.0*snoise(w.xz*0.045) + 2.5*snoise(w.xz*0.21));
  vec3 paper = vec3(0.93,0.90,0.83);
  col = mix(col, mix(vec3(dot(col, vec3(0.299,0.587,0.114))), paper, 0.6), smoothstep(-60.0,-10.0, w.z - uBlancZ)*0.6);
  return mix(col, paper, k);
}
`;

export const TERRAIN3D_VERT = /* glsl */ `
uniform vec3 uOriginW;
attribute float aRel;       // hauteur au-dessus du profil moyen de la pente
varying vec3 vW;
varying vec3 vN;
varying float vRelH;
varying float vDist;
void main(){
  vec4 w = modelMatrix*vec4(position, 1.0);
  vW = w.xyz + uOriginW;
  vN = normal;
  vRelH = aRel;
  vDist = length(w.xyz - cameraPosition);
  gl_Position = projectionMatrix*viewMatrix*w;
}
`;

export const TERRAIN3D_FRAG = TERRAIN_LIB + WORLD_FX + /* glsl */ `
uniform vec3 uRider;        // position de l'esprit (monde)
uniform vec4 uShock3;       // onde de pigments sur le sol : (x, z, rayon, force)
uniform vec3 uShockCol3;
varying vec3 vW;
varying vec3 vN;
varying float vRelH;
varying float vDist;

void main(){
  vec3 n = normalize(vN);
  // Les matières des peintres se lisent en (longueur, profondeur). En 3D, la « profondeur »
  // suit les courbes de niveau : les touches épousent bosses, tremplins et parois.
  // Teinte : le fond de vallée en tons moyens, le sommet des bosses en clair, les versants
  // de plus en plus profonds à mesure qu'ils montent (ils font les montagnes du tableau).
  float tone = (vRelH < 4.0) ? 6.2 - vRelH*1.15 : 1.6 + (vRelH - 4.0)*0.46;
  tone += 2.6*snoise(vW.xz*0.017) + 1.0*snoise(vW.xz*0.06 + 5.0);
  // Trame : des rangées de touches à l'échelle de la planche, qui s'effacent au loin
  float near = 1.0 - smoothstep(90.0, 380.0, vDist);
  float cross = vW.z*0.8 - vW.x*0.45 + 2.0*snoise(vW.xz*0.05);
  float rows = abs(fract(cross*0.33) - 0.5)*2.0;
  float dep = clamp(tone + 2.6*(rows - 0.5)*near, 0.25, 26.0);
  vec2 p = vec2((vW.x*0.8 + vW.z*0.45)*1.5 + 1.2*snoise(vW.xz*0.11), dep);
  float hn = clamp(vRelH/6.0, -1.0, 1.0);
  gSlope = -n.z*2.0;

  float m = beyondSeam(vW);
  gSeed = uSeedA;
  vec3 col = terrStyle(uStyleA, p, hn);
  if(uSeamOn3 > 0.5){
    gSeed = uSeedB;
    col = mix(col, terrStyle(uStyleB, p, hn), m);
  }
  float fev = max(uFever, uGrace);
  if(fev > 0.01 && uStyleA != 3){
    float veil = smoothstep(0.25,0.75, 0.5 + 0.5*snoise(vec2(vW.x*0.05 - uTime*0.4, vW.z*0.05)));
    col = mix(col, terrKandinsky(p, hn), fev*0.5*veil);
  }

  // modelé : la lumière du tableau sculpte le relief
  float ndl = dot(n, uSun);
  col *= mix(0.60, 1.12, smoothstep(-0.25, 0.85, ndl));
  col *= 0.90 + 0.10*smoothstep(-1.5, 6.0, vRelH);

  // onde de pigments projetée par un atterrissage parfait
  vec2 ds = vW.xz - uShock3.xy;
  float sr = length(ds);
  float sx = (sr - uShock3.z)/(0.8 + 0.10*uShock3.z);
  float ring = exp(-sx*sx)*(0.8 + 0.7*snoise(vec2(atan(ds.y,ds.x)*4.0, sr*0.6)));
  col = mix(col, uShockCol3, clamp(ring, 0.0, 1.0)*uShock3.w);

  // l'esprit éclaire la peinture
  vec3 dr = vW - uRider;
  col += vec3(1.0,0.70,0.28)*exp(-dot(dr,dr)*0.02)*0.20*(0.6 + uRadiance);

  col = applyHaze(col, vDist, m);
  col = applyBlanc(col, vW);
  gl_FragColor = vec4(col, 1.0);
}
`;

/* -------------------------------------------------------------------------- */
/*  Arbres et formes du décor (maillages instanciés)                           */
/* -------------------------------------------------------------------------- */

export const PROP_VERT = /* glsl */ `
uniform vec3 uOriginW;
uniform float uTime;
varying vec3 vW;
varying vec3 vN;
varying vec3 vCol;
varying float vDist;
varying float vUp;
varying vec3 vNl;
void main(){
  vec3 pos = position;
  vUp = position.y;
  vNl = normal;
  // masse irrégulière : la forme n'est jamais une sphère parfaite
  pos += normal*0.13*sin(position.x*5.0 + position.y*4.0 + float(gl_InstanceID)*1.7)*sin(position.z*4.5 + float(gl_InstanceID));
  // le vent : la cime ondule
  vec4 w0 = modelMatrix*instanceMatrix*vec4(0.0, 0.0, 0.0, 1.0);
  float sway = sin(uTime*1.3 + w0.x*0.3 + w0.z*0.2)*0.06*max(position.y, 0.0);
  pos.x += sway;
  vec4 w = modelMatrix*instanceMatrix*vec4(pos, 1.0);
  vW = w.xyz + uOriginW;
  vN = normalize(mat3(instanceMatrix)*normal);
  vCol = instanceColor;
  vDist = length(w.xyz - cameraPosition);
  gl_Position = projectionMatrix*viewMatrix*w;
}
`;

export const PROP_FRAG = /* glsl */ `
precision highp float;
#define PI 3.14159265359
#define TAU 6.28318530718
uniform float uTime;
` + NOISE + WORLD_FX + /* glsl */ `
varying vec3 vW;
varying vec3 vN;
varying vec3 vCol;
varying float vDist;
varying float vUp;
varying vec3 vNl;
void main(){
  vec3 n = normalize(vN);
  // feuillage en touches : chaque coup de pinceau a sa valeur et tire vers le chaud ou le froid
  vec2 pc = vec2(atan(vNl.z, vNl.x)*2.6 + vW.y*0.2, vW.y*0.8 + vW.x*0.13);
  Dab d = dab(pc + floor(vW.z*0.05)*7.0, vec2(0.95,0.60), 0.9);
  vec3 col = vCol*(0.70 + 0.55*d.rnd);
  col *= mix(vec3(1.10,1.0,0.86), vec3(0.88,0.98,1.12), fract(d.rnd*5.3));
  float ndl = dot(n, uSun);
  col *= mix(0.50, 1.18, smoothstep(-0.35, 0.8, ndl + (d.rnd - 0.5)*0.5));
  col *= 0.88 + 0.12*d.edge;
  col = applyHaze(col, vDist, beyondSeam(vW));
  col = applyBlanc(col, vW);
  gl_FragColor = vec4(col, 1.0);
}
`;

/* -------------------------------------------------------------------------- */
/*  Rails : coups de pinceau suspendus sur lesquels on glisse                  */
/* -------------------------------------------------------------------------- */

export const RAIL_VERT = /* glsl */ `
uniform vec3 uOriginW;
attribute vec3 aRail;       // (longueur parcourue, travers -1..1, graine)
varying vec3 vW;
varying vec3 vRail;
varying vec3 vCol;
varying float vDist;
void main(){
  vec4 w = modelMatrix*vec4(position, 1.0);
  vW = w.xyz + uOriginW;
  vRail = aRail;
  vCol = color;
  vDist = length(w.xyz - cameraPosition);
  gl_Position = projectionMatrix*viewMatrix*w;
}
`;

export const RAIL_FRAG = /* glsl */ `
precision highp float;
#define PI 3.14159265359
#define TAU 6.28318530718
uniform float uTime;
` + NOISE + WORLD_FX + /* glsl */ `
varying vec3 vW;
varying vec3 vRail;
varying vec3 vCol;
varying float vDist;
void main(){
  float u = vRail.x, v = vRail.y, sd = vRail.z;
  float n1 = snoise(vec2(u*0.25, v*6.0 + sd*13.0));        // poils du pinceau
  float edge = 1.0 - abs(v);
  vec3 col = vCol*(0.82 + 0.30*step(0.0,n1));
  col = mix(col, vCol*0.45, smoothstep(0.5,0.0,edge)*0.6);
  // filet d'or qui court sur l'arête : « ici, on glisse »
  float rail = smoothstep(0.55,0.95,edge);
  col = mix(col, vec3(1.25,1.02,0.62), rail*(0.65 + 0.35*sin(uTime*3.0 - u*0.6)));
  col = applyHaze(col, vDist, beyondSeam(vW));
  col = applyBlanc(col, vW);
  gl_FragColor = vec4(col, 1.0);
}
`;

/* -------------------------------------------------------------------------- */
/*  Le cadre monumental                                                        */
/* -------------------------------------------------------------------------- */

export const FRAME3D_VERT = /* glsl */ `
uniform float uvScale;      // répétition des ornements le long de la pièce
varying vec2 vF;
void main(){
  // moulure : le travers suit l'uv, les ornements courent le long de la pièce
  vF = vec2((uv.x*2.0 - 1.0)*0.60, uv.y*uvScale);
  gl_Position = projectionMatrix*modelViewMatrix*vec4(position, 1.0);
}
`;

/* -------------------------------------------------------------------------- */
/*  L'esprit et sa planche                                                     */
/* -------------------------------------------------------------------------- */

export const RIDER_VERT = /* glsl */ `
varying vec3 vN;
varying vec3 vV;
varying vec3 vL;
void main(){
  vec4 mv = modelViewMatrix*vec4(position, 1.0);
  vN = normalize(normalMatrix*normal);
  vV = normalize(-mv.xyz);
  vL = position;
  gl_Position = projectionMatrix*mv;
}
`;

export const RIDER_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uCol;
uniform float uGhost;
uniform float uTime;
uniform float uGlow;
varying vec3 vN;
varying vec3 vV;
varying vec3 vL;
void main(){
  float f = 1.0 - max(dot(normalize(vN), normalize(vV)), 0.0);
  // or au cœur, encre sépia sur le contour : la silhouette se lit sur tous les fonds
  vec3 col = mix(uCol*1.18 + 0.06, uCol*0.86, smoothstep(0.0,0.5,f));
  col = mix(col, vec3(0.20,0.09,0.02), smoothstep(0.50,0.85,f));
  col += uCol*uGlow*0.35*(1.0 - f);
  if(uGhost > 0.5 && fract(uTime*7.0) < 0.45) discard;
  gl_FragColor = vec4(col, 1.0);
}
`;

/* -------------------------------------------------------------------------- */
/*  Particules et lucioles (points)                                            */
/* -------------------------------------------------------------------------- */

export const POINTS_VERT = /* glsl */ `
uniform float uScale;       // pixels par mètre à un mètre de distance
attribute vec4 aColor;
attribute vec2 aSize;       // (taille en mètres, type)
varying vec4 vColor;
varying float vKind;
void main(){
  vec4 mv = modelViewMatrix*vec4(position, 1.0);
  vColor = aColor;
  vColor.a *= smoothstep(2.0, 9.0, -mv.z);
  vKind = aSize.y;
  gl_PointSize = clamp(aSize.x*uScale/max(-mv.z, 0.1), 0.0, 220.0);
  gl_Position = projectionMatrix*mv;
}
`;

export const POINTS_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
varying vec4 vColor;
varying float vKind;
void main(){
  vec2 u = gl_PointCoord*2.0 - 1.0;
  float r = length(u);
  float A = vColor.a;
  if(A <= 0.001) discard;
  if(vKind < 0.5){
    // goutte de pigment
    float a = smoothstep(1.0,0.72,r)*A;
    gl_FragColor = vec4(vColor.rgb*(0.72 + 0.28*smoothstep(1.0,0.35,r))*a, a);
  } else if(vKind < 1.5){
    // étincelle
    float a = exp(-r*r*4.5)*A*smoothstep(1.0,0.8,r);
    gl_FragColor = vec4(vColor.rgb*a, a*0.35);
  } else {
    // luciole : petit soleil cerné d'encre, éclat à quatre branches
    vec2 q = abs(u);
    float core = smoothstep(0.30,0.20,r);
    float ring = smoothstep(0.07,0.0,abs(r - 0.36))*0.6;
    float halo = exp(-r*r*6.0)*0.32;
    float star = exp(-q.x*26.0)*exp(-q.y*2.6) + exp(-q.y*26.0)*exp(-q.x*2.6);
    float fade = smoothstep(1.0,0.7,max(q.x,q.y));
    vec3 col = mix(vec3(1.25,0.92,0.36), vec3(1.6,1.4,1.0), smoothstep(0.18,0.0,r))*core
             + vec3(0.30,0.15,0.03)*ring*(1.0 - core)
             + vColor.rgb*(halo + star*0.7*(0.75 + 0.25*sin(uTime*3.0 + vColor.r*40.0)))*fade;
    gl_FragColor = vec4(col*A, max(core, ring)*A);
  }
}
`;

/* -------------------------------------------------------------------------- */
/*  Filtre de Kuwahara : fond le rendu 3D en aplats de peinture                */
/* -------------------------------------------------------------------------- */

export const KUWAHARA_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tDiffuse;
uniform vec2 uTexel;        // 1 / résolution
uniform float uRadius;      // pas d'échantillonnage, en pixels
uniform float uMixK;        // part du filtre dans l'image finale
varying vec2 vUv;

void main(){
  vec3 c0 = texture2D(tDiffuse, vUv).rgb;
  vec3 m[4];
  vec3 s[4];
  for(int k=0;k<4;k++){ m[k] = vec3(0.0); s[k] = vec3(0.0); }
  // quatre quadrants de 3x3 échantillons autour du pixel
  for(int j=0;j<3;j++){
    for(int i=0;i<3;i++){
      vec2 o = vec2(float(i), float(j))*uRadius*uTexel;
      vec3 a = texture2D(tDiffuse, vUv + o*vec2(-1.0,-1.0)).rgb;
      vec3 b = texture2D(tDiffuse, vUv + o*vec2( 1.0,-1.0)).rgb;
      vec3 c = texture2D(tDiffuse, vUv + o*vec2(-1.0, 1.0)).rgb;
      vec3 d = texture2D(tDiffuse, vUv + o*vec2( 1.0, 1.0)).rgb;
      m[0] += a; s[0] += a*a;
      m[1] += b; s[1] += b*b;
      m[2] += c; s[2] += c*c;
      m[3] += d; s[3] += d*d;
    }
  }
  // on garde le quadrant le plus homogène : les contours restent nets, les aplats s'unifient
  float best = 1e9;
  vec3 col = c0;
  for(int k=0;k<4;k++){
    vec3 mean = m[k]/9.0;
    vec3 var = abs(s[k]/9.0 - mean*mean);
    float v = var.r + var.g + var.b;
    if(v < best){ best = v; col = mean; }
  }
  gl_FragColor = vec4(mix(c0, col, uMixK), 1.0);
}
`;
