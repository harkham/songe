// shaders.js — Tous les shaders GLSL d'ATELIER ONIRIQUE.
// Convention : les couleurs sont écrites directement en espace d'affichage
// (aucune conversion de gamma dans la chaîne), les valeurs > 1 nourrissent le bloom.

import { DECOR_COMMON, DECOR_SKY, DECOR_LAYERS, DECOR_TERRAIN, DECOR_RIBBON } from './decors.js';

/* -------------------------------------------------------------------------- */
/*  Blocs communs                                                              */
/* -------------------------------------------------------------------------- */

const UNIFORMS = /* glsl */ `
precision highp float;
#define PI 3.14159265359
#define TAU 6.28318530718

uniform float uTime;
uniform vec2  uCamTex;    // position caméra (x replié) : ancre les textures au monde
uniform float uHalfH;     // demi-hauteur visible, en unités monde
uniform float uBaseH;     // demi-hauteur de référence (zoom neutre)
uniform float uAspect;
uniform int   uStyleA;    // tableau à gauche de la frontière
uniform int   uStyleB;    // tableau à droite
uniform float uSeam;      // x de la frontière entre deux tableaux, relatif à la caméra
uniform float uSeamOn;    // 1 quand la frontière est à l'écran
uniform float uProgA;     // progression dans le tableau courant (0..1)
uniform float uSeedA;     // graines des tableaux engendrés
uniform float uSeedB;
uniform float uGrace;     // état de grâce (0..1)
uniform float uFever;     // synesthésie de vitesse (0..1)
uniform float uAlt;       // stratosphère (0..1)
uniform vec3  uBands;     // énergie audio grave / médium / aigu
uniform float uPulse;     // impulsion des notes
uniform vec2  uPlayer;    // position de l'esprit, relative à la caméra
uniform float uSpeed;
uniform float uAmp;       // amplitude locale des vagues
uniform float uRadiance;

// contexte du tableau en cours d'évaluation
float gProg;
float gSeed;
float gSlope;
float gM;
`;

const NOISE = /* glsl */ `
float hash11(float p){ p = fract(p*0.1031); p *= p+33.33; p *= p+p; return fract(p); }
float hash21(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*0.1031); p3 += dot(p3, p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
vec2  hash22(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*vec3(0.1031,0.1030,0.0973)); p3 += dot(p3, p3.yzx+33.33); return fract((p3.xx+p3.yz)*p3.zy); }

mat2 rot(float a){ float c = cos(a), s = sin(a); return mat2(c,-s,s,c); }
float luma(vec3 c){ return dot(c, vec3(0.299,0.587,0.114)); }
float smin(float a, float b, float k){ float h = clamp(0.5+0.5*(b-a)/k,0.0,1.0); return mix(b,a,h)-k*h*(1.0-h); }

// Bruit de valeur (0..1)
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  vec2 u = f*f*(3.0-2.0*f);
  return mix(mix(hash21(i), hash21(i+vec2(1.0,0.0)), u.x),
             mix(hash21(i+vec2(0.0,1.0)), hash21(i+vec2(1.0,1.0)), u.x), u.y);
}

// Bruit simplex 2D (-1..1)
float snoise(vec2 p){
  const float K1 = 0.366025404;
  const float K2 = 0.211324865;
  vec2 i = floor(p + (p.x+p.y)*K1);
  vec2 a = p - i + (i.x+i.y)*K2;
  float m = step(a.y, a.x);
  vec2 o = vec2(m, 1.0-m);
  vec2 b = a - o + K2;
  vec2 c = a - 1.0 + 2.0*K2;
  vec3 h = max(0.5 - vec3(dot(a,a), dot(b,b), dot(c,c)), 0.0);
  vec3 n = h*h*h*h*vec3(dot(a, hash22(i)*2.0-1.0), dot(b, hash22(i+o)*2.0-1.0), dot(c, hash22(i+1.0)*2.0-1.0));
  return dot(n, vec3(70.0));
}

// Mouvement brownien fractionnaire
const mat2 FBM_ROT = mat2(0.8, 0.6, -0.6, 0.8);
float fbm(vec2 p){
  float a = 0.5, s = 0.0;
  for(int i=0;i<5;i++){ s += a*snoise(p); p = FBM_ROT*p*2.02 + 17.3; a *= 0.5; }
  return s;
}
float fbm3(vec2 p){
  float a = 0.5, s = 0.0;
  for(int i=0;i<3;i++){ s += a*snoise(p); p = FBM_ROT*p*2.02 + 17.3; a *= 0.5; }
  return s;
}

// Touche de pinceau : pavage en briques déformé. La couleur est évaluée au
// centre de la touche (d.c), ce qui donne des aplats francs façon impressionniste.
struct Dab { vec2 c; float rnd; float edge; float blob; };
Dab dab(vec2 p, vec2 size, float warp){
  float wf = 0.16/size.y;
  vec2 w = p + warp*size.y*vec2(snoise(p*wf + 11.0), snoise(p*wf - 7.0));
  vec2 g = w/size;
  float row = floor(g.y);
  g.x += hash11(row*1.731 + 0.5)*7.0;
  vec2 id = floor(g);
  vec2 f = fract(g);
  Dab d;
  d.c = p + (0.5 - f)*size;
  d.rnd = hash21(id + 0.37);
  d.edge = smoothstep(0.0,0.16,f.x)*smoothstep(0.0,0.16,1.0-f.x)
         * smoothstep(0.0,0.30,f.y)*smoothstep(0.0,0.30,1.0-f.y);
  d.blob = smoothstep(1.0,0.55, length((f - 0.5)*vec2(2.0,2.1)));
  return d;
}

// Coup de brosse individuel dans une bande : (profil 0..1, aléa de la touche)
vec2 brushStroke(float along, float fs, float band, float len){
  float sx = along/len + hash11(band*3.17 + 1.3)*17.0;
  float id = floor(sx), f = fract(sx);
  float r = hash21(vec2(id, band) + 0.71);
  float hw = 0.5*pow(sin(PI*f), 0.35)*(0.80 + 0.20*r);
  float prof = smoothstep(hw, hw*0.30, abs(fs - 0.5 - (r - 0.5)*0.12));
  return vec2(prof, r);
}

// Empâtement : éclairage rasant d'un relief de peinture via dérivées écran
float impasto(float h, vec2 p){
  float sx = dFdx(h)/(length(dFdx(p)) + 1e-5);
  float sy = dFdy(h)/(length(dFdy(p)) + 1e-5);
  return clamp((sy*0.8 - sx*0.6)*0.1, -1.0, 1.0);
}

// Palette Kandinsky
vec3 kPal(float h){
  float i = floor(fract(h)*7.0);
  if(i < 1.0) return vec3(0.84,0.17,0.13);
  if(i < 2.0) return vec3(0.97,0.78,0.10);
  if(i < 3.0) return vec3(0.11,0.23,0.60);
  if(i < 4.0) return vec3(0.07,0.06,0.08);
  if(i < 5.0) return vec3(0.93,0.47,0.12);
  if(i < 6.0) return vec3(0.45,0.22,0.52);
  return vec3(0.18,0.55,0.56);
}
`;

const MORPH = /* glsl */ `
// Frontière entre deux tableaux : une ligne verticale du monde dont le bord bave
// comme une peinture fraîche. Identique pour tous les plans : le cadre la recouvre.
float seamMask(float lx, float wy){
  float bleed = 1.3*snoise(vec2(wy*0.16, 3.7)) + 0.5*snoise(vec2(wy*0.7, 9.1)) + 0.18*snoise(vec2(wy*2.6, 1.3));
  return smoothstep(-0.25, 0.25, lx - uSeam + bleed);
}
`;

// La toile à peindre : là où le pinceau n'est pas passé, il ne reste que l'esquisse à la sépia.
const PAINT = /* glsl */ `
uniform sampler2D uPaint;   // masque de peinture de la toile en cours (0 esquisse, 1 couleur)
uniform vec4 uPaintMap;     // (abscisse de la caméra sur la boucle, 1/longueur de la boucle, bas du masque relatif à la caméra, 1/hauteur)
uniform vec4 uPaintSide;    // côté A : (suit le masque, valeur fixe) ; côté B : (suit le masque, valeur fixe)

// rel : point où lire le masque, at : point dessiné (tous deux relatifs à la caméra) ;
// m : 0 côté A de la frontière, 1 côté B
vec3 peindre(vec3 col, vec2 rel, vec2 at, float m){
  float k = texture2D(uPaint, vec2(uPaintMap.x + rel.x*uPaintMap.y, (rel.y - uPaintMap.z)*uPaintMap.w)).r;
  float p = mix(mix(uPaintSide.y, k, uPaintSide.x), mix(uPaintSide.w, k, uPaintSide.z), m);
  if(p > 0.995) return col;
  // la touche s'arrête en poils de pinceau, pas en dégradé
  vec2 w = at + uCamTex;
  float n = 0.55*snoise(w*0.33) + 0.3*snoise(w*1.1 + 7.0) + 0.15*snoise(w*3.7);
  float t = smoothstep(0.42, 0.58, p + 0.28*n);
  // esquisse : lavis sépia sur papier teinté, le dessin reste et la couleur manque
  vec3 sk = mix(vec3(0.84,0.78,0.67), vec3(0.36,0.26,0.17), smoothstep(0.95, 0.10, luma(col) + 0.04*snoise(w*2.3))*0.8);
  // liseré humide au bord de la touche
  return mix(sk, col, t)*(1.0 - 0.6*t*(1.0 - t));
}
`;

/* -------------------------------------------------------------------------- */
/*  CIEL + PLANS LOINTAINS                                                     */
/* -------------------------------------------------------------------------- */

export const SKY_VERT = /* glsl */ `
uniform float uCover;
varying vec2 vLocal;
void main(){
  vLocal = position.xy*uCover;
  gl_Position = projectionMatrix*viewMatrix*vec4(vLocal, -5.0, 1.0);
}
`;

