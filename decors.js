// decors.js — GLSL des hommages ajoutés au voyage : Klimt, Seurat, Munch, Turner,
// Matisse, Klee, Kōrin et les drippings de Pollock (engendrés à l'infini).
// Ces blocs sont assemblés par shaders.js ; ils s'appuient sur ses fonctions communes
// (bruits, dab, brushStroke, impasto) et sur les globales gProg / gSeed / gSlope.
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

/* -------------------------------------------------------------------------- */
/*  Plans lointains : silhouettes puis couleurs                                */
/* -------------------------------------------------------------------------- */

export const DECOR_LAYERS = /* glsl */ `
// Silhouette : (hauteur, étiquette d'objet > 1.5, coordonnée latérale dans l'objet)
vec3 decorShape(int s, float x, float seed, int i, float base){
  float h = base, tag = 0.0, lat = 0.0;
  if(s == 4){
    // Klimt : talus de feuilles et troncs de bouleaux qui montent hors du cadre
    h = base*0.7 + 0.12*sin(x*0.5 + seed);
    if(i > 0){
      float sp = (i == 1) ? 6.5 : 9.0;
      float gx = x/sp + seed*3.0;
      float cid = floor(gx);
      float f = (fract(gx) - 0.5)*sp + (hash11(cid*1.3 + seed) - 0.5)*sp*0.5;
      float wd = ((i == 1) ? 0.35 : 0.55)*(0.7 + 0.6*hash11(cid + 4.7));
      if(hash11(cid*2.9 + 1.0) > 0.3 && abs(f) < wd){
        h = mix(h, 30.0, smoothstep(wd, wd*0.85, abs(f)));
        tag = 2.0; lat = f/wd;
      }
    }
  } else if(s == 5){
    // Seurat : dômes de feuillage
    h = base*0.8 + 0.34*abs(sin(x*0.21 + seed)) + 0.06*sin(x*1.1 + seed);
  } else if(s == 6){
    // Munch : rives du fjord en longues courbes
    h = base*0.95 + 0.25*sin(x*0.033 + seed*2.0);
  } else if(s == 7){
    // Turner : houle noyée de brume, vaisseau fantôme au plan médian
    h = base*0.45;
    if(i == 1){
      float gx = x/70.0 + seed;
      float cid = floor(gx);
      float f = (fract(gx) - 0.5)*70.0;
      if(hash11(cid*1.9 + 3.0) > 0.35){
        h = max(h, 0.45*smoothstep(5.2,4.2,abs(f)) + h*0.5);                 // coque
        for(int k=0;k<3;k++){
          float mx = (float(k) - 1.0)*2.6;
          float mh = 1.9 - 0.35*abs(float(k) - 1.0);
          h = max(h, mh*smoothstep(0.16,0.08,abs(f - mx)));                  // mâts
          h = max(h, (mh - 0.25)*smoothstep(1.0,0.2,abs(f - mx))*step(abs(f - mx),1.0)*0.75);   // voiles
        }
      }
    }
  } else if(s == 8){
    // Matisse : bords festonnés au ciseau
    h = base*0.6 + 0.45*abs(sin(x*0.16 + seed)) - 0.2;
  } else if(s == 9){
    // Klee : cité en gradins, toits pointus
    float cw = 1.9;
    float cid = floor(x/cw);
    float xq = (cid + 0.5)*cw;
    float bq = 0.55*sin(xq*0.071 + seed) + 0.30*sin(xq*0.163 + seed*2.3) + 0.5*hash11(cid + seed*7.0) - 0.25;
    h = floor(bq*3.0 + 0.5)/3.0;
    h += 0.33*(1.0 - abs(fract(x/cw)*2.0 - 1.0))*step(0.70, hash11(cid*1.7 + seed));
  } else if(s == 10){
    // Kōrin : monts arrondis
    h = 1.2*abs(sin(x*0.06 + seed)) + 0.5*abs(sin(x*0.14 + seed*2.0)) - 0.9;
  } else {
    h = base + 0.25*sin(x*0.21 + seed*3.0);
  }
  return vec3(h, tag, lat);
}

// netteté des bords par style (1 = défaut)
float softOf(int s){
  if(s == 7) return 3.2;                              // Turner : tout se dissout
  if(s == 3 || s == 8 || s == 9) return 0.45;         // aplats découpés
  return 1.0;
}

vec3 layerKlimt(int i, vec2 p, float tag, float lat){
  vec3 haze = vec3(1.0,0.80,0.46);
  if(tag > 1.5){
    // tronc de bouleau : blanc crème, lenticelles sombres
    vec3 bark = vec3(0.94,0.90,0.80);
    float mark = smoothstep(0.35,0.7, snoise(vec2(p.x*0.6, p.y*2.6 + float(i)*9.0)))
               * smoothstep(0.2,0.9, snoise(vec2(p.x*2.0, p.y*0.7)) + 0.6);
    bark = mix(bark, vec3(0.16,0.11,0.09), mark*0.9);
    bark *= 1.0 - 0.45*smoothstep(-0.2,1.0,lat);
    bark = mix(bark, vec3(1.0,0.92,0.70), smoothstep(-0.5,-1.0,lat)*0.5);
    return mix(bark, haze, (i == 1) ? 0.45 : 0.12);
  }
  vec2 o = p + float(i)*17.0;
  Dab d = dab(o, vec2(1.1,0.55), 0.9);
  Dab d2 = dab(o + vec2(0.5,0.3), vec2(0.8,0.42), 0.9);
  vec3 col = mix(leafCol(d.rnd*5.0 + float(i))*(0.55 + 0.4*d.rnd),
                 leafCol(d2.rnd*5.0 + 1.7)*(0.60 + 0.45*d2.rnd), d2.blob*0.95);
  col = mix(col, vec3(0.22,0.10,0.07), smoothstep(0.5,6.0,p.y)*0.55);
  return mix(col, haze, (i == 0) ? 0.62 : (i == 1) ? 0.34 : 0.08);
}

vec3 seuratLeaf(int i, float f, float py){
  vec3 base = (i == 0) ? vec3(0.62,0.74,0.72) : (i == 1) ? vec3(0.38,0.62,0.36) : vec3(0.18,0.42,0.26);
  vec3 col = mix(base, vec3(0.97,0.82,0.36), smoothstep(0.0,0.7,f)*smoothstep(4.0,0.0,py)*0.8);   // soleil
  return mix(col, vec3(0.30,0.24,0.56), smoothstep(-0.1,-0.8,f)*0.6 + smoothstep(1.0,8.0,py)*0.3);  // ombres violettes
}

vec3 layerSeurat(int i, vec2 p){
  vec2 o = p + float(i)*23.0;
  float n = snoise(o*vec2(0.2,0.3));
  Dab d1 = dab(o, vec2(0.54,0.48), 0.3);
  Dab d2 = dab(o + vec2(0.27,0.23), vec2(0.47,0.41), 0.3);
  vec3 col = mix(vec3(0.80,0.78,0.66), seuratDot(seuratLeaf(i, n + (d1.rnd - 0.5)*0.9, p.y), d1.rnd), d1.blob);
  return mix(col, seuratDot(seuratLeaf(i, n + (d2.rnd - 0.5)*0.9, p.y), d2.rnd), d2.blob*0.95);
}

vec3 layerMunch(int i, vec2 p){
  vec3 base = (i == 0) ? vec3(0.22,0.30,0.48) : (i == 1) ? vec3(0.10,0.17,0.35) : vec3(0.06,0.09,0.20);
  float s = p.y*1.6 + 0.8*sin(p.x*0.13 + p.y*0.3 + float(i)*2.0);
  float band = floor(s), fs = fract(s);
  vec2 bs = brushStroke(p.x + band*5.1, fs, band + float(i)*9.0, 6.0);
  vec3 col = base*(0.75 + 0.5*bs.y);
  col = mix(col, vec3(0.90,0.48,0.20), step(0.86,bs.y)*smoothstep(3.0,0.0,p.y)*((i == 0) ? 0.7 : 0.35));   // reflets du ciel
  return mix(col*0.6, col, mix(0.5,1.0,bs.x));
}

vec3 layerTurner(int i, vec2 p){
  vec3 base = (i == 0) ? vec3(0.90,0.74,0.50) : (i == 1) ? vec3(0.66,0.54,0.44) : vec3(0.38,0.33,0.32);
  float n = fbm3(p*vec2(0.12,0.4) + float(i)*7.0);
  vec3 col = base*(0.88 + 0.22*n);
  return mix(col, vec3(1.0,0.86,0.56), smoothstep(1.5,0.0,p.y)*0.35);
}

vec3 layerMatisse(int i, vec2 p){
  vec3 col = (i == 0) ? vec3(0.96,0.60,0.14) : (i == 1) ? vec3(0.10,0.55,0.38) : vec3(0.88,0.20,0.42);
  col = mix(col, vec3(0.96,0.95,0.90), cutout(p + float(i)*19.0, 4.6, float(i)*3.0)*step(0.6,p.y));
  col = mix(vec3(0.96,0.95,0.90), col, smoothstep(0.06,0.14,p.y));     // liseré blanc du papier
  col *= 0.95 + 0.05*snoise(vec2(p.x*0.6 + float(i)*5.0, p.y*4.0));
  return col;
}

vec3 layerKlee(int i, vec2 p){
  vec2 c;
  vec3 tl = kleeTile(vec2(p.x, p.y) + float(i)*11.0, vec2(1.9,1.3), c);
  vec3 base = (i == 0) ? vec3(0.90,0.62,0.52) : (i == 1) ? vec3(0.78,0.38,0.24) : vec3(0.44,0.20,0.26);
  vec3 col = mix(base, kleePal(tl.y*7.0 + float(i)*0.2), 0.45)*(0.78 + 0.4*fract(tl.y*5.7));
  col = mix(col, vec3(1.15,0.85,0.35), step(0.90, fract(tl.y*11.3))*0.8);    // fenêtres éclairées
  col *= 0.92 + 0.10*vnoise(p*9.0);
  return mix(vec3(0.10,0.07,0.08), col, tl.x);
}

vec3 layerKorin(int i, vec2 p){
  vec3 base = (i == 0) ? vec3(0.42,0.56,0.40) : (i == 1) ? vec3(0.22,0.42,0.30) : vec3(0.10,0.26,0.20);
  // tarashikomi : flaques de pigment plus clair
  float pool = fbm3(p*vec2(0.25,0.4) + float(i)*5.0);
  vec3 col = mix(base, base*1.5 + vec3(0.05,0.08,0.0), smoothstep(0.05,0.35,pool));
  col = mix(col, base*0.6, smoothstep(0.02,0.0,abs(pool - 0.05))*0.5);
  return mix(col, vec3(0.98,0.80,0.38), smoothstep(0.14,0.03,p.y)*0.9);     // cerne d'or
}

vec3 layerPollock(int i, vec2 p){
  float sd = gSeed + float(i)*0.37;
  vec2 o = p*1.3 + float(i)*29.0;
  vec3 col = seedPal(0.30 + 0.2*float(i), sd)*((i == 0) ? 0.85 : (i == 1) ? 0.62 : 0.42) + ((i == 0) ? 0.12 : 0.0);
  col = mix(col, vec3(0.06,0.05,0.06), drip(o, 0.0, sd));
  col = mix(col, vec3(0.95,0.93,0.86), drip(o*0.9, 2.0, sd));
  return col;
}

vec3 decorLayer(int s, int i, vec2 p, float tag, float lat){
  if(s == 4) return layerKlimt(i, p, tag, lat);
  if(s == 5) return layerSeurat(i, p);
  if(s == 6) return layerMunch(i, p);
  if(s == 7) return layerTurner(i, p);
  if(s == 8) return layerMatisse(i, p);
  if(s == 9) return layerKlee(i, p);
  if(s == 10) return layerKorin(i, p);
  return layerPollock(i, p);
}
`;

