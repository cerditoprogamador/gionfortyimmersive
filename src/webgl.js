import * as THREE from 'three'
import { EffectComposer }  from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass }      from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { ShaderPass }      from 'three/addons/postprocessing/ShaderPass.js'
import { OutputPass }      from 'three/addons/postprocessing/OutputPass.js'

// ─── TERRAIN SHADERS ───────────────────────────────────────────
const terrainVert = /* glsl */`
  uniform float uTime;
  varying vec2  vUv;
  varying float vElevation;
  varying vec3  vNormal;
  varying vec3  vWorldPos;

  float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453123); }
  float vnoise(vec2 p){
    vec2 i=floor(p); vec2 f=fract(p); vec2 u=f*f*(3.0-2.0*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),u.x),
               mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),u.x),u.y);
  }
  float fbm(vec2 p){
    float v=0.0,a=0.5;
    for(int i=0;i<7;i++){ v+=a*vnoise(p); p*=2.05; a*=0.48; }
    return v;
  }

  // Conical volcano with crater depression
  float vCone(vec2 uv, vec2 center, float height, float radius) {
    float d = length(uv - center);
    if (d >= radius) return 0.0;
    float t = d / radius;
    float cone = pow(1.0 - t, 1.7) * height;
    float cs = 0.055 * radius;
    float ct = d / cs;
    cone -= exp(-ct * ct * 1.8) * (height * 0.13);
    return max(0.0, cone);
  }

  float getHeight(vec2 uv) {
    float h = 0.0;
    h = max(h, vCone(uv, vec2(0.30, 0.35), 50.0, 0.22));
    h = max(h, vCone(uv, vec2(0.68, 0.30), 42.0, 0.18));
    h = max(h, vCone(uv, vec2(0.45, 0.50), 48.0, 0.20));
    h = max(h, vCone(uv, vec2(0.22, 0.65), 38.0, 0.16));
    h = max(h, vCone(uv, vec2(0.76, 0.62), 35.0, 0.15));
    h = max(h, vCone(uv, vec2(0.50, 0.82), 44.0, 0.19));
    float base = fbm(uv * 5.0 + vec2(2.3, 1.7)) * 7.0;
    h = max(h, base);
    h += fbm(uv * 18.0) * 1.2;
    return max(0.0, h);
  }

  void main(){
    vUv = uv;
    vec3 pos = position;
    float elevation = getHeight(uv);
    pos.y      += elevation;
    vElevation  = elevation;
    vWorldPos   = (modelMatrix * vec4(pos,1.0)).xyz;

    float e = 1.0/512.0;
    float h0 = getHeight(uv + vec2(e,0));
    float h1 = getHeight(uv - vec2(e,0));
    float h2 = getHeight(uv + vec2(0,e));
    float h3 = getHeight(uv - vec2(0,e));
    vNormal = normalize(vec3(h1-h0, 2.0*e*160.0, h3-h2));

    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos,1.0);
  }
`