export const SKY_FRAG = UNIFORMS + NOISE + MORPH + PAINT + DECOR_COMMON + /* glsl */ `
varying vec2 vLocal;

/* ------------------------------ MONET ------------------------------------ */

vec3 monetBase(vec2 c, vec2 so, float cl){
  float t = clamp(c.y/17.0, 0.0, 1.0);
  vec3 col = mix(vec3(1.0,0.79,0.56), vec3(0.95,0.73,0.74), smoothstep(0.0,0.40,t));
  col = mix(col, vec3(0.62,0.71,0.90), smoothstep(0.30,0.95,t));
  col = mix(col, vec3(1.0,0.93,0.78), smoothstep(0.05,0.55,cl)*0.60);
  col = mix(col, vec3(0.58,0.58,0.84), smoothstep(-0.05,-0.60,cl)*0.45);
  // halo du soleil levant
  float sd = length(so);
  col = mix(col, vec3(1.0,0.60,0.30), exp(-sd*0.22)*0.55);
  return col;
}

vec3 monetTint(vec3 c, float r){
  // couleurs rompues : chaque touche tire vers le chaud ou le froid
  c *= mix(vec3(1.08,0.99,0.89), vec3(0.91,0.99,1.11), fract(r*5.3));
  return c*(0.93 + 0.14*r);
}

vec3 skyMonet(vec2 q, vec2 off){
  float tp = gProg;
  vec2 sun = vec2(mix(0.62,-0.62,tp)*uBaseH*uAspect, 5.5) + off;
  // brume : distorsion de domaine
  vec2 w = q*vec2(0.05,0.11) + vec2(uTime*0.006, 0.0);
  w += 0.55*vec2(snoise(w*1.7 + 4.0), snoise(w*1.7 - 9.0));
  float cl = fbm(w);

  const vec2 SHIFT = vec2(1.3,0.31);
  Dab d1 = dab(q, vec2(2.5,0.56), 0.7);
  Dab d2 = dab(q + SHIFT, vec2(1.8,0.44), 0.7);
  vec2 c2 = d2.c - SHIFT;
  vec3 col1 = monetTint(monetBase(d1.c, d1.c - sun, cl + (d1.rnd - 0.5)*0.4), d1.rnd);
  vec3 col2 = monetTint(monetBase(c2, c2 - sun, cl + (d2.rnd - 0.5)*0.4), d2.rnd);
  float m2 = d2.blob;
  vec3 col = mix(col1, col2, m2*0.94);

  float bristle = snoise(vec2(q.x*0.7, q.y*8.0));
  float hgt = mix(0.35, 0.60 + 0.40*d2.blob, m2)*(0.8 + 0.2*bristle);
  col *= 0.97 + 0.03*bristle;
  col += impasto(hgt, q)*0.06;

  // soleil : disque franc au bord tremblé + reflets en touches
  float sd = length(q - sun) + 0.16*snoise(q*1.3);
  col = mix(col, vec3(1.22,0.46,0.20), smoothstep(1.75,1.45,sd));
  return col;
}

/* ----------------------------- VAN GOGH ---------------------------------- */

float vgNoise(vec2 p){
  return 0.55*snoise(p*0.55 + vec2(uTime*0.012, 0.0)) + 0.25*snoise(p*1.3 - vec2(0.0, uTime*0.02));
}

// Tourbillons : bosses gaussiennes de la fonction de courant, gradient analytique
float vgBumps(vec2 p, float cell, float sig, float seed, out vec2 grad, out float glow){
  vec2 b = floor(p/cell - 0.5);
  float psi = 0.0; grad = vec2(0.0); glow = 0.0;
  float is2 = 1.0/(sig*sig);
  for(int j=0;j<2;j++){
    for(int i=0;i<2;i++){
      vec2 id = b + vec2(float(i), float(j));
      vec2 r = hash22(id + seed);
      float on = step(0.35, hash21(id*1.7 + seed + 5.0));
      vec2 c = (id + 0.25 + 0.5*r)*cell;
      c += 0.12*cell*vec2(sin(uTime*0.11 + r.x*TAU), cos(uTime*0.09 + r.y*TAU));
      vec2 d = p - c;
      float e = exp(-dot(d,d)*is2)*on;
      float sgn = (r.x > 0.5) ? 1.0 : -1.0;
      psi += sgn*e;
      grad += sgn*e*(-2.0*is2)*d;
      glow += e;
    }
  }
  return psi;
}

vec3 vgPalette(float L){
  vec3 c = mix(vec3(0.025,0.07,0.20), vec3(0.07,0.20,0.50), smoothstep(0.0,0.30,L));
  c = mix(c, vec3(0.30,0.52,0.78), smoothstep(0.25,0.55,L));
  c = mix(c, vec3(0.80,0.86,0.62), smoothstep(0.50,0.78,L));
  c = mix(c, vec3(1.05,0.84,0.20), smoothstep(0.72,0.95,L));
  c = mix(c, vec3(1.55,1.32,0.75), smoothstep(0.95,1.25,L));
  return c;
}

vec3 skyVanGogh(vec2 q, vec2 off){
  vec2 p = q*0.115;
  float t = uTime;

  // --- fonction de courant psi : vent + bruit + tourbillons + lune
  float nz = vgNoise(p);
  const float E = 0.06;
  vec2 gN = vec2(vgNoise(p + vec2(E,0.0)) - nz, vgNoise(p + vec2(0.0,E)) - nz)/E;
  vec2 gS, gB; float glowS, glowB;
  float bS = vgBumps(p, 1.5, 0.30, 3.0, gS, glowS);   // étoiles
  float bB = vgBumps(p, 5.3, 1.35, 41.0, gB, glowB);  // grandes volutes
  float tp = gProg;
  vec2 mc = (vec2(mix(0.66,-0.25,tp)*uBaseH*uAspect, 8.5) + off)*0.115;
  vec2 dm = p - mc;
  float em = exp(-dot(dm,dm)/0.2025);

  float psi = p.y*1.05 + nz*0.9 + bS*0.42 + bB*0.85 + em*0.6;
  vec2 grad = vec2(0.0,1.05) + gN*0.9 + gS*0.42 + gB*0.85 + em*0.6*(-2.0/0.2025)*dm;
  vec2 v = vec2(grad.y, -grad.x);          // champ de vitesse = rotationnel de psi
  v /= (length(v) + 0.35);

  // --- coups de brosse le long des lignes de courant
  float s = psi*10.0;
  float band = floor(s), fs = fract(s);
  float hb = hash11(band*0.731 + 0.2);
  // advection des touches (flow-map à deux phases)
  float ph = fract(t*0.08 + hb);
  float w = abs(2.0*ph - 1.0);
  float n = mix(snoise((p - v*ph*0.9)*2.6 + band*5.7),
                snoise((p - v*fract(ph + 0.5)*0.9)*2.6 + band*5.7 + 3.3), w);

  // --- luminance de la composition
  float L = 0.20 + 0.16*nz + glowB*0.34 + 0.24*smoothstep(3.0,-12.0,q.y);
  float lightSrc = clamp(glowS + em, 0.0, 1.0);
  L += ((hb - 0.5)*0.24 + n*0.17)*(1.0 - lightSrc);
  L += glowS*0.82 + em*0.62;
  vec3 col = vgPalette(L);

  float dash = smoothstep(-0.55,-0.20,n);
  float prof = pow(sin(PI*fs), 0.55)*dash;
  col = mix(vec3(0.02,0.05,0.14), col, mix(0.45,1.0,prof));
  float bris = sin(s*TAU*5.0 + hb*40.0)*(0.6 + 0.4*snoise(p*9.0));
  col *= 1.0 + 0.07*bris;
  col *= 1.0 + impasto(prof*(0.8 + 0.2*bris), q)*0.40;

  // croissant de lune
  float md = length(dm);
  float cres = smoothstep(0.27,0.24,md)*smoothstep(0.19,0.24,length(dm - vec2(0.10,0.04)));
  col = mix(col, vec3(1.5,0.95,0.28), cres);
  return col;
}

/* ------------------------------ HOKUSAI ---------------------------------- */

vec3 skyHokusai(vec2 q, vec2 off){
  vec2 so = q - off;
  float t = clamp((q.y + 13.0)/32.0, 0.0, 1.0);
  vec3 col = mix(vec3(0.93,0.85,0.70), vec3(0.90,0.81,0.62), smoothstep(0.0,0.5,t));
  // bokashi : dégradé sombre en haut de l'estampe
  col = mix(col, vec3(0.47,0.45,0.44), smoothstep(0.62,1.05, t + 0.05*snoise(q*vec2(0.08,0.3)))*0.75);
  // nuages en aplats cernés
  vec2 w = q*vec2(0.035,0.085) + vec2(uTime*0.004, 0.0);
  float cl = fbm(w + 0.35*vec2(fbm3(w*2.0 + 1.0), 0.0));
  float inSky = smoothstep(0.15,0.60,t);
  col = mix(col, vec3(0.95,0.90,0.78), smoothstep(0.12,0.16,cl)*0.85*inSky);
  col = mix(col, vec3(0.36,0.32,0.34), smoothstep(0.030,0.006,abs(cl - 0.13))*0.55*inSky);

  // mont Fuji
  float tp = gProg;
  float fx = so.x - mix(0.70,-0.70,tp)*uBaseH*uAspect;
  float ridge = 6.5*pow(max(0.0, 1.0 - abs(fx)/11.0), 1.7);
  ridge = min(ridge, 5.9 + 0.12*snoise(vec2(fx*2.0, 3.0)));
  float fd = (-1.0 + ridge) - so.y;
  float fuji = smoothstep(-0.12,0.12,fd)*step(abs(fx),11.0)*smoothstep(-3.0,0.6,so.y);   // le pied se perd dans la brume
  vec3 fc = mix(vec3(0.30,0.38,0.52), vec3(0.20,0.27,0.42), smoothstep(0.0,5.0,fd));
  float snowLine = 3.1 + 0.55*snoise(vec2(fx*1.6, 1.0)) + 0.25*snoise(vec2(fx*5.0, 2.0));
  fc = mix(fc, vec3(0.96,0.94,0.88), smoothstep(snowLine - 0.06, snowLine + 0.06, so.y + 1.0));
  fc = mix(fc, vec3(0.10,0.13,0.26), smoothstep(0.16,0.05,abs(fd))*0.7);
  col = mix(col, fc, fuji);

  // fibres du papier washi
  float fib = 0.5*snoise(vec2(q.x*0.6, q.y*14.0)) + 0.5*snoise(q*vec2(9.0,1.2));
  col *= 0.97 + 0.035*fib;
  col *= 0.985 + 0.03*vnoise(q*23.0);
  return col;
}

/* ----------------------------- KANDINSKY --------------------------------- */

float sdTri(vec2 p, float r){
  const float k = 1.7320508;
  p.x = abs(p.x) - r;
  p.y = p.y + r/k;
  if(p.x + k*p.y > 0.0) p = vec2(p.x - k*p.y, -k*p.x - p.y)/2.0;
  p.x -= clamp(p.x, -2.0*r, 0.0);
  return -length(p)*sign(p.y);
}

// Formes flottantes (rgb prémultiplié, alpha) : cercles, auras, triangles, damiers, faisceaux
vec4 kandShapes(vec2 q){
  vec4 acc = vec4(0.0);
  const vec3 BLK = vec3(0.07,0.06,0.08);
  const float AA = 0.05;
  for(int L=0; L<2; L++){
    float fl = float(L);
    float cell = (L == 0) ? 12.0 : 7.0;
    vec2 pq = q + fl*vec2(37.0,11.0) + fl*uCamTex*vec2(0.07,0.03);
    vec2 g = pq/cell;
    vec2 id = floor(g);
    if(hash21(id + fl*7.3) < 0.34) continue;
    vec2 r2 = hash22(id + 3.1);
    vec2 f = (fract(g) - 0.5)*cell - (r2 - 0.5)*cell*0.3;
    float ty = floor(hash21(id + 9.7)*5.0);
    vec3 cA = kPal(hash21(id + 1.3));
    vec3 cB = kPal(hash21(id + 4.9) + 0.3);
    float react = 1.0 + 0.30*uBands.x*r2.x + 0.22*uPulse*r2.y;
    float sz = cell*(0.15 + 0.13*hash21(id + 6.6))*react;
    f = rot(r2.x*TAU + uTime*0.06*(r2.y - 0.5))*f;
    vec4 sh = vec4(0.0);
    if(ty < 1.0){
      // cercles concentriques
      float d = length(f);
      float rr = d/sz*4.0 - uPulse*0.35*r2.y;
      sh.rgb = kPal(hash21(id + floor(rr)*1.7 + 2.2));
      float rf = fract(rr);
      sh.rgb = mix(BLK, sh.rgb, smoothstep(0.0,0.12,min(rf,1.0-rf)));
      sh.a = smoothstep(sz, sz - AA, d);
    } else if(ty < 2.0){
      // disque noir et son aura
      float d = length(f);
      sh = vec4(cA, smoothstep(sz*1.45, sz*0.62, d)*0.55);
      float disc = smoothstep(sz*0.62, sz*0.62 - AA, d);
      sh.rgb = mix(sh.rgb, BLK, disc);
      sh.a = max(sh.a, disc);
      sh.rgb = mix(sh.rgb, cB, smoothstep(sz*0.25, sz*0.25 - AA, length(f - vec2(sz*0.12))));
    } else if(ty < 3.0){
      // triangle cerné
      float d = sdTri(f, sz);
      float ol = smoothstep(0.14,0.08,abs(d));
      sh = vec4(mix(cA, BLK, ol), max(smoothstep(AA,0.0,d)*0.88, ol));
    } else if(ty < 4.0){
      // damier
      vec2 a = abs(f);
      vec2 ci = floor(f/sz*2.0 + 2.0);
      vec3 c = mix(cA, cB, mod(ci.x + ci.y, 2.0));
      c = mix(c, BLK, step(0.8, hash21(ci + id)));
      sh = vec4(c, smoothstep(sz, sz - AA, max(a.x,a.y)));
    } else {
      // faisceau de lignes et arc
      float within = smoothstep(sz*1.5, sz*1.5 - AA, abs(f.x));
      float ly = f.y/sz*2.5;
      float ln = smoothstep(0.10,0.04, abs(fract(ly) - 0.5)*sz/2.5)*step(abs(ly),2.0)*within;
      float arc = smoothstep(0.16,0.08, abs(length(f - vec2(0.0,-sz*0.4)) - sz*1.2))*step(0.0, f.y + sz*0.4);
      sh = vec4(mix(BLK, cA, arc), max(ln, arc));
    }
    acc = vec4(sh.rgb*sh.a + acc.rgb*(1.0 - sh.a), sh.a + acc.a*(1.0 - sh.a));
  }
  // longues lignes noires traversant la toile
  for(int i=0;i<2;i++){
    float fi = float(i);
    vec2 nrm = vec2(cos(0.6 + fi*1.9), sin(0.6 + fi*1.9));
    float c = dot(q, nrm)/23.0 + fi*0.37;
    float lid = floor(c);
    float d = abs(fract(c) - 0.5 - (hash11(lid + fi*5.0) - 0.5)*0.6)*23.0;
    float ln = smoothstep(0.11,0.05,d)*step(0.45, hash11(lid*1.9 + fi));
    acc = vec4(BLK*ln + acc.rgb*(1.0 - ln), ln + acc.a*(1.0 - ln));
  }
  return acc;
}

vec3 skyKandinsky(vec2 q, vec2 off){
  vec3 col = vec3(0.925,0.885,0.775);
  // lavis d'aquarelle
  vec2 w = q*0.05;
  w += 0.5*vec2(fbm3(w*1.3 + 2.0), fbm3(w*1.3 - 5.0));
  float a = fbm(w + uTime*0.004);
  float b = fbm(w*1.4 + 13.0);
  col = mix(col, vec3(0.62,0.74,0.86), smoothstep(0.10,0.70,a)*0.50);
  col = mix(col, vec3(0.95,0.72,0.62), smoothstep(0.15,0.70,b)*0.45);
  col = mix(col, vec3(0.96,0.86,0.50), smoothstep(0.20,0.80,-a)*0.40);
  // cernes de pigment en bord de lavis + granulation
  col *= 1.0 - 0.10*smoothstep(0.06,0.0,abs(a - 0.10)) - 0.08*smoothstep(0.05,0.0,abs(b - 0.15));
  col *= 0.96 + 0.05*vnoise(q*6.0);
  return col;
}

` + DECOR_SKY + DECOR_LAYERS + /* glsl */ `
vec3 skyStyle(int s, vec2 q, vec2 off){
  if(s >= 4) return decorSky(s, q, off);
  if(s == 0) return skyMonet(q, off);
  if(s == 1) return skyVanGogh(q, off);
  if(s == 2) return skyHokusai(q, off);
  return skyKandinsky(q, off);
}

/* -------------------------- PLANS LOINTAINS ------------------------------ */

// Silhouette d'un plan : (hauteur, crête 0..1 ou étiquette d'objet > 1.5, latéral)
vec3 layerShape(int s, float x, float seed, int i){
  float base = 0.55*sin(x*0.071 + seed) + 0.30*sin(x*0.163 + seed*2.3) + 0.15*sin(x*0.37 + seed*4.1);
  if(s >= 4) return decorShape(s, x, seed, i, base);
  float h;
  if(s == 0){
    // masses de feuillage arrondies
    h = base*0.8 + 0.22*abs(sin(x*0.29 + seed)) + 0.08*sin(x*1.1 + seed);
  } else if(s == 1){
    // collines + cyprès en flammes au premier plan lointain
    h = base*0.9 + 0.1*sin(x*0.6 + seed*3.0);
    if(i == 2){
      float gx = x/17.0 + seed;
      float cid = floor(gx);
      float f = (fract(gx) - 0.5)*17.0 + (hash11(cid*1.3) - 0.5)*6.0;
      float r = hash11(cid + 4.7);
      float wd = 0.8 + 0.6*r;
      h += step(0.5, hash11(cid*2.9 + 1.0))*(1.5 + 1.1*r)*pow(max(0.0, 1.0 - abs(f)/wd), 0.7);
    }
  } else if(s == 2){
    // vagues à crêtes aiguës
    float c1 = 1.0 - abs(sin(x*0.052 + seed));
    float c2 = 1.0 - abs(sin(x*0.121 + seed*1.7));
    h = 1.5*pow(c1,1.8) + 0.6*pow(c2,1.5) - 0.95 + 0.2*base;
  } else {
    // montagnes géométriques : triangles et demi-cercles
    float tri = abs(fract(x*0.031 + seed*0.37) - 0.5)*4.0 - 1.0;
    float semi = sqrt(max(0.0, 1.0 - pow(fract(x*0.045 + seed)*2.0 - 1.0, 2.0)))*2.0 - 1.0;
    h = mix(tri, semi, step(0.5, fract(seed*0.618)))*0.9 + 0.1*base;
  }
  return vec3(h, clamp(h*0.5 + 0.5, 0.0, 1.0), 0.0);
}

// Géométrie d'un plan : (couverture, profondeur sous la crête, crête / étiquette, latéral)
vec4 layerGeo(int i, out vec2 lq){
  float d    = (i == 0) ? 0.72 : (i == 1) ? 0.52 : 0.32;   // éloignement
  float base = (i == 0) ? 2.90 : (i == 1) ? 2.85 : 2.60;
  float amp  = (i == 0) ? 1.50 : (i == 1) ? 2.10 : 2.70;
  float soft = (i == 0) ? 0.30 : (i == 1) ? 0.15 : 0.06;   // flou de profondeur de champ
  float fsc  = (i == 0) ? 1.70 : (i == 1) ? 1.30 : 1.00;
  float seed = float(i)*2.37 + 0.6;
  lq = vLocal*pow(uBaseH/uHalfH, d) + uCamTex*(1.0 - d);
  float x = lq.x*fsc;
  vec3 sh = layerShape(uStyleA, x, seed, i);
  float sf = softOf(uStyleA);
  if(uSeamOn > 0.5){
    // les silhouettes se rejoignent en douceur de part et d'autre de la frontière
    float mw = smoothstep(-1.6, 1.6, vLocal.x - uSeam);
    sh = mix(sh, layerShape(uStyleB, x, seed, i), mw);
    sf = mix(sf, softOf(uStyleB), mw);
  }
  soft *= sf;
  float dep = base + amp*sh.x - lq.y;
  return vec4(smoothstep(-soft, soft, dep), dep, sh.y, sh.z);
}

vec3 monetLeaf(int i, vec2 c, float rnd, float py){
  vec3 base = (i == 0) ? vec3(0.72,0.74,0.88) : (i == 1) ? vec3(0.52,0.70,0.72) : vec3(0.33,0.56,0.50);
  vec3 lite = (i == 0) ? vec3(0.96,0.84,0.80) : (i == 1) ? vec3(0.86,0.88,0.66) : vec3(0.70,0.80,0.44);
  float n = snoise(c*vec2(0.22,0.30) + float(i)*7.0);
  vec3 col = mix(base, lite, smoothstep(-0.1,0.7, n + (rnd - 0.5)*0.9)*smoothstep(4.5,0.0,py)*0.75);
  col = mix(col, vec3(0.40,0.36,0.66), smoothstep(0.5,7.0,py)*(0.30 + 0.35*rnd));
  return col*mix(vec3(1.06,0.99,0.92), vec3(0.93,0.99,1.08), fract(rnd*5.3));
}

vec3 layerMonet(int i, vec2 p){
  vec2 o = p + float(i)*31.0;
  Dab d1 = dab(o, vec2(0.78,1.40), 0.9);
  Dab d2 = dab(o + vec2(0.41,0.73), vec2(0.60,1.05), 0.9);
  return mix(monetLeaf(i, d1.c, d1.rnd, p.y), monetLeaf(i, d2.c, d2.rnd, p.y), d2.blob*0.95);
}

vec3 layerVanGogh(int i, vec2 p){
  vec3 base = (i == 0) ? vec3(0.10,0.20,0.42) : (i == 1) ? vec3(0.06,0.14,0.30) : vec3(0.035,0.085,0.13);
  float s = p.y*2.4 + 0.5*snoise(vec2(p.x*0.2, p.y*0.3) + float(i)*9.0);
  float band = floor(s), fs = fract(s);
  float n = snoise(vec2(p.x*0.5 + band*7.1, band*1.9));
  vec3 col = base*(0.75 + 0.5*hash11(band + float(i)*3.0)) + vec3(0.02,0.06,0.05)*n;
  col = mix(col, (i == 2) ? vec3(0.10,0.22,0.16) : vec3(0.16,0.30,0.50), smoothstep(0.1,0.7,n)*0.5);
  col *= mix(0.6, 1.0, pow(sin(PI*fs), 0.6));
  if(i == 1){
    // fenêtres du village endormi
    vec2 g = p*0.9;
    vec2 id = floor(g);
    vec2 f = fract(g) - 0.5;
    float on = step(0.88, hash21(id + 2.0))*step(0.6,p.y)*step(p.y,4.5);
    col = mix(col, vec3(1.7,1.15,0.35), on*smoothstep(0.17,0.08,max(abs(f.x),abs(f.y))));
  }
  return col;
}

vec3 layerHokusai(int i, vec2 p, float crest){
  vec3 base = (i == 0) ? vec3(0.66,0.70,0.68) : (i == 1) ? vec3(0.34,0.45,0.58) : vec3(0.13,0.23,0.43);
  float st = sin(p.y*3.2 + 1.5*snoise(vec2(p.x*0.15, p.y*0.2) + float(i)*5.0));
  vec3 col = mix(base, base*1.25 + 0.06, smoothstep(0.2,0.5,st)*0.6);
  float fo = 0.35 + 0.9*crest + 0.45*snoise(vec2(p.x*1.1 + float(i)*20.0, p.y*0.6)) + 0.25*snoise(vec2(p.x*3.1, 2.0));
  col = mix(col, vec3(0.95,0.92,0.83), smoothstep(fo + 0.04, fo - 0.04, p.y));
  col = mix(col, vec3(0.08,0.12,0.26), smoothstep(0.07,0.0,abs(p.y - fo))*0.7);
  return col*(0.97 + 0.04*vnoise(p*18.0));
}

vec3 layerKandinsky(int i, vec2 p){
  vec3 col = (i == 0) ? vec3(0.95,0.76,0.28) : (i == 1) ? vec3(0.83,0.27,0.17) : vec3(0.13,0.24,0.58);
  float b = floor(p.y*0.35 + 0.3*sin(p.x*0.2 + float(i)));
  col = mix(col, kPal(hash11(b + float(i)*7.3)), step(0.5,b)*0.85);
  col = mix(col, vec3(0.06,0.05,0.07), smoothstep(0.16,0.10,p.y));
  return col*(0.97 + 0.04*vnoise(p*5.0));
}

vec3 layerStyle(int s, int i, vec2 p, float crest, float lat){
  if(s >= 4) return decorLayer(s, i, p, crest, lat);
  if(s == 0) return layerMonet(i, p);
  if(s == 1) return layerVanGogh(i, p);
  if(s == 2) return layerHokusai(i, p, crest);
  return layerKandinsky(i, p);
}

vec3 layerColor(int i, vec2 lq, vec4 g){
  vec2 p = vec2(lq.x, g.y);
  vec3 c = vec3(0.0);
  if(gM < 0.999){ gSeed = uSeedA; c = layerStyle(uStyleA, i, p, g.z, g.w); }
  if(gM > 0.001){ gSeed = uSeedB; c = mix(c, layerStyle(uStyleB, i, p, g.z, g.w), gM); }
  return c;
}

void main(){
  float zk = uBaseH/uHalfH;
  vec2 sp = vLocal*pow(zk, 0.93);            // le ciel est presque à l'infini
  vec2 par = uCamTex*vec2(0.05,0.10);
  vec2 q = sp + par;
  vec2 off = vec2(par.x, 0.0);

  gM = (uSeamOn > 0.5) ? seamMask(vLocal.x, vLocal.y + uCamTex.y) : 0.0;

  vec2 q0, q1, q2;
  vec4 g0 = layerGeo(0, q0);
  vec4 g1 = layerGeo(1, q1);
  vec4 g2 = layerGeo(2, q2);
  float cover = max(g0.x, max(g1.x, g2.x));

  vec3 col = vec3(0.0);
  if(cover < 0.999){
    float m = gM;
    gProg = uProgA; gSeed = uSeedA;
    col = skyStyle(uStyleA, q, off);
    if(uSeamOn > 0.5){
      gProg = 0.0; gSeed = uSeedB;
      col = mix(col, skyStyle(uStyleB, q, off), m);
    }

    // formes synesthésiques : tableau de Kandinsky, ou ivresse de vitesse partout ailleurs
    float wK = ((uStyleA == 3) ? (1.0 - m) : 0.0) + ((uStyleB == 3) ? m : 0.0);
    float kw = max(wK, max(uFever, uGrace)*0.9);
    if(kw > 0.01){
      vec4 ks = kandShapes(q);
      col = col*(1.0 - ks.a*kw) + ks.rgb*kw;
    }

    // stratosphère : courants ascendants et éclats
    if(uAlt > 0.01){
      float wz  = snoise(vec2(q.x*0.42, q.y*0.045 - uTime*0.55));
      float wz2 = snoise(vec2(q.x*1.1 + 7.0, q.y*0.09 - uTime*0.9));
      float streak = smoothstep(0.55,0.95,wz)*0.6 + smoothstep(0.70,0.98,wz2)*0.4;
      col += vec3(1.0,0.93,0.78)*streak*uAlt*0.35;
      vec2 tg = q*0.9;
      vec2 tid = floor(tg);
      vec2 tf = fract(tg) - 0.5 - (hash22(tid) - 0.5)*0.6;
      float tw = step(0.90, hash21(tid + 0.5))*smoothstep(0.13,0.0,length(tf))
               * (0.5 + 0.5*sin(uTime*4.0 + hash21(tid + 1.0)*TAU));
      col += vec3(1.7,1.45,1.0)*tw*uAlt;
    }
  }

  if(g0.x > 0.001) col = mix(col, layerColor(0, q0, g0), g0.x);
  if(g1.x > 0.001) col = mix(col, layerColor(1, q1, g1), g1.x);
  if(g2.x > 0.001) col = mix(col, layerColor(2, q2, g2), g2.x);

  col = peindre(col, vLocal, vLocal, gM);
  gl_FragColor = vec4(col, 1.0);
}
`;