/* -------------------------------------------------------------------------- */
/*  Vagues                                                                     */
/* -------------------------------------------------------------------------- */

export const DECOR_TERRAIN = /* glsl */ `
/* KLIMT : tapis de feuilles posé sur une mosaïque d'or (spirales, yeux, damiers) */
vec3 terrKlimt(vec2 p, float hn){
  float dep = p.y, t = uTime;
  Dab d = dab(p, vec2(1.1,0.45), 0.9);
  vec3 leaves = leafCol(d.rnd*5.0)*(0.75 + 0.4*fract(d.rnd*9.1));

  vec2 g = vec2(p.x*0.9, dep*1.25);
  float row = floor(g.y);
  g.x = g.x*(0.6 + 0.8*hash11(row + 5.0)) + hash11(row*2.31)*9.0;
  vec2 id = floor(g);
  vec2 f = fract(g) - 0.5;
  float r = hash21(id + 0.5);
  float rr = length(f);
  float mt = floor(r*8.0);
  vec3 col = vec3(0.90,0.68,0.24)*(0.78 + 0.34*hash21(id + 2.0));
  const vec3 BLK = vec3(0.07,0.06,0.07);
  const vec3 IVO = vec3(0.95,0.92,0.82);
  if(mt < 1.0){
    // spirale de l'arbre de vie
    float sp = abs(fract(atan(f.y,f.x)/TAU + rr*3.4) - 0.5);
    col = mix(col, vec3(0.35,0.20,0.05), smoothstep(0.34,0.44,sp)*step(rr,0.46));
  } else if(mt < 2.0){
    col = mix(BLK, IVO, smoothstep(0.22,0.16,rr));
  } else if(mt < 3.0){
    // œil
    col = mix(col, IVO, smoothstep(0.44,0.38, length(f*vec2(1.0,2.0))));
    col = mix(col, vec3(0.08,0.36,0.40), smoothstep(0.20,0.15,rr));
    col = mix(col, BLK, smoothstep(0.09,0.06,rr));
  } else if(mt < 4.0){
    // triangle
    float tv = max(abs(f.x)*1.7 + f.y, -f.y);
    col = mix(col, (r > 0.44) ? vec3(0.70,0.14,0.10) : vec3(0.08,0.36,0.40), smoothstep(0.40,0.34,tv));
  } else if(mt < 5.0){
    col = mix(BLK, IVO, mod(floor(f.x*4.0 + 2.0) + floor(f.y*3.0 + 2.0), 2.0));
  } else {
    // or nu : la feuille scintille
    col += vec3(0.7,0.5,0.2)*step(0.8, hash21(id + 9.0))*max(0.0, sin(t*2.0 + r*40.0))*0.6;
  }
  col = mix(vec3(0.20,0.11,0.04), col, smoothstep(0.02,0.07, min(0.5 - abs(f.x), 0.5 - abs(f.y))));

  col = mix(leaves, col, smoothstep(0.5,1.1, dep + (d.rnd - 0.5)*0.6));
  col = mix(col, col*0.35, smoothstep(5.0,18.0,dep));
  return mix(col, vec3(1.05,0.86,0.40), smoothstep(0.15,0.0,dep)*0.7);
}

/* SEURAT : pelouse au soleil, ombres violettes, tout en points */
vec3 seuratLawn(float dep, float f){
  vec3 col = mix(vec3(0.72,0.80,0.30), vec3(0.34,0.56,0.30), smoothstep(0.0,3.0,dep));
  col = mix(col, vec3(0.34,0.28,0.62), smoothstep(0.0,-0.7,f)*0.75);        // ombres portées
  col = mix(col, vec3(0.98,0.84,0.40), smoothstep(0.3,0.9,f)*smoothstep(3.5,0.0,dep)*0.7);
  col = mix(col, vec3(0.16,0.30,0.36), smoothstep(2.5,9.0,dep));
  return mix(col, vec3(0.20,0.14,0.34), smoothstep(7.0,20.0,dep));
}

vec3 terrSeurat(vec2 p, float hn){
  float n = snoise(vec2(p.x*0.13, p.y*0.35)) + 0.4*snoise(vec2(p.x*0.4, p.y*0.8 + 3.0));
  Dab d1 = dab(p, vec2(0.50,0.44), 0.3);
  Dab d2 = dab(p + vec2(0.25,0.21), vec2(0.44,0.38), 0.3);
  vec3 col = mix(vec3(0.74,0.72,0.58), seuratDot(seuratLawn(max(d1.c.y,0.0), n + (d1.rnd - 0.5)*0.8), d1.rnd), d1.blob);
  col = mix(col, seuratDot(seuratLawn(max(d2.c.y - 0.21,0.0), n + (d2.rnd - 0.5)*0.8), d2.rnd), d2.blob*0.95);
  return mix(col, vec3(1.0,0.95,0.70), smoothstep(0.14,0.0,p.y)*0.6);
}

/* MUNCH : longues touches sinueuses, ocre en surface, bleu de nuit dessous */
vec3 terrMunch(vec2 p, float hn){
  float dep = p.y, t = uTime;
  float s = dep*1.5 + 0.8*sin(p.x*0.18 + dep*0.3) + 0.3*snoise(vec2(p.x*0.1, dep*0.2));
  float band = floor(s), fs = fract(s);
  float hb = hash11(band*0.77 + 0.3);
  vec2 bs = brushStroke(p.x + ((hb > 0.5) ? 1.0 : -1.0)*t*0.25, fs, band, 3.5 + 3.0*hb);
  float L = dep + (bs.y - 0.5)*3.0;
  vec3 col = mix(vec3(0.90,0.54,0.18), vec3(0.44,0.26,0.14), smoothstep(-0.5,2.5,L));
  col = mix(col, vec3(0.20,0.29,0.25), smoothstep(2.0,5.0,L));
  col = mix(col, vec3(0.06,0.10,0.27), smoothstep(4.0,12.0,L));
  col = mix(col, vec3(0.80,0.20,0.10), step(0.90,bs.y)*smoothstep(4.0,0.5,dep)*0.7);
  float bris = snoise(vec2(p.x*0.45, fs*8.0 + band*3.1));
  col *= 1.0 + 0.08*bris;
  col = mix(vec3(0.04,0.04,0.09), col, mix(0.40,1.0,bs.x));
  col *= 1.0 + impasto(bs.x*(0.8 + 0.2*bris), p)*0.4;
  return mix(col, vec3(0.05,0.05,0.10), smoothstep(0.12,0.05,dep)*0.7);
}

/* TURNER : mer démontée, reflets d'or, écume */
vec3 turnerSea(float dep, float f){
  vec3 c = mix(vec3(1.0,0.84,0.50), vec3(0.50,0.50,0.38), smoothstep(-0.2,2.5,dep - f*1.5));
  c = mix(c, vec3(0.26,0.32,0.30), smoothstep(1.5,6.0,dep + f));
  return mix(c, vec3(0.13,0.11,0.11), smoothstep(5.0,16.0,dep));
}

vec3 terrTurner(vec2 p, float hn){
  float dep = p.y, t = uTime;
  float n = snoise(vec2(p.x*0.10 + t*0.04, dep*0.35));
  Dab d = dab(p, vec2(2.2,0.42), 1.2);
  Dab d2 = dab(p + vec2(1.0,0.2), vec2(1.5,0.32), 1.2);
  vec3 col = mix(turnerSea(max(d.c.y,0.0), n + (d.rnd - 0.5)*0.7),
                 turnerSea(max(d2.c.y - 0.2,0.0), n + (d2.rnd - 0.5)*0.7), d2.blob*0.94);
  float foam = snoise(vec2(p.x*0.8 - t*0.2, dep*2.5)) + 0.4*snoise(vec2(p.x*2.6, dep*5.0));
  col = mix(col, vec3(0.95,0.92,0.84), smoothstep(0.55,0.95,foam)*smoothstep(2.2,0.0,dep)*0.75);
  // remous sombres et reflets du soleil couchés sur l'eau
  col *= 0.80 + 0.34*snoise(vec2(p.x*0.33 - t*0.10, dep*1.5));
  float glint = snoise(vec2(p.x*0.5 + t*0.08, dep*4.2));
  col = mix(col, vec3(1.04,0.86,0.50), smoothstep(0.35,0.85,glint)*smoothstep(4.5,0.2,dep)*0.6);
  float bristle = snoise(vec2(p.x*0.8, p.y*9.0));
  col *= 0.95 + 0.05*bristle;
  col += impasto((0.5 + 0.5*d2.blob)*(0.8 + 0.2*bristle), p)*0.09;
  return mix(col, vec3(0.95,0.90,0.74), smoothstep(0.14,0.0,dep)*0.6);
}

/* MATISSE : morceaux de papier gouaché, algues découpées */
vec3 terrMatisse(vec2 p, float hn){
  float dep = p.y;
  float gx = p.x/9.0 + 0.016*sin(dep*0.8)*9.0/9.0;
  float gy = dep/4.6 + 0.05*sin(p.x*0.15);
  vec2 id = vec2(floor(gx), floor(gy));
  vec3 col = matPal(hash21(id + 0.3)*7.0 + 0.3);
  float ed = min(min(fract(gx), 1.0 - fract(gx))*9.0, min(fract(gy), 1.0 - fract(gy))*4.6);
  col = mix(vec3(0.96,0.95,0.90), col, smoothstep(0.05,0.13,ed));
  vec3 cc = (luma(col) < 0.3) ? vec3(0.96,0.95,0.90) : vec3(0.07,0.06,0.08);
  col = mix(col, mix(cc, matPal(hash21(id + 4.0)*7.0 + 3.0), step(0.5, hash21(id + 7.0))), cutout(vec2(p.x, dep) + 7.0, 4.2, 5.0));
  col *= 0.95 + 0.05*snoise(vec2(p.x*0.6 + id.x*3.0, dep*4.0));
  return mix(col, vec3(0.96,0.95,0.90), smoothstep(0.17,0.10,dep));
}

/* KLEE : carreaux chauds en surface, violets puis bleus en profondeur */
vec3 terrKlee(vec2 p, float hn){
  vec2 c;
  vec3 tl = kleeTile(p, vec2(1.7,1.1), c);
  float cd = max(c.y, 0.0) + (fract(tl.y*3.3) - 0.5)*1.4;
  vec3 col = mix(vec3(1.0,0.74,0.24), vec3(0.84,0.27,0.18), smoothstep(0.3,3.0,cd));
  col = mix(col, vec3(0.42,0.22,0.50), smoothstep(2.5,6.5,cd));
  col = mix(col, vec3(0.12,0.16,0.42), smoothstep(5.5,12.0,cd));
  col = mix(col, kleePal(tl.y*7.0), 0.32)*(0.78 + 0.4*fract(tl.y*5.7));
  col *= 0.92 + 0.10*vnoise(p*9.0);
  col *= 1.0 + 0.5*uPulse*step(0.78, fract(tl.y*13.7));
  col = mix(vec3(0.10,0.07,0.08), col, tl.x);
  return mix(col, vec3(0.10,0.07,0.08), smoothstep(0.17,0.11,p.y));
}

/* KŌRIN : eau sombre, courants et volutes tracés à l'or et à l'argent */
vec3 terrKorin(vec2 p, float hn){
  float dep = p.y, t = uTime;
  vec3 col = mix(vec3(0.13,0.10,0.09), vec3(0.05,0.045,0.06), smoothstep(1.0,12.0,dep));
  vec3 line = mix(vec3(0.96,0.78,0.36), vec3(0.62,0.68,0.76), step(0.5, fract(floor(dep*0.5)*0.37)));
  vec2 g = vec2(p.x*0.21 - t*0.02, dep*0.36);
  g.x += 0.5*floor(g.y);
  vec2 id = floor(g);
  vec2 f = fract(g) - 0.5;
  float r = hash21(id + 0.9);
  float rr = length(f*vec2(1.0,1.15));
  float spiral = abs(fract(atan(f.y,f.x)/TAU*((r > 0.72) ? 1.0 : -1.0) + rr*4.2 + r) - 0.5);
  float inCurl = step(0.45,r)*smoothstep(0.46,0.40,rr);
  float s = dep*1.5 + 0.55*sin(p.x*0.38 + dep*0.5 - t*0.3) + 0.3*sin(p.x*0.11 + 1.7);
  float ln = mix(smoothstep(0.42,0.47, abs(fract(s) - 0.5)), smoothstep(0.36,0.43,spiral), inCurl);
  col = mix(col, line*(0.85 + 0.2*snoise(p*3.0)), ln*(0.25 + 0.75*smoothstep(16.0,2.0,dep)));
  return mix(col, vec3(1.05,0.84,0.38), smoothstep(0.13,0.03,dep));
}

/* POLLOCK : enchevêtrement dense sur fond sombre */
vec3 terrPollock(vec2 p, float hn){
  float sd = gSeed + 0.5;
  vec2 o = vec2(p.x, p.y*1.4) + 40.0;
  vec3 col = seedPal(0.80, sd)*0.20 + 0.03;
  col = mix(col, seedPal(0.15, sd)*0.8, drip(o*1.2, 1.0, sd)*0.9);
  col = mix(col, vec3(0.86,0.84,0.78), drip(o, 2.0, sd)*0.7);
  col = mix(col, vec3(0.03,0.025,0.03), drip(o*0.85, 0.0, sd));
  col = mix(col, col*0.35, smoothstep(3.0,16.0,p.y));
  return mix(col, vec3(0.95,0.93,0.86), smoothstep(0.14,0.04,p.y));
}

vec3 decorTerrain(int s, vec2 p, float hn){
  if(s == 4) return terrKlimt(p, hn);
  if(s == 5) return terrSeurat(p, hn);
  if(s == 6) return terrMunch(p, hn);
  if(s == 7) return terrTurner(p, hn);
  if(s == 8) return terrMatisse(p, hn);
  if(s == 9) return terrKlee(p, hn);
  if(s == 10) return terrKorin(p, hn);
  return terrPollock(p, hn);
}
`;