const terrainFrag = /* glsl */`
  uniform float uTime;
  uniform vec3  uLava1;
  uniform vec3  uLava2;
  uniform vec3  uRock;
  uniform vec3  uDeep;
  uniform vec3  uFog;
  uniform vec3  uLightDir;
  uniform float uScrollP;

  varying vec2  vUv;
  varying float vElevation;
  varying vec3  vNormal;
  varying vec3  vWorldPos;

  float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5); }
  float vnoise(vec2 p){
    vec2 i=floor(p); vec2 f=fract(p); vec2 u=f*f*(3.0-2.0*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),u.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),u.x),u.y);
  }
  float fbm(vec2 p){ float v=0.0,a=0.5; for(int i=0;i<5;i++){v+=a*vnoise(p);p*=2.0;a*=0.5;} return v; }

  void main(){
    vec3 N = normalize(vNormal);

    // Animated lava crack pattern (very slow, like flowing magma)
    float crackN  = fbm(vUv * 10.0 + uTime * 0.007 * vec2(0.6, 1.0));
    float crackN2 = fbm(vUv * 25.0 - uTime * 0.004);
    float lavaCrack = smoothstep(0.50, 0.70, crackN) * smoothstep(0.45, 0.65, crackN2);

    // Elevation masks
    float midH    = smoothstep(6.0, 28.0, vElevation);
    float craterH = smoothstep(36.0, 46.0, vElevation);

    float lavaTot = clamp(lavaCrack * midH * 0.85 + craterH * 0.95, 0.0, 1.0);

    // Rock base
    float rockM = smoothstep(0.0, 8.0, vElevation);
    vec3 col = mix(uDeep, uRock, rockM);

    // Lava
    vec3 lavaColor = mix(uLava2, uLava1, crackN);
    col = mix(col, lavaColor, lavaTot);

    // Emissive boost so bloom picks it up
    col += lavaColor * lavaTot * 0.40;
    col += uLava1 * craterH * 0.60;

    // Lighting (reduced on lava — it's self-lit)
    vec3 L   = normalize(uLightDir);
    float diff = max(0.0, dot(N, L)) * 0.6 + 0.4;
    col *= mix(diff, 1.0, lavaTot * 0.5);

    // Warm rim from opposite side
    vec3 V   = normalize(vec3(0,30,90) - vWorldPos);
    float rim = pow(1.0 - max(0.0, dot(N,V)), 3.0) * (1.0 - lavaTot) * 0.15;
    col += uLava2 * rim;

    // Fog
    float dist = length(vWorldPos.xz) / 140.0;
    float fog  = smoothstep(0.2, 1.3, dist);
    col = mix(col, uFog, fog);

    gl_FragColor = vec4(col, 1.0);
  }
`

// ─── SKY SHADERS ───────────────────────────────────────────────
const skyVert = /* glsl */`
  varying vec3 vDir;
  void main(){
    vec4 wp = modelMatrix * vec4(position,1.0);
    vDir = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`
const skyFrag = /* glsl */`
  uniform vec3  uTop;
  uniform vec3  uBot;
  uniform float uOff;
  varying vec3  vDir;
  void main(){
    float h = normalize(vDir).y;
    float t = pow(max(0.0, h + uOff), 0.55);
    gl_FragColor = vec4(mix(uBot, uTop, t), 1.0);
  }
`

// ─── VOLCANIC GLOW SHADERS (sky above crater rims) ─────────────
const auroraVert = /* glsl */`
  varying vec2  vUv;
  uniform float uTime;
  void main(){
    vUv = uv;
    vec3 pos = position;
    pos.y += sin(uv.x * 2.8 + uTime * 0.12) * 5.0
           + sin(uv.x * 5.5 + uTime * 0.18) * 3.0
           + cos(uv.x * 3.8 + uTime * 0.09) * 2.0;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos,1.0);
  }
`
const auroraFrag = /* glsl */`
  varying vec2  vUv;
  uniform float uTime;
  uniform vec3  uC1;
  uniform vec3  uC2;
  uniform vec3  uC3;
  void main(){
    float t  = uTime * 0.08;
    float b1 = sin(vUv.x * 2.8 + t)       * 0.5 + 0.5;
    float b2 = sin(vUv.x * 1.4 - t * 1.2) * 0.5 + 0.5;
    float b3 = sin(vUv.x * 5.5 + t * 0.5) * 0.5 + 0.5;
    vec3 col = mix(uC1, uC2, b1);
    col      = mix(col, uC3, b2 * 0.4);
    float edgeY = smoothstep(0.0,0.15,vUv.y) * smoothstep(1.0,0.55,vUv.y);
    float edgeX = smoothstep(0.0,0.05,vUv.x) * smoothstep(1.0,0.95,vUv.x);
    float alpha = edgeY * edgeX * (b1 * 0.4 + b3 * 0.25) * 0.22;
    gl_FragColor = vec4(col, alpha);
  }
`