/* -------------------------------------------------------------------------- */
/*  VAGUES DE PEINTURE (terrain)                                               */
/* -------------------------------------------------------------------------- */

export const TERRAIN_VERT = /* glsl */ `
uniform vec2 uCamTex;
attribute vec3 aData;       // (profondeur sous la surface, pente, hauteur de surface)
varying float vX;
varying vec3 vData;
varying vec2 vRel;
void main(){
  vData = aData;
  vRel = position.xy;
  vX = position.x + uCamTex.x;
  gl_Position = projectionMatrix*viewMatrix*vec4(position, 1.0);
}
`;

// Occulteur : écrit seulement la profondeur pour épargner au ciel les pixels cachés
export const OCCLUDER_VERT = /* glsl */ `
uniform float uMargin;
attribute vec3 aData;
void main(){
  vec3 p = position;
  if(aData.x < 0.0) p.y -= uMargin + 0.35;
  gl_Position = projectionMatrix*viewMatrix*vec4(p, 1.0);
}
`;
export const OCCLUDER_FRAG = /* glsl */ `
void main(){ gl_FragColor = vec4(0.0); }
`;

export const TERRAIN_FRAG = UNIFORMS + NOISE + MORPH + PAINT + DECOR_COMMON + /* glsl */ `
varying float vX;
varying vec3 vData;
varying vec2 vRel;

// p = (x monde, profondeur sous la surface) : les touches épousent la vague.

/* MONET : eau irisée et nénuphars lumineux */
vec3 monetWater(float dep, float rnd, float n, float rf){
  vec3 col = mix(vec3(0.60,0.80,0.78), vec3(0.24,0.52,0.58), smoothstep(0.0,3.5,dep));
  col = mix(col, vec3(0.17,0.25,0.46), smoothstep(2.5,12.0,dep));
  col = mix(col, vec3(0.30,0.20,0.42), smoothstep(9.0,24.0,dep)*0.6);
  float j = (rnd - 0.5)*0.55;
  vec3 irid = 0.62 + 0.38*cos(TAU*((n + j)*0.9 + vec3(0.02,0.36,0.68)));
  col = mix(col, irid, 0.30*smoothstep(7.0,0.5,dep));
  col = mix(col, vec3(1.0,0.86,0.66), smoothstep(0.30,0.80,rf + j)*0.55*smoothstep(6.0,0.0,dep));
  col = mix(col, vec3(0.80,0.70,0.90), smoothstep(-0.30,-0.80,rf + j)*0.35*smoothstep(8.0,0.0,dep));
  return col*mix(vec3(1.06,0.99,0.93), vec3(0.93,0.99,1.08), fract(rnd*5.3))*(0.93 + 0.13*rnd);
}

vec3 terrMonet(vec2 p, float hn){
  float t = uTime;
  // champs de reflets (distorsion de domaine), communs aux deux nappes de touches
  vec2 w = vec2(p.x*0.11, p.y*0.45);
  w += 0.5*vec2(snoise(w*1.9 + vec2(0.0, t*0.07)), snoise(w*1.9 + 31.0 - vec2(t*0.05, 0.0)));
  float n = snoise(w + vec2(t*0.03, 0.0));
  float rf = snoise(vec2(p.x*0.22 + t*0.05, p.y*2.1 - t*0.12));
  Dab d = dab(p, vec2(1.9,0.38), 0.9);
  Dab d2 = dab(p + vec2(0.9,0.21), vec2(1.4,0.30), 0.9);
  vec3 col = mix(monetWater(max(d.c.y, 0.0), d.rnd, n, rf),
                 monetWater(max(d2.c.y - 0.21, 0.0), d2.rnd, n, rf), d2.blob*0.94);
  float bristle = snoise(vec2(p.x*0.9, p.y*10.0));
  col *= 0.97 + 0.03*bristle;
  col += impasto(mix(0.35, 0.6 + 0.4*d2.blob, d2.blob)*(0.8 + 0.2*bristle), p)*0.06;

  // nénuphars
  for(int row=0; row<2; row++){
    float fr = float(row);
    float cell = (row == 0) ? 6.5 : 4.3;
    float y0   = (row == 0) ? 0.85 : 2.3;
    float sc   = (row == 0) ? 1.0 : 0.7;
    float gx = p.x/cell + fr*0.37;
    float id = floor(gx);
    if(hash11(id*1.37 + fr*11.0) > 0.42){
      vec2 lp = vec2((fract(gx) - 0.5)*cell - (hash11(id + 5.0) - 0.5)*cell*0.4,
                     p.y - y0 - (hash11(id + 8.0) - 0.5)*0.5);
      float pad = length(lp/vec2(1.15*sc, 0.27*sc));
      vec3 pc = mix(vec3(0.24,0.48,0.33), vec3(0.52,0.72,0.40), smoothstep(0.95,0.25,pad));
      pc *= 0.9 + 0.2*d.rnd;
      col = mix(col, pc, smoothstep(1.0,0.86,pad)*0.92);
      vec2 fp = (lp - vec2(0.2*sc, -0.15*sc))/vec2(0.40*sc, 0.23*sc);
      float fl = length(fp);
      float petals = 0.82 + 0.18*cos(5.0*atan(fp.y, fp.x));
      float breath = 0.75 + 0.25*sin(t*1.3 + id*2.1);
      vec3 flc = mix(vec3(1.0,0.58,0.74), vec3(1.5,1.12,1.18), smoothstep(0.9,0.1,fl));
      col = mix(col, flc, smoothstep(petals, petals - 0.25, fl));
      col += vec3(1.0,0.62,0.75)*exp(-fl*fl*1.3)*0.30*breath;
    }
  }
  // lumière sur la crête
  col = mix(col, vec3(1.0,0.96,0.86), smoothstep(0.22,0.0,p.y)*0.75);
  return col;
}

/* VAN GOGH : blés de cadmium sur bleu de Prusse, empâtements */
vec3 terrVanGogh(vec2 p, float hn){
  float t = uTime;
  float s = p.y*1.75 + 0.6*snoise(vec2(p.x*0.13, p.y*0.22)) + 0.12*snoise(vec2(p.x*0.9, p.y*0.5));
  float band = floor(s), fs = fract(s);
  float hb = hash11(band*0.913 + 0.4);
  float along = p.x + ((hb > 0.5) ? 1.0 : -1.0)*t*0.3;      // les touches rampent le long de la vague
  vec2 bs = brushStroke(along, fs, band, 2.2 + 2.2*hb);
  float n = snoise(vec2(p.x*0.11, p.y*0.2 + 7.0));
  float L = p.y + (bs.y - 0.5)*3.2 + n*1.6;
  vec3 col = mix(vec3(1.0,0.83,0.20), vec3(0.94,0.58,0.10), smoothstep(-0.5,2.2,L));
  col = mix(col, vec3(0.40,0.52,0.18), smoothstep(1.8,4.2,L));
  col = mix(col, vec3(0.08,0.29,0.36), smoothstep(3.6,7.5,L));
  col = mix(col, vec3(0.04,0.10,0.27), smoothstep(6.5,16.0,L));
  // accents : bleu céruléen dans l'ombre, jaune de Naples sur la crête
  col = mix(col, vec3(0.22,0.48,0.80), step(0.86,bs.y)*smoothstep(2.5,5.5,p.y)*0.8);
  col = mix(col, vec3(1.08,0.96,0.58), step(bs.y,0.16)*smoothstep(3.0,0.0,p.y)*0.8);
  float bris = snoise(vec2(along*0.45, fs*8.0 + band*3.1));
  col *= 1.0 + 0.09*bris;
  col = mix(vec3(0.03,0.06,0.14), col, mix(0.38,1.0,bs.x));
  col *= 1.0 + impasto(bs.x*(0.8 + 0.2*bris), p)*0.5;
  // cerne sombre de la crête
  col = mix(col, vec3(0.05,0.07,0.14), smoothstep(0.13,0.05,p.y)*0.8);
  return col;
}

/* HOKUSAI : indigo, bandes de contour, écume fractale en griffes */
float hokFoam(vec2 p, float hn){
  float cr = smoothstep(-0.2,0.9,hn);
  float fing = 0.5*snoise(vec2(p.x*1.4, 3.7)) + 0.3*snoise(vec2(p.x*3.3, p.y*0.5 + 9.0)) + 0.12*snoise(vec2(p.x*7.0, p.y*1.5));
  return max(0.14, 0.22 + cr*(1.15 + 1.25*fing) + 0.25*abs(fing));
}

vec3 terrHokusai(vec2 p, float hn){
  float dep = p.y;
  vec3 col = mix(vec3(0.09,0.17,0.37), vec3(0.05,0.09,0.22), smoothstep(2.0,14.0,dep));
  float wv = dep*1.25 + 0.9*snoise(vec2(p.x*0.09, dep*0.18));
  float st = sin(wv*PI);
  col = mix(col, vec3(0.34,0.50,0.68), smoothstep(0.15,0.35,st)*0.75*smoothstep(11.0,1.0,dep));
  col = mix(col, vec3(0.74,0.80,0.76), smoothstep(0.90,0.97,st)*0.6*smoothstep(8.0,0.5,dep));
  float fo = hokFoam(p, hn);
  vec3 fc = vec3(0.96,0.93,0.84);
  fc = mix(fc, vec3(0.72,0.80,0.82), smoothstep(0.1,0.6,snoise(vec2(p.x*1.1, dep*2.6 + 2.0)))*0.55*smoothstep(0.1,0.5,dep));
  col = mix(col, fc, smoothstep(fo + 0.03, fo - 0.03, dep));
  col = mix(col, vec3(0.05,0.08,0.20), smoothstep(0.075,0.02,abs(dep - fo))*0.85);
  col *= 0.965 + 0.045*vnoise(p*vec2(14.0,20.0));
  col *= 0.985 + 0.025*snoise(vec2(p.x*0.7, dep*13.0));
  return col;
}

// gouttelettes d'écume au-dessus des crêtes (p.y < 0 au-dessus de la surface)
float hokSpray(vec2 p, float hn){
  float up = -p.y;
  float cr = smoothstep(0.1,0.9,hn);
  vec2 g = vec2(p.x, up)*1.55;
  vec2 id = floor(g);
  vec2 f = fract(g) - 0.5 - (hash22(id + 7.0) - 0.5)*0.4;
  float prob = cr*smoothstep(1.9,0.1,up);
  float rad = 0.16 + 0.22*hash21(id + 3.0);
  return step(1.0 - 0.55*prob, hash21(id))*smoothstep(rad, rad - 0.09, length(f));
}

/* KANDINSKY : bandes géométriques, motifs, cernes noirs, réaction au son */
vec3 terrKandinsky(vec2 p, float hn){
  float t = uTime;
  float dep = p.y;
  const vec3 BLK = vec3(0.06,0.05,0.07);
  float wob = 0.35*sin(p.x*0.21 + t*0.3) + 0.2*sin(p.x*0.53 - t*0.2);
  float sc = 0.62*(1.0 - 0.06*uBands.x);
  float s = (dep + wob*smoothstep(0.0,2.0,dep))*sc;
  float band = floor(s), fs = fract(s);
  float hb = hash11(band*1.37 + 2.0);
  vec3 col = kPal(hb*3.7 + 0.13);
  float cellW = 1.6 + 2.0*hash11(band + 9.0);
  float gx = p.x/cellW;
  float cid = floor(gx), cf = fract(gx);
  float mt = floor(hash11(band*2.9 + 4.0)*4.0);
  vec3 c2 = kPal(hash11(band*5.1 + 7.0) + 0.45);
  if(mt < 1.0){
    col = mix(col, c2, mod(cid + floor(fs*2.0), 2.0));
  } else if(mt < 2.0){
    vec2 dp = vec2((cf - 0.5)*cellW, (fs - 0.5)/sc);
    float r = 0.32*(1.0 + 0.6*uPulse*hash11(cid + band));
    col = mix(col, c2, smoothstep(r, r - 0.06, length(dp)));
  } else if(mt < 3.0){
    col = mix(col, c2, step(0.5, fract((p.x + dep*0.8)*0.9))*0.9);
  }
  col += 0.22*uPulse*step(0.7, hash11(band*3.3 + floor(t*2.0)));
  col = mix(BLK, col, smoothstep(0.05,0.10, min(fs, 1.0 - fs)/sc));
  col = mix(col, BLK, smoothstep(0.20,0.14,dep));
  col *= 0.96 + 0.05*vnoise(p*7.0);
  return col;
}

` + DECOR_TERRAIN + /* glsl */ `
vec3 terrStyle(int s, vec2 p, float hn){
  if(s >= 4) return decorTerrain(s, p, hn);
  if(s == 0) return terrMonet(p, hn);
  if(s == 1) return terrVanGogh(p, hn);
  if(s == 2) return terrHokusai(p, hn);
  return terrKandinsky(p, hn);
}

void main(){
  float dep = vData.x;
  float hn = clamp(vData.z/uAmp, -1.3, 1.3);
  // bord vivant : la surface tremble comme un trait de pinceau
  float wob = 0.045*snoise(vec2(vX*1.7, uTime*0.25)) + 0.02*snoise(vec2(vX*5.0, 1.0));
  float d2 = dep + wob;
  float aa = fwidth(dep)*1.2 + 0.004;
  float body = smoothstep(-aa, aa, d2);
  vec2 p = vec2(vX, max(d2, 0.0));

  gSlope = vData.y;
  float m = (uSeamOn > 0.5) ? seamMask(vRel.x, vRel.y + uCamTex.y) : 0.0;
  gSeed = uSeedA;
  vec3 col = terrStyle(uStyleA, p, hn);
  if(uSeamOn > 0.5){
    gSeed = uSeedB;
    col = mix(col, terrStyle(uStyleB, p, hn), m);
  }

  // ivresse de vitesse : la géométrie contamine la vague
  float fev = max(uFever, uGrace);
  if(fev > 0.01 && uStyleA != 3){
    float veil = smoothstep(0.25,0.75, 0.5 + 0.5*snoise(vec2(vX*0.07 - uTime*0.4, dep*0.3)));
    col = mix(col, terrKandinsky(p, hn), fev*0.55*veil);
  }

  // l'esprit éclaire la peinture
  vec2 dl = vRel - uPlayer;
  col += vec3(1.0,0.70,0.28)*exp(-dot(dl,dl)*0.05)*0.16*(0.6 + uRadiance);

  // gouttelettes d'écume de l'estampe
  float wH = ((uStyleA == 2) ? (1.0 - m) : 0.0) + ((uStyleB == 2) ? m : 0.0);
  float spray = 0.0;
  if(wH > 0.001 && d2 < 0.0) spray = hokSpray(vec2(vX, d2), hn)*wH;

  // la vague prend la peinture de sa surface, qui s'y enfonce en coulures irrégulières
  float dd = max(dep, 0.0);
  col = peindre(col, vec2(vRel.x + 2.4*snoise(vec2(vX*0.11, dd*0.3))*smoothstep(0.0, 3.0, dd), vRel.y + dd), vRel, m);
  col = mix(vec3(0.96,0.93,0.84), col, body);
  gl_FragColor = vec4(col, max(body, spray));
}
`;