/* -------------------------------------------------------------------------- */
/*  Rubans                                                                     */
/* -------------------------------------------------------------------------- */

export const DECOR_RIBBON = /* glsl */ `
vec3 decorRibbon(int s, vec2 p, float v, float n1, float n2, float seed){
  const vec3 BLK = vec3(0.07,0.06,0.07);
  const vec3 IVO = vec3(0.95,0.93,0.86);
  if(s == 4){
    // Klimt : bandeau d'or à damiers
    vec3 c = vec3(0.90,0.68,0.24)*(0.8 + 0.3*step(0.0,n1));
    float gx = p.x*0.8;
    float on = step(0.30,v)*step(v,0.66)*step(0.5, hash11(floor(gx*0.25) + seed*30.0));
    c = mix(c, mix(BLK, IVO, mod(floor(gx) + floor(v*6.0), 2.0)), on);
    return mix(c, vec3(0.25,0.14,0.05), smoothstep(0.7,1.0,v));
  }
  if(s == 5){
    // Seurat : ombrelle en points
    vec2 g = vec2(p.x*2.2, v*4.5);
    g.x += 0.5*floor(g.y);
    float r = hash21(floor(g) + seed*20.0);
    vec3 base = mix(vec3(0.95,0.46,0.20), vec3(0.82,0.24,0.32), step(0.5, fract(p.x*0.12 + seed)));
    return mix(vec3(0.82,0.74,0.60), seuratDot(base, r), smoothstep(0.5,0.32, length(fract(g) - 0.5)));
  }
  if(s == 6){
    // Munch : coulée de ciel
    vec3 c = munchPal(seed*6.0 + floor(v*3.0 + 0.3*n2)*0.17);
    return mix(c*0.55, c, smoothstep(-0.5,0.2,n1));
  }
  if(s == 7){
    // Turner : panache de vapeur
    return mix(vec3(0.97,0.92,0.80), vec3(0.50,0.40,0.36), smoothstep(0.2,1.0, v + 0.3*n2));
  }
  if(s == 8){
    // Matisse : bande de papier découpé
    vec3 c = matPal(seed*7.0 + 0.4);
    c = mix(c, IVO, step(0.35,v)*step(v,0.62)*step(0.62, fract(p.x*0.35)));
    return mix(c, IVO, smoothstep(0.80,0.86,v));
  }
  if(s == 9){
    // Klee : rang de carreaux
    float gx = p.x*0.55;
    float id = floor(gx), f = fract(gx);
    vec3 c = kleePal(hash11(id + seed*50.0)*7.0)*(0.8 + 0.4*hash11(id*1.7 + 2.0));
    c = mix(BLK, c, smoothstep(0.03,0.09, min(f, 1.0 - f)));
    return mix(c, BLK, smoothstep(0.72,0.80,v));
  }
  if(s == 10){
    // Kōrin : feuille d'iris bleu azurite, cernée d'or
    vec3 c = mix(vec3(0.12,0.28,0.60), vec3(0.06,0.14,0.36), smoothstep(0.2,1.0,v));
    c = mix(c, c*1.6 + vec3(0.03,0.06,0.10), smoothstep(0.1,0.5,n2));
    return mix(c, vec3(0.98,0.80,0.38), smoothstep(0.82,0.90,v));
  }
  // Pollock : jet de couleur
  vec3 c = seedPal(0.5 + 0.35*n2 + seed, gSeed + 0.3);
  return mix(c*0.5, c, smoothstep(-0.4,0.3,n1));
}
`;
