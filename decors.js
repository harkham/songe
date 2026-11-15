// decors.js — GLSL des peintures de Klimt, Seurat, Munch, Turner, Matisse, Klee, Kōrin
// et Pollock, telles qu'elles naissent sur le rouleau.
// Ces blocs sont assemblés par shaders.js ; ils s'appuient sur ses fonctions communes
// (bruits, dab, brushStroke, impasto) et sur les globales gProg / gSeed.
//
// Styles : 4 Klimt · 5 Seurat · 6 Munch · 7 Turner · 8 Matisse · 9 Klee · 10 Kōrin · 11 Pollock

/* -------------------------------------------------------------------------- */
/*  Palettes et motifs partagés                                                */
/* -------------------------------------------------------------------------- */

export const DECOR_COMMON = /* glsl */ `
// feuilles d'automne (Klimt)
vec3 leafCol(float r){
  float i = floor(fract(r)*5.0);
  if(i < 1.0) return vec3(0.86,0.25,0.10);
  if(i < 2.0) return vec3(0.96,0.52,0.10);
  if(i < 3.0) return vec3(1.00,0.78,0.18);
  if(i < 4.0) return vec3(0.58,0.20,0.10);
  return vec3(0.62,0.56,0.16);
}

// feuille d'or : carrés battus, jointures et craquelures
float goldLeaf(vec2 p){
  vec2 g = p/1.6;
  vec2 id = floor(g), f = fract(g);
  float tone = 0.80 + 0.20*hash21(id);
  float seam = smoothstep(0.0,0.04, min(min(f.x,1.0-f.x), min(f.y,1.0-f.y)));
  float crack = smoothstep(0.02,0.07, abs(snoise(p*1.7)));
  return tone*(0.84 + 0.16*seam)*(0.90 + 0.10*crack);
}

vec3 munchPal(float h){
  float i = floor(fract(h)*6.0);
  if(i < 1.0) return vec3(0.88,0.24,0.10);
  if(i < 2.0) return vec3(0.97,0.52,0.12);
  if(i < 3.0) return vec3(0.99,0.78,0.30);
  if(i < 4.0) return vec3(0.72,0.14,0.12);
  if(i < 5.0) return vec3(0.95,0.62,0.20);
  return vec3(0.48,0.62,0.60);
}

vec3 turnerRamp(float x){
  vec3 c = mix(vec3(1.22,1.12,0.90), vec3(1.00,0.84,0.46), smoothstep(0.0,0.22,x));
  c = mix(c, vec3(0.94,0.60,0.32), smoothstep(0.18,0.48,x));
  c = mix(c, vec3(0.62,0.50,0.52), smoothstep(0.42,0.72,x));
  return mix(c, vec3(0.30,0.36,0.46), smoothstep(0.66,1.05,x));
}

vec3 matPal(float h){
  float i = floor(fract(h)*7.0);
  if(i < 1.0) return vec3(0.10,0.20,0.62);
  if(i < 2.0) return vec3(0.26,0.56,0.84);
  if(i < 3.0) return vec3(0.96,0.52,0.10);
  if(i < 4.0) return vec3(0.10,0.56,0.34);
  if(i < 5.0) return vec3(0.88,0.20,0.46);
  if(i < 6.0) return vec3(0.98,0.82,0.16);
  return vec3(0.07,0.06,0.08);
}

// algue découpée (Matisse) : tige et lobes alternés
float sdAlgue(vec2 f){
  float d = max(abs(f.x) - 0.09, abs(f.y) - 0.95);
  for(int k=0;k<5;k++){
    float fk = float(k);
    vec2 c = vec2((mod(fk,2.0) < 1.0) ? 0.30 : -0.30, -0.78 + 0.39*fk);
    d = min(d, length((f - c)*vec2(1.0,1.3)) - 0.27);
  }
  return d;
}

// semis de formes découpées : masque 0..1
float cutout(vec2 p, float cell, float so){
  vec2 g = p/cell;
  vec2 id = floor(g);
  if(hash21(id + so) < 0.42) return 0.0;
  vec2 r = hash22(id + so + 3.1);
  vec2 f = (fract(g) - 0.5)*cell - (r - 0.5)*cell*0.25;
  f = rot((r.x - 0.5)*1.6)*f/(cell*0.36*(0.8 + 0.4*r.y));
  return smoothstep(0.04,-0.01, sdAlgue(f));
}

vec3 kleePal(float h){
  float i = floor(fract(h)*7.0);
  if(i < 1.0) return vec3(0.93,0.50,0.16);
  if(i < 2.0) return vec3(0.80,0.22,0.16);
  if(i < 3.0) return vec3(0.90,0.72,0.30);
  if(i < 4.0) return vec3(0.90,0.55,0.60);
  if(i < 5.0) return vec3(0.20,0.36,0.66);
  if(i < 6.0) return vec3(0.25,0.50,0.36);
  return vec3(0.45,0.28,0.56);
}

// carreaux de Klee : rectangles parfois coupés en deux triangles.
// renvoie (joint 0..1, aléa du carreau, -) et le centre du carreau
vec3 kleeTile(vec2 p, vec2 size, out vec2 c){
  vec2 g = p/size;
  vec2 id = floor(g), f = fract(g);
  float r = hash21(id + 0.3);
  float diag = step(0.62, hash21(id + 5.1));
  float way = step(0.5, hash21(id + 8.8));
  float u = mix(1.0 - f.x - f.y, f.x - f.y, way);          // distance signée à la diagonale
  float rr = fract(r + diag*step(0.0,u)*0.37);
  float dj = min(min(f.x,1.0-f.x)*size.x, min(f.y,1.0-f.y)*size.y);
  dj = mix(dj, min(dj, abs(u)*0.707*min(size.x,size.y)), diag);
  c = p + (0.5 - f)*size;
  return vec3(smoothstep(0.03,0.09,dj), rr, 0.0);
}

// Seurat : division du ton en points purs
vec3 seuratDot(vec3 base, float r){
  float k = fract(r*7.13);
  vec3 c = base*mix(vec3(1.14,1.0,0.84), vec3(0.84,0.98,1.16), step(0.5,k));
  c = mix(c, vec3(1.0) - base*0.9, step(0.94,k)*0.30);        // touche complémentaire, discrète
  c = mix(c, vec3(1.0,0.97,0.86), step(k,0.12)*0.5);           // touche de lumière
  return c*(0.90 + 0.2*fract(r*3.7));
}

// palette en cosinus tirée d'une graine (Pollock) — même formule que dans tableaux.js
vec3 seedPal(float t, float seed){
  float k = 0.35 + 0.65*hash11(seed*1.7 + 1.0);
  float o = hash11(seed*3.1 + 0.3);
  return 0.52 + 0.44*cos(TAU*(t*0.85 + vec3(0.0,0.33,0.67)*k + o));
}

// coulure de peinture : ligne sinueuse d'épaisseur variable + éclaboussures
float drip(vec2 p, float k, float seed){
  vec2 w = p + seed*17.0 + k*31.0;
  w += 1.4*vec2(snoise(w*0.13), snoise(w*0.13 + 7.0));
  float n = snoise(w*0.22) + 0.5*snoise(w*0.47 + 3.0);
  float th = 0.035 + 0.045*(0.5 + 0.5*snoise(w*0.31 + 9.0));
  float ln = smoothstep(th, th*0.4, abs(n));
  vec2 g = w*0.9;
  vec2 id = floor(g);
  vec2 f = fract(g) - 0.5 - (hash22(id) - 0.5)*0.7;
  float rad = 0.05 + 0.22*pow(hash21(id + 2.0), 4.0);
  return max(ln, step(0.55, hash21(id))*smoothstep(rad, rad*0.6, length(f)));
}
`;