/* -------------------------------------------------------------------------- */
/*  RUBANS SUSPENDUS : coups de pinceau flottants sur lesquels on glisse       */
/* -------------------------------------------------------------------------- */

export const RIBBON_VERT = /* glsl */ `
uniform vec2 uCamTex;
attribute vec4 aRib;        // (t le long du ruban, profondeur, épaisseur, graine)
varying vec4 vRib;
varying float vX;
varying vec2 vRel;
void main(){
  vRib = aRib;
  vRel = position.xy;
  vX = position.x + uCamTex.x;
  gl_Position = projectionMatrix*viewMatrix*vec4(position, 1.0);
}
`;

export const RIBBON_FRAG = UNIFORMS + NOISE + MORPH + DECOR_COMMON + DECOR_RIBBON + /* glsl */ `
varying vec4 vRib;
varying float vX;
varying vec2 vRel;

vec3 ribStyle(int s, vec2 p, float v, float n1, float n2, float seed){
  if(s >= 4) return decorRibbon(s, p, v, n1, n2, seed);
  if(s == 0){
    // Monet : glycine et menthe, rehauts crème
    vec3 c = mix(vec3(0.80,0.66,0.90), vec3(0.62,0.80,0.80), smoothstep(-0.5,0.6,n2)*0.7);
    c = mix(c, vec3(1.0,0.90,0.84), smoothstep(0.25,0.8,n1)*0.55);
    c = mix(c, vec3(0.96,0.70,0.78), smoothstep(-0.2,-0.8,n1)*0.4);
    return mix(c, vec3(0.44,0.40,0.70), smoothstep(0.35,1.0,v)*0.75);
  }
  if(s == 1){
    // Van Gogh : volute jaune pâle et bleu, sillons sombres
    float sb = v*4.0 + 0.4*n2;
    float hb = hash11(floor(sb) + seed*31.0);
    vec3 c = mix(vec3(0.98,0.85,0.36), vec3(0.40,0.62,0.88), step(0.5,hb));
    c = mix(c, vec3(0.95,0.95,0.85), smoothstep(0.4,0.8,n1)*0.5);
    return mix(vec3(0.04,0.08,0.20), c, mix(0.45,1.0,pow(sin(PI*fract(sb)),0.6)));
  }
  if(s == 2){
    // Hokusai : nuage-vague indigo coiffé d'écume
    float fo = 0.30 + 0.16*n2 + 0.08*n1;
    vec3 c = mix(vec3(0.12,0.22,0.44), vec3(0.36,0.52,0.70), smoothstep(0.2,0.5,sin(v*14.0 + n2)));
    c = mix(c, vec3(0.96,0.93,0.84), smoothstep(fo + 0.03, fo - 0.03, v));
    return mix(c, vec3(0.05,0.08,0.20), smoothstep(0.06,0.015,abs(v - fo))*0.85);
  }
  // Kandinsky : aplat franc, bande de motifs, cerne noir
  vec3 c = kPal(seed*7.0);
  c = mix(c, kPal(seed*7.0 + 0.45), step(0.35,v)*step(v,0.6)*step(0.5,fract(p.x*0.45)));
  return mix(c, vec3(0.06,0.05,0.07), smoothstep(0.74,0.80,v));
}

void main(){
  float t = vRib.x, dep = vRib.y, th = max(vRib.z, 0.001), seed = vRib.w;
  float v = dep/th;
  float aa = fwidth(dep)*1.2 + 0.004;
  vec2 p = vec2(vX + seed*91.0, dep);
  float n1 = snoise(vec2(p.x*0.30, v*7.0 + seed*13.0));    // stries de poils du pinceau
  float n2 = snoise(vec2(p.x*0.10, v*3.0 - seed*7.0));

  // forme : arête supérieure nette, dessous et extrémités en brosse sèche
  float top = smoothstep(-aa, aa, dep);
  float a = top*smoothstep(1.0,0.72, v + 0.22*n1);
  a *= smoothstep(0.0,0.06, min(t, 1.0 - t) + 0.03*n1);

  gSeed = uSeedA;
  vec3 col = ribStyle(uStyleA, p, v, n1, n2, seed);
  if(uSeamOn > 0.5){
    gSeed = uSeedB;
    col = mix(col, ribStyle(uStyleB, p, v, n1, n2, seed), seamMask(vRel.x, vRel.y + uCamTex.y));
  }
  col *= 1.0 + impasto((0.6 + 0.4*n1)*smoothstep(1.0,0.6,v), p)*0.35;

  // rail de lumière : signale la surface de glisse
  float rw = 0.17*pow(uHalfH/uBaseH, 0.7);
  float rail = smoothstep(rw, rw*0.18, dep)*top;
  col = mix(col, vec3(1.30,1.08,0.70), rail*(0.72 + 0.28*sin(uTime*2.2 + p.x*0.35)));

  vec2 dl = vRel - uPlayer;
  col += vec3(1.0,0.70,0.28)*exp(-dot(dl,dl)*0.05)*0.22*(0.6 + uRadiance);

  gl_FragColor = vec4(col, a);
}
`;