// ─── MIST / VOLCANIC GAS SHADERS ───────────────────────────────
const mistVert = /* glsl */`
  varying vec2  vUv;
  uniform float uTime;
  void main(){
    vUv = uv;
    vec3 pos = position;
    pos.y += sin(pos.x * 0.04 + uTime * 0.10) * 2.5
           + cos(pos.z * 0.03 + uTime * 0.08) * 1.5;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos,1.0);
  }
`
const mistFrag = /* glsl */`
  varying vec2  vUv;
  uniform float uTime;
  uniform vec3  uColor;
  float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5); }
  float n(vec2 p){ vec2 i=floor(p),f=fract(p),u=f*f*(3.0-2.0*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),u.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),u.x),u.y); }
  float fbm(vec2 p){ float v=0.0,a=0.5; for(int i=0;i<5;i++){v+=a*n(p);p*=2.0;a*=0.5;} return v; }
  void main(){
    float noise = fbm(vUv * 3.5 + uTime * 0.02);
    float alpha = noise * 0.18
                * smoothstep(0.0,0.2,vUv.y)  * smoothstep(1.0,0.72,vUv.y)
                * smoothstep(0.0,0.08,vUv.x) * smoothstep(1.0,0.92,vUv.x);
    gl_FragColor = vec4(uColor, alpha);
  }
`

// ─── MOON SHADERS ──────────────────────────────────────────────
const moonVert = `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`
const moonFrag = /* glsl */`
  varying vec2 vUv;
  uniform float uTime;
  void main(){
    vec2 c = vUv - 0.5;
    float d = length(c);
    if(d > 0.5) discard;
    float core  = 1.0 - smoothstep(0.0,  0.42, d);
    float glow  = 1.0 - smoothstep(0.42, 0.5,  d);
    float flick = sin(uTime*1.2)*0.03 + 0.97;
    // Warm orange-white — moon seen through volcanic ash
    vec3 col = mix(vec3(0.72, 0.50, 0.22), vec3(1.0, 0.85, 0.60), core);
    float alpha = core * flick + glow * 0.5;
    gl_FragColor = vec4(col, alpha);
  }
`

// ─── STARS SHADERS ─────────────────────────────────────────────
const starVert = /* glsl */`
  attribute float aSize;
  attribute float aPhase;
  varying float   vAlpha;
  uniform float   uTime;
  void main(){
    vAlpha = 0.35 + 0.65 * sin(uTime * 1.5 + aPhase);
    vec4 mv = modelViewMatrix * vec4(position,1.0);
    gl_PointSize = aSize * (280.0 / -mv.z);
    gl_Position  = projectionMatrix * mv;
  }
`
const starFrag = /* glsl */`
  varying float vAlpha;
  void main(){
    float d = length(gl_PointCoord - 0.5) * 2.0;
    if(d > 1.0) discard;
    gl_FragColor = vec4(1.0, 0.88, 0.72, (1.0-d*d) * vAlpha * 0.65);
  }
`

// ─── EMBER PARTICLE SHADERS (rising ash + cinders) ─────────────
const emberVert = /* glsl */`
  attribute float aSpeed;
  attribute float aPhase;
  attribute float aSize;
  uniform float   uTime;
  uniform float   uBound;
  varying float   vAlpha;
  varying float   vHeat;
  float hash(float n){ return fract(sin(n)*43758.5453); }
  void main(){
    vec3 pos = position;
    float t  = uTime * aSpeed;
    // Rise upward, loop back to bottom
    float wrp = mod(pos.y + t * 5.0, uBound * 2.0) - uBound;
    pos.y = wrp;
    pos.x += sin(uTime * aSpeed * 0.5 + aPhase)       * 1.2;
    pos.z += cos(uTime * aSpeed * 0.35 + aPhase * 1.4) * 0.8;
    vAlpha = 0.3 + 0.5 * abs(sin(uTime * 2.5 + aPhase));
    vHeat  = hash(aPhase);
    vec4 mv = modelViewMatrix * vec4(pos,1.0);
    gl_PointSize = aSize * (90.0 / -mv.z);
    gl_Position  = projectionMatrix * mv;
  }
`
const emberFrag = /* glsl */`
  varying float vAlpha;
  varying float vHeat;
  void main(){
    float d = length(gl_PointCoord - 0.5) * 2.0;
    if(d > 1.0) discard;
    float soft = 1.0 - smoothstep(0.0, 1.0, d);
    vec3 hotCol  = vec3(1.0, 0.70, 0.15);
    vec3 coolCol = vec3(0.85, 0.18, 0.02);
    vec3 col = mix(coolCol, hotCol, vHeat * (1.0 - d));
    gl_FragColor = vec4(col, soft * vAlpha * 0.55);
  }
`