/* -------------------------------------------------------------------------- */
/*  Ciels                                                                      */
/* -------------------------------------------------------------------------- */

export const DECOR_SKY = /* glsl */ `
/* KLIMT : lumière d'or filtrant sous une canopée de touches rousses */
vec3 skyKlimt(vec2 q, vec2 off){
  float t = clamp(q.y/17.0, 0.0, 1.0);
  vec3 col = mix(vec3(1.0,0.88,0.56), vec3(0.97,0.66,0.30), t);
  float ax = (q.x + q.y*0.6);
  float ray = snoise(vec2(ax*0.14, uTime*0.03)) + 0.5*snoise(vec2(ax*0.45, 4.0));
  col += vec3(1.0,0.86,0.5)*smoothstep(0.1,1.0,ray)*0.12;
  // paillettes de feuille d'or dans la lumière
  vec2 gg = q*1.4;
  vec2 gid = floor(gg);
  vec2 gf = abs(fract(gg) - 0.5 - (hash22(gid) - 0.5)*0.5);
  col += vec3(0.5,0.36,0.10)*step(0.86, hash21(gid + 3.0))*step(max(gf.x,gf.y), 0.11)
       * (0.5 + 0.5*sin(uTime*1.7 + hash21(gid)*TAU));
  // canopée : deux nappes de touches-feuilles, plus denses vers le haut
  float dens = 0.75*fbm3(q*vec2(0.08,0.06) + 5.0) + smoothstep(1.0,14.0,q.y)*1.25 - 0.30;
  Dab d1 = dab(q, vec2(1.25,0.95), 1.0);
  Dab d2 = dab(q + vec2(0.63,0.41), vec2(0.95,0.72), 1.0);
  float f1 = smoothstep(0.0,0.12, dens - d1.rnd*0.9)*d1.blob;
  float f2 = smoothstep(0.0,0.12, dens + 0.08 - d2.rnd*0.9)*d2.blob;
  col = mix(col, leafCol(d1.rnd*5.0 + 0.3)*(0.78 + 0.30*fract(d1.rnd*9.1)), f1*0.95);
  col = mix(col, leafCol(d2.rnd*5.0 + 2.1)*(0.80 + 0.30*fract(d2.rnd*7.7)), f2*0.95);
  col *= 0.94 + 0.06*snoise(vec2(q.x*0.8, q.y*7.0));
  return col;
}

/* SEURAT : ciel d'été en points purs */
vec3 seuratSkyBase(vec2 c, float cl){
  float t = clamp(c.y/17.0, 0.0, 1.0);
  vec3 col = mix(vec3(0.97,0.92,0.72), vec3(0.58,0.75,0.92), smoothstep(0.0,0.85,t));
  return mix(col, vec3(0.99,0.94,0.90), smoothstep(0.05,0.55,cl)*0.8);
}

vec3 skySeurat(vec2 q, vec2 off){
  float cl = fbm(q*vec2(0.05,0.10) + vec2(uTime*0.005, 0.0));
  const vec2 SH = vec2(0.27,0.23);
  Dab d1 = dab(q, vec2(0.54,0.48), 0.3);
  Dab d2 = dab(q + SH, vec2(0.47,0.41), 0.3);
  vec3 col = mix(vec3(0.90,0.87,0.78), seuratDot(seuratSkyBase(d1.c, cl + (d1.rnd - 0.5)*0.3), d1.rnd), d1.blob);
  col = mix(col, seuratDot(seuratSkyBase(d2.c - SH, cl + (d2.rnd - 0.5)*0.3), d2.rnd), d2.blob*0.95);
  return col;
}

/* MUNCH : bandes ondulantes d'un ciel de sang et de feu */
vec3 skyMunch(vec2 q, vec2 off){
  float t = uTime;
  float y = q.y + 2.4*sin(q.x*0.09 + 0.9*sin(q.x*0.04 + t*0.04))
          + 1.6*fbm3(q*vec2(0.04,0.09) + vec2(t*0.01, 0.0));
  float s = y*0.85;
  float band = floor(s), fs = fract(s);
  float hb = hash11(band*1.9 + 0.4);
  float dir = (mod(band,2.0) < 1.0) ? 1.0 : -1.0;
  vec2 bs = brushStroke(q.x + band*3.7 + t*0.25*dir, fs, band, 9.0 + 7.0*hb);
  // une teinte par bande ; chaque touche n'en varie que la valeur
  vec3 col = munchPal(hb)*(0.84 + 0.28*bs.y);
  col = mix(col, munchPal(hb + 0.17), step(0.84,bs.y)*0.55);
  float tt = clamp(q.y/17.0, 0.0, 1.0);
  col = mix(col, vec3(1.0,0.86,0.45), smoothstep(0.35,0.0,tt)*0.55);     // l'horizon s'embrase
  col = mix(col, vec3(0.16,0.20,0.36), smoothstep(0.6,1.1,tt)*0.6);      // le zénith s'éteint
  col = mix(col*0.62, col, mix(0.55,1.0,bs.x));
  float bris = snoise(vec2(q.x*0.35, fs*7.0 + band*3.1));
  col *= 1.0 + 0.09*bris;
  col *= 1.0 + impasto(bs.x*(0.8 + 0.2*bris), q)*0.3;
  return col;
}

/* TURNER : un soleil blanc au cœur d'un vortex de brume et de fumée */
vec3 skyTurner(vec2 q, vec2 off){
  vec2 so = q - off;
  float t = uTime;
  vec2 sun = vec2(mix(0.35,-0.35,gProg)*uBaseH*uAspect, 5.0);
  vec2 d = (so - sun)*vec2(0.85,1.0);
  float r = length(d);
  vec2 w = rot(r*0.085 - t*0.012)*d*0.085;                 // torsion en spirale
  w += 0.55*vec2(fbm3(w*1.3 + 3.0), fbm3(w*1.3 - 7.0));
  float n = fbm(w + vec2(t*0.006, 0.0));
  float n2 = fbm3(w*2.1 + 11.0);
  vec3 col = turnerRamp(r*0.052 - 0.30*n + 0.08);
  col = mix(col, vec3(0.22,0.17,0.15), smoothstep(0.15,0.75,n2)*smoothstep(4.0,16.0,r)*0.65);
  col += vec3(1.0,0.8,0.5)*exp(-r*0.20)*0.22;
  col *= 0.94 + 0.06*snoise(vec2(q.x*0.4 + n*2.0, q.y*5.0));   // glacis frottés
  col *= 0.975 + 0.04*vnoise(q*13.0);
  return col;
}

/* MATISSE : panneaux de gouache et algues blanches découpées */
vec3 skyMatisse(vec2 q, vec2 off){
  vec2 g = q/vec2(10.0,7.5);
  g.x += 0.5*floor(g.y);
  vec2 id = floor(g), f = fract(g);
  float r = hash21(id + 1.7);
  vec3 col = (r < 0.72) ? mix(vec3(0.10,0.20,0.62), vec3(0.26,0.56,0.84), step(0.36,r)) : matPal(r*23.0);
  float ed = min(min(f.x,1.0-f.x)*10.0, min(f.y,1.0-f.y)*7.5) + 0.06*snoise(q*1.5);
  col = mix(vec3(0.95,0.93,0.86), col, smoothstep(0.05,0.12,ed));        // liseré du papier
  col = mix(col, vec3(0.96,0.95,0.90), cutout(q + 3.0, 8.0, 0.0));
  col = mix(col, matPal(hash21(floor((q + 41.0)/5.5))*7.0 + 2.0), cutout(q + 41.0, 5.5, 9.0)*0.95);
  col *= 0.95 + 0.05*snoise(vec2(q.x*0.6 + r*9.0, q.y*4.0));           // stries de gouache
  col *= 0.985 + 0.03*vnoise(q*21.0);
  return col;
}

/* KLEE : nuit de carreaux, soleil de tesselles */
vec3 skyKlee(vec2 q, vec2 off){
  vec2 c;
  vec3 tl = kleeTile(q, vec2(1.9,1.5), c);
  float t = clamp(c.y/17.0, 0.0, 1.0);
  vec3 base = mix(vec3(0.86,0.46,0.36), vec3(0.42,0.26,0.50), smoothstep(0.0,0.5,t));
  base = mix(base, vec3(0.10,0.12,0.34), smoothstep(0.4,1.0,t));
  vec3 col = mix(base, kleePal(tl.y*7.0), 0.42)*(0.80 + 0.35*fract(tl.y*5.7));
  vec2 sun = vec2(mix(0.45,-0.45,gProg)*uBaseH*uAspect, 9.0) + off;
  float sd = length(c - sun);
  col = mix(col, vec3(1.12,0.42,0.14)*(0.9 + 0.25*fract(tl.y*9.3)), smoothstep(3.3,3.0,sd));
  col += vec3(1.0,0.5,0.2)*exp(-sd*0.25)*0.18;
  col *= 0.92 + 0.10*vnoise(q*9.0);                                    // grain de jute
  col *= 1.0 + 0.35*uPulse*step(0.82, fract(tl.y*13.7));               // les carreaux s'allument avec les notes
  return mix(vec3(0.10,0.07,0.08), col, tl.x);
}

/* KŌRIN : paravent à fond d'or, nuages festonnés, prunier en fleurs */
vec3 skyKorin(vec2 q, vec2 off){
  vec3 col = vec3(0.86,0.67,0.28)*goldLeaf(q)*1.05;
  vec2 w = q*vec2(0.045,0.12) + vec2(uTime*0.003, 0.0);
  float cl = fbm3(w) + 0.25*sin(q.y*0.45);
  col = mix(col, vec3(0.95,0.80,0.42)*goldLeaf(q + 7.0), smoothstep(0.30,0.34,cl)*0.9);
  col = mix(col, vec3(0.48,0.30,0.10), smoothstep(0.035,0.0,abs(cl - 0.32))*0.55);
  // branches : crêtes d'un bruit lent ; fleurs à cinq pétales le long des branches
  float bn = snoise(q*vec2(0.07,0.10) + 3.0) + 0.35*snoise(q*0.31 + 9.0);
  float up = smoothstep(4.0,9.0,q.y);
  col = mix(col, vec3(0.13,0.08,0.06), smoothstep(0.045,0.02,abs(bn))*up);
  vec2 g = q*0.85;
  vec2 id = floor(g);
  vec2 f = fract(g) - 0.5 - (hash22(id) - 0.5)*0.5;
  float nearB = smoothstep(0.22,0.05,abs(bn))*up*step(0.45, hash21(id + 2.0));
  float a = atan(f.y, f.x), rr = length(f);
  float petal = smoothstep(0.02,-0.02, rr - 0.26*(0.72 + 0.28*cos(5.0*a + hash21(id)*TAU)));
  vec3 fc = (hash21(id + 6.0) > 0.5) ? vec3(0.96,0.94,0.90) : vec3(0.84,0.16,0.20);
  col = mix(col, fc, petal*nearB);
  col = mix(col, vec3(0.95,0.75,0.20), smoothstep(0.07,0.04,rr)*nearB);
  return col;
}

/* POLLOCK : coulures projetées sur toile brute, palette tirée de la graine */
vec3 skyPollock(vec2 q, vec2 off){
  float sd = gSeed;
  vec3 col = mix(vec3(0.86,0.80,0.68), seedPal(0.9, sd)*0.5 + 0.35, 0.22);
  col *= 0.95 + 0.07*vnoise(q*7.0);
  col = mix(col, vec3(0.06,0.05,0.06), drip(q, 0.0, sd));
  col = mix(col, seedPal(0.15, sd), drip(q*1.15, 1.0, sd));
  col = mix(col, vec3(0.95,0.93,0.86), drip(q*0.9, 2.0, sd));
  col = mix(col, seedPal(0.62, sd), drip(q*1.3, 3.0, sd));
  return col;
}

vec3 decorSky(int s, vec2 q, vec2 off){
  if(s == 4) return skyKlimt(q, off);
  if(s == 5) return skySeurat(q, off);
  if(s == 6) return skyMunch(q, off);
  if(s == 7) return skyTurner(q, off);
  if(s == 8) return skyMatisse(q, off);
  if(s == 9) return skyKlee(q, off);
  if(s == 10) return skyKorin(q, off);
  return skyPollock(q, off);
}
`;