/* -------------------------------------------------------------------------- */
/*  LE CADRE : montant doré que l'on franchit pour entrer dans la toile suivante */
/* -------------------------------------------------------------------------- */

export const FRAME_VERT = /* glsl */ `
uniform vec2 uCamTex;
varying vec2 vF;            // (travers -1..1, hauteur monde)
void main(){
  vec4 w = modelMatrix*vec4(position, 1.0);
  vF = vec2(position.x*2.0, w.y + uCamTex.y);
  gl_Position = projectionMatrix*viewMatrix*w;
}
`;

export const FRAME_FRAG = UNIFORMS + NOISE + /* glsl */ `
varying vec2 vF;
void main(){
  float x = vF.x, y = vF.y;
  float ax = abs(x);
  // moulure : gorge centrale bombée, deux baguettes, rinceau et perles sculptés
  float h = 0.5 + 0.5*cos(clamp(x/0.62, -1.0, 1.0)*PI);
  h += 0.30*smoothstep(0.10,0.0,abs(ax - 0.55));
  float vine = smoothstep(0.10,0.02, abs(x - 0.30*sin(y*1.7)));
  float leafs = smoothstep(0.30,0.05, length(vec2(x + 0.30*sin(y*1.7 + 1.57), fract(y*0.54) - 0.5)*vec2(3.0,1.6)));
  float beads = smoothstep(0.42,0.20, length(vec2((ax - 0.55)*7.0, fract(y*1.3) - 0.5)));
  h += 0.22*vine + 0.25*leafs + 0.22*beads;
  float light = clamp(0.30 + 0.62*h - 0.30*x, 0.0, 1.4);
  vec3 col = mix(vec3(0.27,0.14,0.04), vec3(0.94,0.70,0.25), smoothstep(0.1,1.0,light));
  col = mix(col, vec3(1.45,1.20,0.68), smoothstep(1.0,1.3,light)*0.85);
  col *= 0.90 + 0.12*snoise(vec2(x*3.0, y*9.0));
  float post = smoothstep(0.66,0.62,ax);
  float shadow = smoothstep(1.0,0.62,ax)*0.42;
  gl_FragColor = vec4(mix(vec3(0.10,0.05,0.02), col, post), max(post, shadow));
}
`;