// ─── FILM-GRAIN + VIGNETTE PASS ────────────────────────────────
const grainFrag = /* glsl */`
  uniform sampler2D tDiffuse;
  uniform float     uTime;
  varying vec2      vUv;
  float hash(vec2 p){ return fract(sin(dot(p+uTime*0.0007,vec2(12.9898,78.233)))*43758.5453); }
  void main(){
    vec4 col = texture2D(tDiffuse, vUv);
    col.rgb += (hash(vUv) - 0.5) * 0.025;
    vec2 uv  = vUv * 2.0 - 1.0;
    float vg = 1.0 - dot(uv * vec2(0.72, 0.9), uv * vec2(0.72, 0.9));
    col.rgb  *= pow(max(0.0, vg), 1.4);
    // Warm volcanic grade
    col.r *= 1.05;
    col.g *= 0.96;
    col.b *= 0.82;
    col.rgb *= 0.86;
    gl_FragColor = col;
  }
`
const grainVert = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`

// ─── SCENE CLASS ───────────────────────────────────────────────
export class MontfortScene {
  constructor(canvas) {
    this.canvas       = canvas
    this.scrollP      = 0
    this.time         = 0
    this.mouseX       = 0
    this.mouseY       = 0
    this.targetMouseX = 0
    this.targetMouseY = 0
    this.raf          = null
    this._init()
    this._animate()
  }

  _init() {
    this._initRenderer()
    this._initScene()
    this._initCamera()
    this._initPostProcessing()
    this._initSky()
    this._initMoon()
    this._initStars()
    this._initAurora()
    this._initTerrain()
    this._initMist()
    this._initEmbers()
    this._initLights()
    this._bindEvents()
  }

  // ── RENDERER ─────────────────────────────────────────────────
  _initRenderer() {
    this.renderer = new THREE.WebGLRenderer({
      canvas:    this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
    })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.setSize(window.innerWidth, window.innerHeight)
    this.renderer.toneMapping        = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 0.72
    this.renderer.outputColorSpace   = THREE.SRGBColorSpace
  }

  // ── SCENE ────────────────────────────────────────────────────
  _initScene() {
    this.scene = new THREE.Scene()
    this.scene.fog = new THREE.FogExp2(0x0a0200, 0.007)
  }

  // ── CAMERA ───────────────────────────────────────────────────
  _initCamera() {
    this.camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 700)
    this.camera.position.set(0, 30, 100)
    this.camera.lookAt(0, 8, 0)

    // Camera path — flies between volcanic peaks
    this.cameraPath = new THREE.CatmullRomCurve3([
      new THREE.Vector3(  0,  34,  105),  // 0.0 – Hero: volcano silhouettes ahead
      new THREE.Vector3(-18,  20,   68),  // 0.1 – banking left, front volcanoes visible
      new THREE.Vector3( 20,  14,   38),  // 0.2 – sweeping right between front peaks
      new THREE.Vector3(  6,   8,   10),  // 0.3 – low in the lava valley
      new THREE.Vector3(-25,  18,  -20),  // 0.4 – climbing left ridge, crater view
      new THREE.Vector3(  5,  40,  -52),  // 0.5 – high pass over center volcano
      new THREE.Vector3( 30,  22,  -82),  // 0.6 – panning right past back peaks
      new THREE.Vector3( -6,  34, -112),  // 0.7 – far volcanic vista
      new THREE.Vector3(  0,  44, -140),  // 0.8 – aerial over caldera
      new THREE.Vector3(  0,  52, -158),  // 1.0 – final pull-back
    ], false, 'catmullrom', 0.5)

    this.lookAtPath = new THREE.CatmullRomCurve3([
      new THREE.Vector3(  0,   5,    0),
      new THREE.Vector3(  4,   2,  -22),
      new THREE.Vector3( 10,   1,  -46),
      new THREE.Vector3(  0,  -2,  -72),
      new THREE.Vector3(-12,   4,  -92),
      new THREE.Vector3(  4,  10, -118),
      new THREE.Vector3( 14,   6, -145),
      new THREE.Vector3(  0,  10, -162),
      new THREE.Vector3(  0,  16, -178),
      new THREE.Vector3(  0,  20, -190),
    ], false, 'catmullrom', 0.5)

    this._camPos    = new THREE.Vector3(0, 34, 105)
    this._camLookAt = new THREE.Vector3(0, 5, 0)
  }

  // ── POST-PROCESSING ──────────────────────────────────────────
  _initPostProcessing() {
    this.composer = new EffectComposer(this.renderer)
    this.composer.addPass(new RenderPass(this.scene, this.camera))

    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.80,  // stronger to catch lava glow
      0.45,
      0.48   // lower threshold — lava needs to bloom
    )
    this.composer.addPass(this.bloomPass)

    const grainPass = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, uTime: { value: 0 } },
      vertexShader:   grainVert,
      fragmentShader: grainFrag,
    })
    this.grainPass = grainPass
    this.composer.addPass(grainPass)
    this.composer.addPass(new OutputPass())
  }

  // ── SKY ──────────────────────────────────────────────────────
  _initSky() {
    const geo = new THREE.SphereGeometry(500, 32, 32)
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTop: { value: new THREE.Color(0x030008) },  // near-black deep purple
        uBot: { value: new THREE.Color(0x160500) },  // dark ember red at horizon
        uOff: { value: 0.10 },
      },
      vertexShader:   skyVert,
      fragmentShader: skyFrag,
      side: THREE.BackSide,
      depthWrite: false,
    })
    this.scene.add(new THREE.Mesh(geo, mat))
  }

  // ── MOON ─────────────────────────────────────────────────────
  _initMoon() {
    const geo = new THREE.PlaneGeometry(22, 22)
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader:   moonVert,
      fragmentShader: moonFrag,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    this.moon = new THREE.Mesh(geo, mat)
    this.moon.position.set(-60, 110, -280)
    this.scene.add(this.moon)

    // Outer halo — warm orange through volcanic ash
    const hGeo = new THREE.PlaneGeometry(80, 80)
    const hMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0x7a3a10),
      transparent: true,
      opacity: 0.07,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    })
    const halo = new THREE.Mesh(hGeo, hMat)
    halo.position.copy(this.moon.position)
    this.scene.add(halo)
    this.moonHalo = halo
  }

  // ── STARS ────────────────────────────────────────────────────
  _initStars() {
    const N   = 2400  // fewer — volcanic atmosphere dims them
    const pos = new Float32Array(N * 3)
    const sz  = new Float32Array(N)
    const ph  = new Float32Array(N)

    for (let i = 0; i < N; i++) {
      const theta = Math.random() * Math.PI * 2
      const phi   = Math.acos(2 * Math.random() - 1)
      const r     = 380 + Math.random() * 40
      pos[i*3]   = r * Math.sin(phi) * Math.cos(theta)
      pos[i*3+1] = Math.abs(r * Math.cos(phi)) + 15
      pos[i*3+2] = r * Math.sin(phi) * Math.sin(theta)
      sz[i] = 0.3 + Math.random() * 1.6
      ph[i] = Math.random() * Math.PI * 2
    }

    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    geo.setAttribute('aSize',    new THREE.BufferAttribute(sz,  1))
    geo.setAttribute('aPhase',   new THREE.BufferAttribute(ph,  1))

    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader:   starVert,
      fragmentShader: starFrag,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    this.stars = new THREE.Points(geo, mat)
    this.scene.add(this.stars)
  }

  // ── VOLCANIC GLOW (replaces aurora — ember light over peaks) ─
  _initAurora() {
    const geo = new THREE.PlaneGeometry(500, 80, 80, 12)
    geo.rotateX(-0.12)

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uC1:   { value: new THREE.Color(0x6b1800) }, // dark orange-red
        uC2:   { value: new THREE.Color(0x3d0800) }, // deep red
        uC3:   { value: new THREE.Color(0x200300) }, // near-black red
      },
      vertexShader:   auroraVert,
      fragmentShader: auroraFrag,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    })

    this.aurora = new THREE.Mesh(geo, mat)
    this.aurora.position.set(0, 65, -180)
    this.scene.add(this.aurora)
  }

  // ── TERRAIN ──────────────────────────────────────────────────
  _initTerrain() {
    const segs = 448

    const geo1 = new THREE.PlaneGeometry(320, 320, segs, segs)
    geo1.rotateX(-Math.PI / 2)

    const mat1 = new THREE.ShaderMaterial({
      uniforms: {
        uTime:    { value: 0 },
        uLava1:   { value: new THREE.Color(0xff7700) }, // hot orange-yellow
        uLava2:   { value: new THREE.Color(0xcc2200) }, // orange-red
        uRock:    { value: new THREE.Color(0x120a06) }, // dark basalt
        uDeep:    { value: new THREE.Color(0x070402) }, // near-black cooled lava
        uFog:     { value: new THREE.Color(0x0a0200) }, // volcanic fog
        uLightDir:{ value: new THREE.Vector3(0.3, 0.7, 0.4).normalize() },
        uScrollP: { value: 0 },
      },
      vertexShader:   terrainVert,
      fragmentShader: terrainFrag,
    })

    this.terrain1 = new THREE.Mesh(geo1, mat1)
    this.terrain1.position.set(0, -14, -10)
    this.scene.add(this.terrain1)

    // Distant background range
    const geo2 = new THREE.PlaneGeometry(450, 200, 320, 320)
    geo2.rotateX(-Math.PI / 2)

    const mat2 = mat1.clone()
    mat2.uniforms.uLava1.value = new THREE.Color(0xcc5500)
    mat2.uniforms.uLava2.value = new THREE.Color(0x991500)
    mat2.uniforms.uRock.value  = new THREE.Color(0x0d0704)
    mat2.uniforms.uDeep.value  = new THREE.Color(0x050301)
    mat2.uniforms.uFog.value   = new THREE.Color(0x060100)

    this.terrain2 = new THREE.Mesh(geo2, mat2)
    this.terrain2.position.set(15, -22, -160)
    this.scene.add(this.terrain2)
  }

  // ── VOLCANIC GAS / MIST ──────────────────────────────────────
  _initMist() {
    for (let i = 0; i < 3; i++) {
      const geo = new THREE.PlaneGeometry(260, 180, 48, 24)
      geo.rotateX(-Math.PI / 2)

      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uTime:  { value: 0 },
          uColor: { value: new THREE.Color(0x1a0a05) }, // dark sulfurous warmth
        },
        vertexShader:   mistVert,
        fragmentShader: mistFrag,
        transparent: true,
        depthWrite: false,
        blending: THREE.NormalBlending,
        side: THREE.DoubleSide,
      })

      const mesh = new THREE.Mesh(geo, mat)
      mesh.position.set(
        (Math.random() - 0.5) * 40,
        -2 + i * 4,
        -25 - i * 28
      )
      this.scene.add(mesh)
    }

    this.mistMats = this.scene.children
      .filter(c => c.material && c.material.uniforms && c.material.uniforms.uColor)
      .map(c => c.material)
  }

  // ── EMBERS (rising cinders from volcanoes) ────────────────────
  _initEmbers() {
    const N      = 6500
    const bound  = 80
    const pos    = new Float32Array(N * 3)
    const speed  = new Float32Array(N)
    const phase  = new Float32Array(N)
    const size   = new Float32Array(N)

    for (let i = 0; i < N; i++) {
      pos[i*3]   = (Math.random() - 0.5) * bound * 2
      pos[i*3+1] = (Math.random() - 0.5) * bound * 2
      pos[i*3+2] = (Math.random() - 0.5) * bound * 2 - 15
      speed[i] = 0.3 + Math.random() * 0.8
      phase[i] = Math.random() * Math.PI * 2
      size[i]  = 0.8 + Math.random() * 2.0
    }

    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    geo.setAttribute('aSpeed',   new THREE.BufferAttribute(speed, 1))
    geo.setAttribute('aPhase',   new THREE.BufferAttribute(phase, 1))
    geo.setAttribute('aSize',    new THREE.BufferAttribute(size,  1))

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime:  { value: 0 },
        uBound: { value: bound },
      },
      vertexShader:   emberVert,
      fragmentShader: emberFrag,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })

    this.embers = new THREE.Points(geo, mat)
    this.embers.position.set(0, -5, 20)
    this.scene.add(this.embers)
  }

  // ── LIGHTS ───────────────────────────────────────────────────
  _initLights() {
    this.scene.add(new THREE.AmbientLight(0x1a0500, 0.7))

    const dir = new THREE.DirectionalLight(0xff6633, 1.8)
    dir.position.set(30, 60, 80)
    this.scene.add(dir)

    const fill = new THREE.DirectionalLight(0x200800, 0.4)
    fill.position.set(-80, 30, -60)
    this.scene.add(fill)

    this.scene.add(new THREE.HemisphereLight(0x1a0500, 0x030100, 0.5))
  }

  // ── EVENTS ───────────────────────────────────────────────────
  _bindEvents() {
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight
      this.camera.updateProjectionMatrix()
      this.renderer.setSize(window.innerWidth, window.innerHeight)
      this.composer.setSize(window.innerWidth, window.innerHeight)
    })
    window.addEventListener('mousemove', (e) => {
      this.targetMouseX = (e.clientX / window.innerWidth  - 0.5) * 2
      this.targetMouseY = (e.clientY / window.innerHeight - 0.5) * 2
    })
  }

  setScrollProgress(p) { this.scrollP = p }

  // ── ANIMATE LOOP ─────────────────────────────────────────────
  _animate() {
    this.raf = requestAnimationFrame(() => this._animate())
    this.time += 0.006

    const t  = this.time
    const sp = this.scrollP

    this.mouseX += (this.targetMouseX - this.mouseX) * 0.045
    this.mouseY += (this.targetMouseY - this.mouseY) * 0.045

    const pathT = Math.max(0.001, Math.min(0.999, sp))

    const pathPos    = this.cameraPath.getPoint(pathT)
    const pathLookAt = this.lookAtPath.getPoint(pathT)

    const floatX = Math.sin(t * 0.07) * 3.5
    const floatY = Math.sin(t * 0.11) * 1.8
    const floatZ = Math.cos(t * 0.09) * 2.0

    pathPos.x += floatX + this.mouseX * 8
    pathPos.y += floatY - this.mouseY * 3
    pathPos.z += floatZ

    this._camPos.lerp(pathPos, 0.022)
    this.camera.position.copy(this._camPos)

    pathLookAt.x += this.mouseX * 4
    pathLookAt.y -= this.mouseY * 2
    this._camLookAt.lerp(pathLookAt, 0.025)
    this.camera.lookAt(this._camLookAt)

    if (sp > 0.01 && sp < 0.99) {
      const tangent = this.cameraPath.getTangent(pathT)
      const bankAngle = -tangent.x * 0.08 + this.mouseX * 0.015
      this.camera.rotation.z += (bankAngle - this.camera.rotation.z) * 0.04
    }

    if (this.moon) {
      this.moon.quaternion.copy(this.camera.quaternion)
      this.moonHalo.quaternion.copy(this.camera.quaternion)
      this.moon.material.uniforms.uTime.value = t
    }

    if (this.terrain1) {
      this.terrain1.material.uniforms.uTime.value    = t
      this.terrain1.material.uniforms.uScrollP.value = sp
      this.terrain2.material.uniforms.uTime.value    = t
      this.terrain2.material.uniforms.uScrollP.value = sp
    }

    if (this.aurora) this.aurora.material.uniforms.uTime.value = t
    if (this.stars)  this.stars.material.uniforms.uTime.value  = t
    if (this.embers) this.embers.material.uniforms.uTime.value = t

    if (this.mistMats) {
      this.mistMats.forEach(m => { m.uniforms.uTime.value = t })
    }

    // Lava bloom pulses like a breathing caldera
    if (this.bloomPass) {
      this.bloomPass.strength = 0.75 + Math.sin(t * 0.4) * 0.10
    }

    if (this.grainPass) {
      this.grainPass.uniforms.uTime.value = t
    }

    if (this.stars) this.stars.rotation.y = t * 0.006

    this.composer.render()
  }

  destroy() {
    cancelAnimationFrame(this.raf)
    this.renderer.dispose()
  }
}