/* -------------------------------------------------------------------------- */
/*  L'ESPRIT : silhouette de lumière et d'encre dorée                          */
/* -------------------------------------------------------------------------- */

export const SPIRIT_VERT = /* glsl */ `
varying vec2 vP;
void main(){
  vP = position.xy;
  gl_Position = projectionMatrix*modelViewMatrix*vec4(position, 1.0);
}
`;

export const SPIRIT_FRAG = UNIFORMS + NOISE + /* glsl */ `
uniform float uWing;     // ailes déployées (vol plané)
uniform float uDive;     // plongeon (compression)
uniform float uSquash;   // écrasement à l'impact
uniform float uGhost;    // invulnérabilité : la silhouette clignote
varying vec2 vP;

float sdSeg(vec2 p, vec2 a, vec2 b, float ra, float rb){
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa,ba)/dot(ba,ba), 0.0, 1.0);
  return length(pa - ba*h) - mix(ra, rb, h);
}

void main(){
  float t = uTime;
  vec2 p = vP;
  // étirement de vitesse / compression de plongeon / écrasement d'impact
  float st = 1.0 + 0.22*uDive + 0.004*uSpeed;
  p.x /= st*(1.0 + 0.30*uSquash);
  p.y *= mix(1.0, st, 0.6)*(1.0 + 0.45*uSquash);
  // tremblement d'encre
  vec2 wp = p + 0.035*vec2(snoise(p*3.0 + t*0.8), snoise(p*3.0 - t*0.7 + 5.0));

  // corps : goutte de pinceau
  float body = sdSeg(wp, vec2(0.30,0.0), vec2(-0.78, -0.02 + 0.06*sin(t*5.0)), 0.30, 0.02);

  // ailes : deux voiles qui s'ouvrent en vol
  float flap = 0.10 + 0.12*sin(t*2.6);
  vec2 sh = vec2(0.12,0.05);
  vec2 e1 = sh + mix(vec2(-0.22,0.05),  vec2(-0.25, 0.48 + flap*0.6), uWing);
  vec2 t1 = sh + mix(vec2(-0.45,0.06),  vec2(-0.78, 0.82 + flap),     uWing);
  float wing1 = min(sdSeg(wp, sh, e1, 0.13, 0.10), sdSeg(wp, e1, t1, 0.10, 0.012));
  vec2 e2 = sh + mix(vec2(-0.22,-0.03), vec2(-0.30,-0.36 - flap*0.5), uWing);
  vec2 t2 = sh + mix(vec2(-0.45,-0.04), vec2(-0.86,-0.56 - flap*0.8), uWing);
  float wing2 = min(sdSeg(wp, sh, e2, 0.11, 0.08), sdSeg(wp, e2, t2, 0.08, 0.010));
  float d = smin(body, min(wing1, wing2), 0.08);

  float aa = fwidth(d) + 0.004;
  float fill = smoothstep(aa, -aa, d);
  float inner = clamp(-d/0.28, 0.0, 1.0);

  vec3 gold = vec3(1.0,0.74,0.26);
  vec3 hot  = vec3(1.22,1.02,0.66);
  vec3 ink  = vec3(0.24,0.11,0.02);
  float mar = snoise(wp*4.5 + vec2(-t*1.5, 0.0));           // marbrure d'encre en mouvement
  vec3 col = mix(gold*(0.85 + 0.3*mar), hot, smoothstep(0.35,1.0, inner + 0.15*mar));
  col = mix(ink, col, smoothstep(0.02,0.13,-d));             // cerne d'encre sépia, épais : la silhouette prime

  float dd = max(d, 0.0);
  float glow = exp(-dd*5.5)*(0.26 + 0.10*uRadiance);
  vec3 halo = vec3(1.0,0.58,0.16)*glow*(1.0 - fill);

  // voile d'encre : détache la silhouette des fonds clairs
  float veil = exp(-dd*4.5)*0.50*(1.0 - fill);
  float fade = smoothstep(2.35,1.6,length(vP));
  fade *= mix(1.0, 0.30 + 0.70*step(0.5, fract(uTime*7.0)), uGhost);
  gl_FragColor = vec4((col*fill + halo + ink*0.5*veil)*fade, max(fill, veil)*fade);    // alpha prémultiplié
}
`;

/* -------------------------------------------------------------------------- */
/*  LE SILLAGE : ruban d'encre dorée                                           */
/* -------------------------------------------------------------------------- */

export const TRAIL_VERT = /* glsl */ `
attribute vec2 aUV;
varying vec2 vUV;
void main(){
  vUV = aUV;
  gl_Position = projectionMatrix*viewMatrix*vec4(position, 1.0);
}
`;

export const TRAIL_FRAG = UNIFORMS + NOISE + /* glsl */ `
varying vec2 vUV;
void main(){
  float u = vUV.x, v = vUV.y;
  float n = snoise(vec2(u*9.0 - uTime*1.6, v*1.6));
  float edge = 1.0 - abs(v);
  float w = smoothstep(0.0,0.35, edge + 0.25*n*u);
  float core = smoothstep(0.35,1.0,edge);
  vec3 gold = vec3(1.0,0.72,0.24);
  vec3 hot  = vec3(1.15,0.92,0.52);
  vec3 ink  = vec3(0.33,0.17,0.04);
  vec3 col = mix(ink, gold, smoothstep(0.05,0.45, edge + 0.2*n));
  col = mix(col, hot, core*core*(1.0 - u)*0.7);
  float a = w*pow(1.0 - u, 0.8);
  a *= smoothstep(-0.7,-0.2, n + (1.0 - u)*1.6 - 0.6);       // l'encre se délite en fin de ruban
  gl_FragColor = vec4(col*a, a);
}
`;

/* -------------------------------------------------------------------------- */
/*  PARTICULES & LUCIOLES (quads instanciés)                                   */
/* -------------------------------------------------------------------------- */

export const PARTICLE_VERT = /* glsl */ `
attribute vec3 iPos;      // x, y (relatifs caméra), rotation
attribute vec2 iSize;
attribute vec4 iColor;
attribute vec2 iKind;     // (type, graine)
varying vec2 vUv;
varying vec4 vColor;
varying vec2 vKind;
void main(){
  vUv = position.xy*2.0;
  vColor = iColor;
  vKind = iKind;
  vec2 c = position.xy*iSize;
  float cs = cos(iPos.z), sn = sin(iPos.z);
  vec2 r = vec2(c.x*cs - c.y*sn, c.x*sn + c.y*cs);
  gl_Position = projectionMatrix*viewMatrix*vec4(iPos.xy + r, 0.0, 1.0);
}
`;

export const PARTICLE_FRAG = /* glsl */ `
precision highp float;
#define TAU 6.28318530718
uniform float uTime;
varying vec2 vUv;
varying vec4 vColor;
varying vec2 vKind;

vec3 pal7(float h){
  float i = floor(fract(h)*7.0);
  if(i < 1.0) return vec3(0.84,0.17,0.13);
  if(i < 2.0) return vec3(0.97,0.78,0.10);
  if(i < 3.0) return vec3(0.11,0.23,0.60);
  if(i < 4.0) return vec3(0.93,0.47,0.12);
  if(i < 5.0) return vec3(0.45,0.22,0.52);
  if(i < 6.0) return vec3(0.18,0.55,0.56);
  return vec3(0.90,0.35,0.50);
}

// Objets propres aux peintres. vColor.a = 1 + éclat (quand l'esprit vient de les toucher).
vec4 gadget(float kind){
  const vec3 BLK = vec3(0.07,0.06,0.08);
  vec2 u = vUv;
  float r = length(u), ang = atan(u.y, u.x);
  float skin = floor(vKind.y), sd = fract(vKind.y);
  float hit = vColor.a - 1.0;
  vec3 col = vec3(0.0);
  float a = 0.0, add = 0.0;

  if(kind < 3.5){
    // fleur-trampoline : nénuphar (Monet) ou fleur de prunier (Kōrin)
    float pad = length(u*vec2(1.0,2.2));
    a = smoothstep(1.0,0.90,pad);
    col = mix(vec3(0.20,0.46,0.30), vec3(0.56,0.76,0.42), smoothstep(0.95,0.2,pad));
    col = mix(col, vec3(0.10,0.25,0.18), smoothstep(0.05,0.0,abs(u.y*2.2 - u.x*0.5))*step(0.0,u.x)*0.6);
    vec2 fp = (u - vec2(0.0,0.20))*vec2(2.4,3.0);
    float fl = length(fp);
    float pet = 0.80 + 0.20*cos(5.0*atan(fp.y,fp.x) + uTime*0.5);
    vec3 fc = (skin < 0.5) ? mix(vec3(1.0,0.58,0.74), vec3(1.4,1.12,1.18), smoothstep(0.9,0.1,fl))
                           : mix(vec3(0.86,0.16,0.20), vec3(1.4,1.20,1.10), smoothstep(0.9,0.1,fl));
    float fm = smoothstep(pet, pet - 0.2, fl);
    col = mix(col, fc*(1.0 + hit), fm);
    a = max(a, fm);
    add = exp(-dot(u,u)*2.2)*(0.22 + 0.6*hit)*(0.75 + 0.25*sin(uTime*3.0 + sd*40.0));
    return vec4(col*a + vec3(1.0,0.75,0.8)*add*(1.0 - a), a);
  }
  if(kind < 4.5){
    // tourbillon : trois bras de touches qui tournent
    float sp = fract(ang/TAU*3.0 + r*2.2 - uTime*0.45);
    float arm = smoothstep(0.0,0.15,sp)*smoothstep(0.60,0.30,sp);
    float dash = 0.55 + 0.45*sin(ang*9.0 - uTime*2.0 + r*14.0);
    a = arm*dash*smoothstep(1.0,0.75,r)*smoothstep(0.05,0.30,r)*(0.85 + hit);
    col = mix(vColor.rgb, vec3(1.25,1.20,0.95), smoothstep(0.6,0.1,r));
    return vec4(col*a, a*0.55);
  }
  if(kind < 5.5){
    // forme rebondissante
    if(skin < 0.5){
      // Kandinsky : cercles concentriques
      a = smoothstep(0.93,0.88,r);
      float rr = r*4.0;
      col = pal7(sd*7.0 + floor(rr)*0.29);
      col = mix(BLK, col, smoothstep(0.0,0.14,min(fract(rr), 1.0 - fract(rr))));
      col = mix(col, BLK, smoothstep(0.80,0.84,r));
    } else if(skin < 1.5){
      // Klimt : médaillon d'or à spirale
      a = smoothstep(0.93,0.88,r);
      float sp = abs(fract(ang/TAU + r*2.6 - uTime*0.08) - 0.5);
      col = mix(vec3(0.95,0.72,0.26), vec3(0.34,0.19,0.05), smoothstep(0.33,0.44,sp));
      col = mix(col, vec3(0.30,0.17,0.05), smoothstep(0.80,0.84,r));
      col += vec3(0.5,0.38,0.12)*max(0.0, sin(uTime*2.5 + ang*3.0))*0.25;
    } else if(skin < 2.5){
      // Seurat : ombrelle
      float dome = step(-0.12,u.y);
      a = smoothstep(0.93,0.88,r)*dome;
      float seg = floor((ang/3.14159 + 0.0)*7.0);
      col = mix(vec3(0.95,0.46,0.20), vec3(0.96,0.88,0.70), mod(seg,2.0));
      col *= 0.82 + 0.18*smoothstep(0.9,0.2,r);
      col = mix(col, vec3(0.30,0.20,0.14), smoothstep(0.86,0.90,r));
      float pole = smoothstep(0.045,0.02,abs(u.x))*step(u.y,-0.10)*step(-0.92,u.y);
      col = mix(col, vec3(0.30,0.20,0.14), pole);
      a = max(a, pole);
    } else {
      // Matisse : feuille découpée
      float R = 0.60 + 0.28*cos(5.0*ang + sd*TAU);
      a = smoothstep(R, R - 0.05, r);
      col = vColor.rgb;
    }
    col *= 1.0 + 0.9*hit;
    return vec4(col*a, a);
  }
  if(kind < 6.5){
    // colonne d'air ascendant : faisceau et stries qui montent
    float beam = smoothstep(1.0,0.15,abs(u.x));
    float st = 0.5 + 0.5*sin(u.y*26.0 - uTime*5.0 + sin(u.x*5.0 + u.y*9.0)*2.0);
    float streak = smoothstep(0.55,1.0,st)*smoothstep(0.9,0.2,abs(u.x));
    a = (beam*0.10 + streak*0.24)*smoothstep(1.0,0.55,abs(u.y))*(1.0 + hit);
    return vec4(vec3(1.0,0.84,0.52)*a, a*0.55);
  }
  if(kind < 7.5){
    // flèche de Klee
    float dS = max(abs(u.y) - 0.15, max(-0.85 - u.x, u.x - 0.25));
    float dH = max(0.18 - u.x, abs(u.y) - (0.90 - u.x)*0.72);
    float d = min(dS, dH);
    a = smoothstep(0.03,-0.03,d);
    col = mix(vColor.rgb, vec3(1.25,1.0,0.5), 0.5 + 0.5*sin(uTime*6.0 - u.x*7.0));
    col = mix(BLK, col, smoothstep(-0.03,-0.10,d));
    col *= 1.0 + hit;
    return vec4(col*a, a);
  }
  // tache d'encre : noire, bords vivants, liseré cramoisi pour dire le danger
  float edge = 0.60 + 0.06*sin(ang*5.0 + uTime*1.3 + sd*30.0) + 0.05*sin(ang*9.0 - uTime*2.1) + 0.05*sin(ang*3.0 + sd*11.0);
  a = smoothstep(edge, edge - 0.07, r);
  col = vec3(0.05,0.03,0.07) + vec3(0.55,0.05,0.12)*smoothstep(edge - 0.28, edge, r)*0.85;
  float aura = exp(-max(r - edge, 0.0)*7.0)*0.40*(0.75 + 0.25*sin(uTime*4.0 + sd*20.0));
  return vec4(col*a + vec3(0.45,0.02,0.10)*aura*(1.0 - a), max(a, aura*0.7));
}

void main(){
  float r = length(vUv);
  float A = vColor.a;
  if(vKind.x > 2.5){ gl_FragColor = gadget(vKind.x); return; }
  if(vKind.x < 0.5){
    // goutte de pigment
    float a = smoothstep(1.0,0.72,r)*A;
    vec3 col = vColor.rgb*(0.72 + 0.28*smoothstep(1.0,0.35,r));
    gl_FragColor = vec4(col*a, a);
  } else if(vKind.x < 1.5){
    // étincelle (semi-additive)
    float a = exp(-r*r*4.5)*A*smoothstep(1.0,0.8,r);
    gl_FragColor = vec4(vColor.rgb*a, a*0.35);
  } else {
    // luciole : petit soleil cerné d'encre + éclat à quatre branches
    vec2 u = abs(vUv);
    float tw = 0.75 + 0.25*sin(uTime*3.0 + vKind.y*6.2831);
    float core = smoothstep(0.24,0.17,r);
    float ring = smoothstep(0.055,0.0,abs(r - 0.29))*0.6;
    float halo = exp(-r*r*7.0)*0.30;
    float star = exp(-u.x*30.0)*exp(-u.y*3.0) + exp(-u.y*30.0)*exp(-u.x*3.0);
    float fade = smoothstep(1.0,0.7,max(u.x,u.y));
    vec3 col = mix(vec3(1.25,0.92,0.36), vec3(1.6,1.4,1.0), smoothstep(0.16,0.0,r))*core
             + vec3(0.30,0.15,0.03)*ring*(1.0 - core)
             + vColor.rgb*(halo + star*0.7*tw)*fade;
    float a = max(core, ring);
    gl_FragColor = vec4(col*A, a*A);
  }
}
`;

/* -------------------------------------------------------------------------- */
/*  POST-TRAITEMENT FINAL                                                      */
/*  ondes de choc de pigments, aberration chromatique, vignettage organique,   */
/*  grain de toile                                                             */
/* -------------------------------------------------------------------------- */

export const POST_VERT = /* glsl */ `
varying vec2 vUv;
void main(){
  vUv = uv;
  gl_Position = projectionMatrix*modelViewMatrix*vec4(position, 1.0);
}
`;

export const POST_FRAG = /* glsl */ `
precision highp float;
#define PI 3.14159265359
#define TAU 6.28318530718
uniform sampler2D tDiffuse;
uniform vec2  uRes;
uniform float uPixelRatio;
uniform float uTime;
uniform float uAberr;
uniform float uFlash;
uniform float uHurt;          // blessure : la couleur se retire
uniform float uDanger;        // dernière vie : le bord saigne
uniform float uGrace;         // état de grâce : tout vire à l'or
uniform vec2  uBlanc;         // (x écran du front de toile vierge, actif)
uniform vec4  uShock[4];      // (centre uv, rayon, force)
uniform vec3  uShockCol[4];
varying vec2 vUv;
` + NOISE + /* glsl */ `
void main(){
  vec2 uv = vUv;
  float asp = uRes.x/uRes.y;

  // --- ondes de choc : réfraction + couronne de pigments projetés
  vec4 pig = vec4(0.0);
  for(int i=0;i<4;i++){
    vec4 s = uShock[i];
    if(s.w <= 0.001) continue;
    vec2 d = (vUv - s.xy)*vec2(asp, 1.0);
    float r = length(d) + 1e-4;
    float x = (r - s.z)/(0.014 + 0.06*s.z);
    float ring = exp(-x*x);
    uv += (d/r)*vec2(1.0/asp, 1.0)*x*ring*s.w*0.045;
    // couronne éclaboussée : coulées radiales + gouttelettes
    float ang = atan(d.y,d.x);
    float nz = snoise(vec2(ang*4.0, r*5.0 + float(i)*7.0)) + 0.7*snoise(d*38.0 + float(i)*3.0);
    float spl = smoothstep(0.30,0.70, ring*(0.85 + 0.75*nz))*min(1.0, s.w*1.6);
    pig = vec4(uShockCol[i]*spl + pig.rgb*(1.0 - spl), spl + pig.a*(1.0 - spl));
  }

  // --- aberration chromatique radiale
  vec2 cc = uv - 0.5;
  vec2 o = cc*uAberr*(0.35 + 2.2*dot(cc,cc));
  vec3 col;
  col.r = texture2D(tDiffuse, uv + o).r;
  col.g = texture2D(tDiffuse, uv).g;
  col.b = texture2D(tDiffuse, uv - o).b;

  col = col*(1.0 - pig.a*0.72) + pig.rgb*0.72;
  col += vec3(1.0,0.80,0.45)*uFlash*0.10;

  // --- épaule douce des hautes lumières
  vec3 over = max(col - 0.78, 0.0);
  col = min(col, 0.78) + 0.22*tanh(over/0.22);

  // --- état de grâce : lumière d'or
  col = mix(col, col*vec3(1.14,1.02,0.78) + vec3(0.07,0.045,0.0), uGrace*0.65);

  // --- vignettage organique (bords irréguliers, teinte sépia)
  vec2 vc = (vUv - 0.5)*vec2(1.05,1.25);
  float vn = 0.06*snoise(vUv*2.3 + uTime*0.02) + 0.02*snoise(vUv*9.0);
  float vig = smoothstep(0.40,0.95, length(vc) + vn);
  col = mix(col, col*vec3(0.46,0.37,0.34), vig*0.8);

  // --- blessure : la couleur se retire, le bord saigne
  col = mix(col, vec3(luma(col))*vec3(1.05,0.92,0.85), uHurt*0.6);
  col = mix(col, vec3(0.48,0.03,0.06), smoothstep(0.30,0.95, length(vc) + vn)*max(uHurt*0.85, uDanger*0.38));

  // --- le Blanc : la toile vierge ronge la peinture depuis la gauche
  if(uBlanc.y > 0.5){
    float bn = 0.06*snoise(vec2(vUv.y*5.0, uTime*0.3)) + 0.025*snoise(vec2(vUv.y*17.0, uTime*0.7 + 3.0))
             + 0.012*snoise(vUv*vec2(40.0,60.0));
    float dx = vUv.x - uBlanc.x + bn;                       // > 0 : en avant du front
    vec3 paper = vec3(0.93,0.90,0.83);
    // la peinture pâlit à l'approche, coule au bord, puis il ne reste que la toile
    col = mix(col, mix(vec3(luma(col)), paper, 0.55), smoothstep(0.24,0.0,dx)*0.6);
    float drips = smoothstep(0.06,0.0, dx - 0.05*max(0.0, snoise(vec2(vUv.y*40.0, 1.0))));
    col = mix(col, paper, max(smoothstep(0.02,-0.03,dx), drips*0.85));
  }

  // --- grain de toile : trame tissée + dent du papier + grain vivant
  vec2 px = gl_FragCoord.xy/uPixelRatio;
  float weave = sin(px.x*2.1)*sin(px.y*2.1);
  float thread = 0.5*sin(px.x*2.1 + 0.6*sin(px.y*0.31)) + 0.5*sin(px.y*2.1 + 0.6*sin(px.x*0.27));
  float tooth = vnoise(px*0.55) - 0.5;
  float lum = luma(col);
  col *= 1.0 + (weave*0.022 + thread*0.012 + tooth*0.05)*(1.15 - 0.6*lum);
  col += (hash21(px + fract(uTime)*91.7) - 0.5)*0.014;

  gl_FragColor = vec4(col, 1.0);
}
`;
