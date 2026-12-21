// La cochera en 3D (three.js), tal como se aprobó en el mockup «Claude
// outputs/capax-cochera.html» (opción B, «Ficha sobre el auto»): la cochera
// vista desde arriba a 45°, las parcelas en verde (libres) y en rojo con el
// vehículo (ocupadas), los vehículos que entran y salen por su recorrido, las
// etiquetas con patente y habitación, y el foco de la búsqueda (se oscurece
// todo y un reflector ilumina el vehículo encontrado).
//
// No sabe nada de React ni de la API: components/cochera/Cochera.tsx le pasa
// los vehículos (sincronizar), le dice qué lugar está elegido o enfocado, y
// recibe los toques. La ficha flotante la dibuja React; acá solo se ubica al
// lado del vehículo en cada cuadro.

import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import {
  BORDE_DER,
  BORDE_IZQ,
  D,
  LUGARES,
  PASO_D,
  W,
  WD,
  XI,
  XS,
  X_ACC,
  X_DER,
  X_FIN,
  X_IZQ,
  ZA,
  ZB,
  colorDe,
  esPatenteVieja,
  lugarDe,
  type LugarCochera,
  type TipoVehiculo,
} from "./disposicion";

export interface VehiculoEscena {
  id: number;
  lugar: number;
  patente: string;
  tipo: TipoVehiculo;
  color: string;
  hab: string;
  saleHoy: boolean;
}

export interface OpcionesEscena {
  contenedor: HTMLDivElement;
  capa: HTMLDivElement; // etiquetas e hitos, encima del canvas
  flota: HTMLDivElement; // la ficha flotante (la llena React)
  vineta: HTMLDivElement; // oscurece los bordes en el foco
  // Un toque (sin arrastrar) en un lugar o vehículo, o en su etiqueta; null =
  // en el piso, una pared o el fondo.
  alTocar: (lugar: number | null, desdeEtiqueta: boolean) => void;
  // Lugares con un vehículo entrando o saliendo (la ficha se oculta para no
  // tapar el recorrido).
  alCambiarTransito: (lugares: number[]) => void;
}

export interface EscenaCochera {
  sincronizar(vehiculos: VehiculoEscena[], animar: boolean): void;
  elegir(lugar: number | null): void;
  enfocar(lugar: number | null, volverCamara?: boolean): void;
  acercarA(lugar: number): void;
  ponerAngulo(grados: number): void;
  centrar(): void;
  mostrarEtiquetas(si: boolean): void;
  resaltarLibres(si: boolean): void;
  destruir(): void;
}

interface Tramo {
  curva: THREE.CurvePath<THREE.Vector3>;
  reversa: boolean;
  vel: number;
}

interface Viaje {
  g: THREE.Group;
  tramos: Tramo[];
  i: number;
  s: number;
  alTerminar?: () => void;
  alTramo?: (i: number) => void;
}

type MatFaro = THREE.MeshStandardMaterial;

interface DatosVehiculo {
  ruedas: THREE.Group[];
  faros: THREE.Mesh<THREE.BoxGeometry, MatFaro>[];
  // Materiales y geometrías propios de este vehículo (no los compartidos):
  // se liberan cuando se va.
  propios: { geos: THREE.BufferGeometry[]; mats: THREE.Material[] };
  enViaje: boolean;
}

interface EstadoLugar {
  l: LugarCochera;
  v: VehiculoEscena | null;
  g: THREE.Group | null;
  entrando: boolean;
  saliendo: boolean;
  relleno: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  borde: THREE.Mesh<THREE.ShapeGeometry, THREE.MeshBasicMaterial>;
}

type Dibujo = (g: CanvasRenderingContext2D, w: number, h: number) => void;

export function crearEscena(op: OpcionesEscena): EscenaCochera {
  const { contenedor, capa, flota, vineta } = op;

  // ================================================================ render
  // Los colores se escriben en sRGB (como en CSS).
  THREE.ColorManagement.legacyMode = false;
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  contenedor.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  // El entorno solo da los reflejos; la luz principal es el sol.
  const entorno = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = entorno;

  const camera = new THREE.PerspectiveCamera(32, 1, 0.5, 400);
  const objetivo = new THREE.Vector3(0, 0, -0.3);
  let distancia = 51;
  let angulo = 45;
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = true;
  controls.screenSpacePanning = false;
  controls.minDistance = 18;
  controls.maxDistance = 95;
  controls.minAzimuthAngle = -0.6;
  controls.maxAzimuthAngle = 0.6;
  // Se puede inclinar entre 35° y 65° sobre el piso.
  controls.minPolarAngle = THREE.MathUtils.degToRad(25);
  controls.maxPolarAngle = THREE.MathUtils.degToRad(55);

  let camAnim: { desde: THREE.Vector3; hasta: THREE.Vector3; tDesde: THREE.Vector3; tHasta: THREE.Vector3 | null; t: number } | null = null;
  function ponerAngulo(grados: number, animar: boolean) {
    angulo = grados;
    const pol = THREE.MathUtils.degToRad(90 - grados);
    const destino = new THREE.Vector3(0, Math.cos(pol), Math.sin(pol)).multiplyScalar(distancia).add(objetivo);
    if (!animar) {
      camera.position.copy(destino);
      controls.target.copy(objetivo);
      return;
    }
    camAnim = { desde: camera.position.clone(), hasta: destino, tDesde: controls.target.clone(), tHasta: null, t: 0 };
  }
  // Hasta que alguien gire o acerque la vista, se encuadra sola para que
  // entre toda la cochera a lo ancho.
  let tocoCamara = false;
  controls.addEventListener("start", () => {
    tocoCamara = true;
  });
  function distanciaQueEntra() {
    const tanH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect;
    return THREE.MathUtils.clamp(Math.max(46, 28.5 / tanH), 30, 95);
  }

  // ================================================================ luces
  let hemiBase = 0.3;
  const hemi = new THREE.HemisphereLight(0xf2f5ff, 0x3b3a36, 0.55);
  scene.add(hemi);
  const sol = new THREE.DirectionalLight(0xfff1dc, 1.9);
  sol.position.set(-14, 30, 16);
  sol.target.position.set(0, 0, 0);
  sol.castShadow = true;
  sol.shadow.mapSize.set(3072, 3072);
  sol.shadow.camera.left = -38;
  sol.shadow.camera.right = 38;
  sol.shadow.camera.top = 26;
  sol.shadow.camera.bottom = -26;
  sol.shadow.camera.near = 5;
  sol.shadow.camera.far = 90;
  sol.shadow.bias = -0.0004;
  sol.shadow.normalBias = 0.03;
  scene.add(sol, sol.target);

  // ================================================================ texturas dibujadas
  function canvasTex(w: number, h: number, dibujar: Dibujo, repetir?: [number, number]) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    dibujar(c.getContext("2d")!, w, h);
    const t = new THREE.CanvasTexture(c);
    t.encoding = THREE.sRGBEncoding;
    t.anisotropy = 8;
    if (repetir) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(repetir[0], repetir[1]);
    }
    return t;
  }
  function ruido(g: CanvasRenderingContext2D, w: number, h: number, n: number, alfa: number, colores: string[]) {
    for (let i = 0; i < n; i++) {
      g.fillStyle = colores[(Math.random() * colores.length) | 0];
      g.globalAlpha = Math.random() * alfa;
      const r = Math.random() * 1.6 + 0.3;
      g.fillRect(Math.random() * w, Math.random() * h, r, r);
    }
    g.globalAlpha = 1;
  }
  const texHormigon = canvasTex(
    512,
    512,
    (g, w, h) => {
      g.fillStyle = "#8e8c87";
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 40; i++) {
        const x = Math.random() * w;
        const y = Math.random() * h;
        const r = 40 + Math.random() * 120;
        const gr = g.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, `rgba(${Math.random() < 0.5 ? "80,78,74" : "200,198,192"},0.10)`);
        gr.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = gr;
        g.fillRect(0, 0, w, h);
      }
      ruido(g, w, h, 9000, 0.35, ["#7d7b76", "#c9c7c1", "#8f8d88"]);
    },
    [10, 6],
  );
  const texPared = canvasTex(
    256,
    256,
    (g, w, h) => {
      g.fillStyle = "#c9c6bf";
      g.fillRect(0, 0, w, h);
      ruido(g, w, h, 4000, 0.25, ["#a9a69f", "#dedbd4"]);
      g.strokeStyle = "rgba(0,0,0,.08)";
      g.lineWidth = 2;
      for (let y = 0; y <= h; y += 64) {
        g.beginPath();
        g.moveTo(0, y);
        g.lineTo(w, y);
        g.stroke();
      }
    },
    [8, 1],
  );
  const texAsfalto = canvasTex(
    256,
    256,
    (g, w, h) => {
      g.fillStyle = "#3b3d40";
      g.fillRect(0, 0, w, h);
      ruido(g, w, h, 6000, 0.5, ["#2b2d30", "#55575a", "#47494c"]);
    },
    [4, 4],
  );
  const texSombra = canvasTex(128, 256, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, h / 2);
    gr.addColorStop(0, "rgba(0,0,0,0.75)");
    gr.addColorStop(0.55, "rgba(0,0,0,0.45)");
    gr.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
  });
  texSombra.encoding = THREE.LinearEncoding;

  // ================================================================ suelo, rampas, pisos y paredes
  const suelo = new THREE.Mesh(new THREE.PlaneGeometry(300, 220), new THREE.MeshStandardMaterial({ color: 0x6c7075, roughness: 1 }));
  suelo.rotation.x = -Math.PI / 2;
  suelo.position.y = -0.02;
  suelo.receiveShadow = true;
  scene.add(suelo);
  function piso(w: number, d: number, x: number, z: number, mat: THREE.Material) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, 0, z);
    m.receiveShadow = true;
    scene.add(m);
    return m;
  }
  function texRep(base: THREE.Texture, rx: number, ry: number) {
    const t = base.clone();
    t.needsUpdate = true;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(rx, ry);
    return t;
  }
  const matAsfalto = (rx: number, ry: number) => new THREE.MeshStandardMaterial({ map: texRep(texAsfalto, rx, ry), roughness: 0.95 });
  // rampas de entrada y salida (detrás de la pared de arriba) y la calle
  piso(4.6, 24, XI, -21, matAsfalto(1, 5));
  piso(4.6, 24, XS, -21, matAsfalto(1, 5));
  piso(80, 8, 0, -36, matAsfalto(16, 2)).position.y = -0.01;
  const matHormigon = (rx: number, ry: number) =>
    new THREE.MeshStandardMaterial({ map: texRep(texHormigon, rx, ry), roughness: 0.78, metalness: 0.02, envMapIntensity: 0.35 });
  const prof = 8.7;
  piso(BORDE_DER - BORDE_IZQ, prof + 3.6, 0, (-prof + 3.6) / 2, matHormigon(13, 3));
  piso(BORDE_DER - X_DER, 5.25, (X_DER + BORDE_DER) / 2, 3.6 + 2.6, matHormigon(6, 1.4));
  // palier de los ascensores: baldosas
  const texBaldosa = canvasTex(
    256,
    256,
    (g, w, h) => {
      g.fillStyle = "#d9d3c7";
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 4; i++)
        for (let j = 0; j < 4; j++) {
          g.fillStyle = (i + j) % 2 ? "#d3ccbf" : "#ddd7cc";
          g.fillRect(i * 64 + 1, j * 64 + 1, 62, 62);
        }
      ruido(g, w, h, 1500, 0.15, ["#b9b2a5", "#ece7de"]);
    },
    [4, 2.5],
  );
  const palier = piso(X_DER - X_ACC, 5.25, (X_ACC + X_DER) / 2, 3.6 + 2.6, new THREE.MeshStandardMaterial({ map: texBaldosa, roughness: 0.45, envMapIntensity: 0.6 }));
  palier.position.y = 0.004;

  const matPared = new THREE.MeshStandardMaterial({ map: texPared, roughness: 0.92, envMapIntensity: 0.4 });
  const matFranja = new THREE.MeshStandardMaterial({
    map: canvasTex(
      256,
      32,
      (g, w, h) => {
        for (let x = -h; x < w + h; x += 32) {
          g.fillStyle = (x / 32) % 2 ? "#1b1b1b" : "#e8b818";
          g.beginPath();
          g.moveTo(x, h);
          g.lineTo(x + 16, 0);
          g.lineTo(x + 32, 0);
          g.lineTo(x + 16, h);
          g.fill();
        }
      },
      [10, 1],
    ),
    roughness: 0.8,
  });
  function caja(w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, sombra = true) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = sombra;
    m.receiveShadow = true;
    scene.add(m);
    return m;
  }
  function paredX(x0: number, x1: number, z: number, alto: number, grosor = 0.35, franja = false) {
    caja(x1 - x0, alto, grosor, matPared, (x0 + x1) / 2, alto / 2, z);
    if (franja) caja(x1 - x0, 0.3, 0.04, matFranja, (x0 + x1) / 2, 0.35, z + grosor / 2 + 0.03, false);
  }
  function paredZ(z0: number, z1: number, x: number, alto: number, grosor = 0.35) {
    caja(grosor, alto, z1 - z0, matPared, x, alto / 2, (z0 + z1) / 2);
  }
  const ALTO = 2.6;
  const BAJO = 0.45;
  // pared de arriba con la entrada (izquierda) y la salida (derecha)
  paredX(BORDE_IZQ - 0.2, XI - 2.1, -8.9, ALTO, 0.35, true);
  paredX(XI + 2.1, XS - 2.1, -8.9, ALTO, 0.35, true);
  paredX(XS + 2.1, BORDE_DER + 0.2, -8.9, ALTO, 0.35, true);
  paredZ(-9.05, 3.75, BORDE_IZQ - 0.2, ALTO);
  paredZ(-9.05, 9.0, BORDE_DER + 0.2, ALTO);
  // adelante, murete bajo (vista en corte): abajo a la izquierda no hay lugares
  paredX(BORDE_IZQ - 0.2, X_ACC, 3.6, BAJO, 0.3);
  paredZ(3.6, 9.0, X_ACC, BAJO, 0.3);
  paredX(X_ACC, BORDE_DER + 0.2, 8.85, BAJO, 0.3);
  paredZ(3.45, 8.85, X_DER, BAJO, 0.22);
  // columnas contra la pared de arriba
  const matCol = new THREE.MeshStandardMaterial({ color: 0xbdbab3, roughness: 0.85 });
  for (const x of [X_IZQ, X_IZQ + 3 * W, X_ACC, X_DER, X_DER + 3 * W, X_FIN]) {
    caja(0.55, 3.0, 0.6, matCol, x, 1.5, -8.45);
    caja(0.57, 0.9, 0.62, matFranja, x, 0.45, -8.45, false);
  }
  // topes de rueda
  const matTope = new THREE.MeshStandardMaterial({ color: 0xd8d4cb, roughness: 0.9 });
  for (const l of LUGARES) caja(1.7, 0.13, 0.22, matTope, l.x, 0.065, l.fila === "A" ? -8.05 : 8.25, false);

  // barreras de entrada y salida
  const matPoste = new THREE.MeshStandardMaterial({ color: 0xf2c418, roughness: 0.5 });
  const texBrazo = canvasTex(256, 16, (g, w, h) => {
    for (let x = 0; x < w; x += 32) {
      g.fillStyle = (x / 32) % 2 ? "#c81e1e" : "#f5f5f5";
      g.fillRect(x, 0, 32, h);
    }
  });
  function barrera(xPoste: number, sentido: number) {
    caja(0.42, 1.1, 0.42, matPoste, xPoste, 0.55, -8.35);
    const grupo = new THREE.Group();
    grupo.position.set(xPoste, 1.0, -8.35);
    const brazo = new THREE.Mesh(new THREE.BoxGeometry(4.0, 0.12, 0.12), new THREE.MeshStandardMaterial({ map: texBrazo, roughness: 0.4 }));
    brazo.position.x = sentido * 2.0;
    brazo.castShadow = true;
    grupo.add(brazo);
    scene.add(grupo);
    return grupo;
  }
  const barreraIn = barrera(XI - 2.2, 1);
  const barreraOut = barrera(XS + 2.2, -1);
  let abreIn = 0;
  let abreOut = 0;

  // ascensores: dos cajas de acero (en corte) al fondo del palier, con su puerta
  const matAcero = new THREE.MeshStandardMaterial({ color: 0xb9bec4, metalness: 0.85, roughness: 0.32 });
  const matPuerta = new THREE.MeshStandardMaterial({ color: 0xd7dbdf, metalness: 0.9, roughness: 0.22 });
  const matHueco = new THREE.MeshStandardMaterial({ color: 0x1d1f22, roughness: 0.9 });
  for (const x of [-2.05, 2.0]) {
    caja(2.4, 1.15, 1.6, matAcero, x, 0.575, 7.95);
    const hueco = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 1.2), matHueco);
    hueco.rotation.x = -Math.PI / 2;
    hueco.position.set(x, 1.152, 7.95);
    scene.add(hueco);
    caja(1.15, 1.1, 0.07, matPuerta, x, 0.55, 7.12, false);
  }
  // mampara de vidrio entre el pasillo y el palier, con la puerta en el medio
  const matVidrio = new THREE.MeshPhysicalMaterial({ color: 0xa9c8d6, roughness: 0.05, metalness: 0.1, opacity: 0.35, transparent: true, depthWrite: false });
  caja(-1.5 - X_ACC, 1.1, 0.06, matVidrio, (X_ACC - 1.5) / 2, 0.55, 3.5, false);
  caja(X_DER - 1.5, 1.1, 0.06, matVidrio, (1.5 + X_DER) / 2, 0.55, 3.5, false);

  // ================================================================ pintura del piso
  const matLinea = new THREE.MeshBasicMaterial({ color: 0xf4f4f0, transparent: true, opacity: 0.92 });
  const matAzul = new THREE.MeshBasicMaterial({ color: 0x2563eb, transparent: true, opacity: 0.95 });
  function plano(w: number, d: number, mat: THREE.Material, x: number, z: number, y = 0.006, rot = 0) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = rot;
    m.position.set(x, y, z);
    m.receiveShadow = true;
    scene.add(m);
    return m;
  }
  for (let i = 0; i <= 7; i++) plano(0.12, D, matLinea, X_IZQ + i * W, -5.85);
  for (let i = 0; i <= 7; i++) plano(0.12, D, matLinea, X_DER + i * W, -5.85);
  for (let i = 0; i <= 7; i++) plano(0.12, D, matLinea, X_DER + i * W, 5.85);
  for (const x of [X_ACC + 0.08, X_ACC + WD, X_ACC + WD + PASO_D, X_DER - 0.08]) plano(0.12, D, matAzul, x, -5.85, 0.007);
  // pasillo rayado entre los dos lugares accesibles
  plano(
    PASO_D - 0.12,
    D - 0.2,
    new THREE.MeshBasicMaterial({
      transparent: true,
      depthWrite: false,
      map: canvasTex(
        128,
        128,
        (g, w, h) => {
          g.strokeStyle = "rgba(245,245,240,.85)";
          g.lineWidth = 12;
          for (let k = -h; k < w + h; k += 34) {
            g.beginPath();
            g.moveTo(k, h);
            g.lineTo(k + h, 0);
            g.stroke();
          }
        },
        [1, 3],
      ),
    }),
    X_ACC + WD + PASO_D / 2,
    -5.85,
    0.007,
  );
  // senda peatonal del pasillo al palier de los ascensores
  for (let z = -2.9; z <= 2.9; z += 0.9) plano(2.6, 0.45, matLinea, X_ACC + WD + PASO_D / 2, z, 0.007);
  const iconoSilla = (g: CanvasRenderingContext2D, x: number, y: number, s: number) => {
    g.fillStyle = "#2563eb";
    g.fillRect(x, y, s, s);
    g.save();
    g.translate(x + s / 2, y + s / 2);
    g.scale(s / 100, s / 100);
    g.strokeStyle = "#fff";
    g.fillStyle = "#fff";
    g.lineWidth = 7;
    g.lineCap = "round";
    g.beginPath();
    g.arc(-4, -34, 8, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.moveTo(-6, -20);
    g.lineTo(-2, 8);
    g.lineTo(22, 8);
    g.lineTo(30, 30);
    g.stroke();
    g.beginPath();
    g.moveTo(-4, -6);
    g.lineTo(18, -6);
    g.stroke();
    g.beginPath();
    g.arc(-4, 16, 20, Math.PI * 0.15, Math.PI * 1.25);
    g.stroke();
    g.restore();
  };
  const matTextoPiso = (txt: string, tam: number, w: number, h: number) =>
    new THREE.MeshBasicMaterial({
      transparent: true,
      depthWrite: false,
      map: canvasTex(w, h, (g, cw, ch) => {
        g.fillStyle = "rgba(245,245,240,.92)";
        g.font = `800 ${tam}px Inter, Arial, sans-serif`;
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText(txt, cw / 2, ch / 2 + 4);
      }),
    });
  function textoPiso(txt: string, w: number, d: number, x: number, z: number, tam = 110, rot = 0) {
    return plano(w, d, matTextoPiso(txt, tam, 512, Math.round((512 * d) / w)), x, z, 0.014, rot);
  }
  const texFlecha = canvasTex(256, 128, (g) => {
    g.fillStyle = "rgba(245,245,240,.9)";
    g.beginPath();
    g.moveTo(20, 50);
    g.lineTo(160, 50);
    g.lineTo(160, 22);
    g.lineTo(236, 64);
    g.lineTo(160, 106);
    g.lineTo(160, 78);
    g.lineTo(20, 78);
    g.closePath();
    g.fill();
  });
  const matFlecha = new THREE.MeshBasicMaterial({ map: texFlecha, transparent: true, depthWrite: false });
  const flecha = (x: number, z: number, dir: number) => plano(2.6, 1.3, matFlecha, x, z, 0.014, dir);
  // un solo sentido: de izquierda a derecha
  for (const x of [-15, -8, 9, 16]) flecha(x, 0, 0);
  flecha(XI, -6.4, -Math.PI / 2);
  flecha(XS, -6.4, Math.PI / 2);
  textoPiso("ENTRADA", 3.2, 0.9, XI, -4.6, 120);
  textoPiso("SALIDA", 3.2, 0.9, XS, -4.6, 120);

  // ================================================================ parcelas (verde / rojo)
  const VERDE = new THREE.Color(0x22c55e);
  const ROJO = new THREE.Color(0xef4444);
  const AMBAR = new THREE.Color(0xf59e0b);
  function marco(w: number, d: number, grosor: number) {
    const s = new THREE.Shape();
    s.moveTo(-w / 2, -d / 2);
    s.lineTo(w / 2, -d / 2);
    s.lineTo(w / 2, d / 2);
    s.lineTo(-w / 2, d / 2);
    s.lineTo(-w / 2, -d / 2);
    const h = new THREE.Path();
    const a = w / 2 - grosor;
    const b = d / 2 - grosor;
    h.moveTo(-a, -b);
    h.lineTo(-a, b);
    h.lineTo(a, b);
    h.lineTo(a, -b);
    h.lineTo(-a, -b);
    s.holes.push(h);
    return new THREE.ShapeGeometry(s);
  }
  const pickeables: THREE.Object3D[] = [];
  const estados = new Map<number, EstadoLugar>();
  const texSilla = canvasTex(128, 128, (g) => iconoSilla(g, 0, 0, 128));
  for (const l of LUGARES) {
    const relleno = new THREE.Mesh(
      new THREE.PlaneGeometry(l.ancho - 0.34, D - 0.3),
      new THREE.MeshBasicMaterial({ color: VERDE, transparent: true, opacity: 0.42, depthWrite: false }),
    );
    relleno.rotation.x = -Math.PI / 2;
    relleno.position.set(l.x, 0.01, l.zc);
    relleno.userData.lugar = l.n;
    const borde = new THREE.Mesh(
      marco(l.ancho - 0.3, D - 0.26, 0.16),
      new THREE.MeshBasicMaterial({ color: VERDE, transparent: true, opacity: 0.95, depthWrite: false }),
    );
    borde.rotation.x = -Math.PI / 2;
    borde.position.set(l.x, 0.012, l.zc);
    scene.add(relleno, borde);
    pickeables.push(relleno);
    textoPiso(String(l.n), 1.6, 0.8, l.x, l.fila === "A" ? -3.95 : 3.95, 170);
    if (l.accesible) plano(1.5, 1.5, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, map: texSilla }), l.x, -5.4, 0.015);
    estados.set(l.n, { l, v: null, g: null, entrando: false, saliendo: false, relleno, borde });
  }
  // selección: marco blanco que late
  const selector = new THREE.Mesh(
    marco(W + 0.05, D + 0.1, 0.16),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false }),
  );
  selector.rotation.x = -Math.PI / 2;
  selector.position.y = 0.016;
  scene.add(selector);

  // ================================================================ vehículos
  const materialesPintura = new Map<string, THREE.MeshPhysicalMaterial>();
  function pintura(hex: string) {
    let m = materialesPintura.get(hex);
    if (!m) {
      m = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(hex), metalness: 0.2, roughness: 0.42, clearcoat: 0.8, clearcoatRoughness: 0.1, envMapIntensity: 0.5 });
      materialesPintura.set(hex, m);
    }
    return m;
  }
  const matGlass = new THREE.MeshStandardMaterial({ color: 0x1b252e, metalness: 0.15, roughness: 0.34, envMapIntensity: 0.28 });
  const matGoma = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.9 });
  const matLlanta = new THREE.MeshStandardMaterial({ color: 0xbfc3c7, metalness: 0.9, roughness: 0.25 });
  const matFaro = new THREE.MeshStandardMaterial({ color: 0xfafaf2, emissive: 0xfff6dc, emissiveIntensity: 0.4, roughness: 0.2 });
  const matStop = new THREE.MeshStandardMaterial({ color: 0x8a1010, emissive: 0xff2a1a, emissiveIntensity: 0.35, roughness: 0.3 });
  const matBajo = new THREE.MeshStandardMaterial({ color: 0x0c0c0c, roughness: 1 });
  const matSombra = new THREE.MeshBasicMaterial({ map: texSombra, transparent: true, depthWrite: false, opacity: 0.9 });
  const matCaja = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.85 });
  const datosDe = new WeakMap<THREE.Object3D, DatosVehiculo>();

  // Afina la carrocería: más angosta arriba (los costados caen hacia
  // adentro) y en las puntas (trompa y cola redondeadas vistas desde arriba).
  function redondear(g: THREE.BufferGeometry, desdeY: number, caida: number, puntas: number, mitad: number) {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const y = p.getY(i);
      const z = p.getZ(i);
      let k = 1 - Math.max(0, y - desdeY) * caida;
      const fx = Math.max(0, Math.abs(x) - (mitad - 0.75)) / 0.8;
      k *= 1 - puntas * fx * fx;
      p.setZ(i, z * k);
    }
    g.computeVertexNormals();
  }
  // Perfil lateral (x = largo, y = alto) armado con puntos y curvas.
  function perfil(pasos: number[][]) {
    const s = new THREE.Shape();
    s.moveTo(pasos[0][0], pasos[0][1]);
    for (const p of pasos.slice(1)) {
      if (p.length === 4) s.quadraticCurveTo(p[0], p[1], p[2], p[3]);
      else s.lineTo(p[0], p[1]);
    }
    return s;
  }
  function extruir(shape: THREE.Shape, ancho: number, bevel: number, bevelT: number) {
    const g = new THREE.ExtrudeGeometry(shape, { depth: ancho, bevelEnabled: true, bevelThickness: bevelT, bevelSize: bevel, bevelSegments: 4, curveSegments: 10 });
    g.translate(0, 0, -ancho / 2);
    return g;
  }
  function techoGeo(x0: number, x1: number, y: number, k: number) {
    const s = new THREE.Shape();
    const z0 = -0.66;
    const z1 = 0.66;
    const r = 0.2;
    s.moveTo(x0 + r, z0);
    s.lineTo(x1 - r, z0);
    s.quadraticCurveTo(x1, z0, x1, z0 + r);
    s.lineTo(x1, z1 - r);
    s.quadraticCurveTo(x1, z1, x1 - r, z1);
    s.lineTo(x0 + r, z1);
    s.quadraticCurveTo(x0, z1, x0, z1 - r);
    s.lineTo(x0, z0 + r);
    s.quadraticCurveTo(x0, z0, x0 + r, z0);
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.03, bevelSegments: 2 });
    g.rotateX(Math.PI / 2);
    g.translate(0, y, 0);
    g.scale(1, 1, k * 0.98);
    return g;
  }
  interface Modelo {
    cuerpo: THREE.BufferGeometry;
    cabina: THREE.BufferGeometry;
    techo: THREE.BufferGeometry;
    ruedas: number[];
    r: number;
    mitad: number;
    alto0: number;
  }
  // Cada tipo de auto: carrocería, vidrios (cabina), techo y ruedas.
  function armarTipo(t: { mitad: number; cuerpo: number[][]; cabina: number[][]; techo: [number, number, number]; caidaCab: number; ruedas: number[]; r: number; alto0: number }): Modelo {
    const gCuerpo = extruir(perfil(t.cuerpo), 1.62, 0.07, 0.1);
    redondear(gCuerpo, t.alto0 + 0.28, 0.22, 0.16, t.mitad);
    const gCab = extruir(perfil(t.cabina), 1.34, 0.05, 0.06);
    redondear(gCab, t.alto0 + 0.6, t.caidaCab, 0.06, t.mitad);
    const k = 1 - (t.techo[2] - (t.alto0 + 0.6)) * t.caidaCab;
    return { cuerpo: gCuerpo, cabina: gCab, techo: techoGeo(t.techo[0], t.techo[1], t.techo[2], k), ruedas: t.ruedas, r: t.r, mitad: t.mitad, alto0: t.alto0 };
  }
  const MODELOS: Record<Exclude<TipoVehiculo, "moto">, Modelo> = {
    sedan: armarTipo({
      mitad: 2.32,
      alto0: 0.34,
      r: 0.34,
      caidaCab: 0.42,
      ruedas: [1.42, -1.45],
      cuerpo: [[-2.25, 0.34], [2.12, 0.34], [2.31, 0.36, 2.3, 0.56], [2.27, 0.76, 2.02, 0.82], [0.95, 0.94], [-1.5, 0.99], [-2.05, 1.0], [-2.3, 0.99, -2.32, 0.82], [-2.35, 0.5, -2.25, 0.34]],
      cabina: [[0.98, 0.92], [0.5, 1.24, 0.08, 1.38], [-0.92, 1.4], [-1.28, 1.33, -1.55, 0.98], [0.98, 0.92]],
      techo: [-0.88, 0.06, 1.47],
    }),
    hatchback: armarTipo({
      mitad: 2.02,
      alto0: 0.34,
      r: 0.33,
      caidaCab: 0.4,
      ruedas: [1.25, -1.28],
      cuerpo: [[-1.95, 0.34], [1.82, 0.34], [2.01, 0.36, 2.0, 0.56], [1.97, 0.76, 1.72, 0.82], [0.8, 0.94], [-1.8, 0.99], [-2.0, 0.98, -2.02, 0.8], [-2.05, 0.5, -1.95, 0.34]],
      cabina: [[0.83, 0.92], [0.4, 1.24, 0.0, 1.4], [-1.42, 1.42], [-1.74, 1.38, -1.88, 0.98], [0.83, 0.92]],
      techo: [-1.4, -0.02, 1.49],
    }),
    suv: armarTipo({
      mitad: 2.27,
      alto0: 0.46,
      r: 0.38,
      caidaCab: 0.3,
      ruedas: [1.38, -1.42],
      cuerpo: [[-2.2, 0.46], [2.1, 0.46], [2.3, 0.48, 2.29, 0.7], [2.26, 0.92, 2.0, 0.98], [0.95, 1.08], [-2.05, 1.12], [-2.25, 1.1, -2.27, 0.95], [-2.3, 0.6, -2.2, 0.46]],
      cabina: [[0.98, 1.05], [0.55, 1.48, 0.12, 1.66], [-1.78, 1.68], [-2.06, 1.62, -2.12, 1.1], [0.98, 1.05]],
      techo: [-1.75, 0.1, 1.75],
    }),
    pickup: armarTipo({
      mitad: 2.65,
      alto0: 0.5,
      r: 0.39,
      caidaCab: 0.3,
      ruedas: [1.68, -1.75],
      cuerpo: [[-2.6, 0.5], [2.45, 0.5], [2.66, 0.52, 2.65, 0.77], [2.62, 0.98, 2.35, 1.05], [1.3, 1.15], [-0.62, 1.17], [-0.62, 0.9], [-2.55, 0.9], [-2.63, 0.88, -2.63, 0.76], [-2.62, 0.55, -2.6, 0.5]],
      cabina: [[1.3, 1.12], [0.92, 1.5, 0.55, 1.7], [-0.48, 1.72], [-0.6, 1.7, -0.62, 1.15], [1.3, 1.12]],
      techo: [-0.45, 0.5, 1.8],
    }),
  };
  const geoRuedas = new Map<number, [THREE.BufferGeometry, THREE.BufferGeometry]>();
  function geoRueda(r: number) {
    let par = geoRuedas.get(r);
    if (!par) {
      par = [new THREE.CylinderGeometry(r, r, 0.25, 28).rotateX(Math.PI / 2), new THREE.CylinderGeometry(r * 0.64, r * 0.64, 0.03, 20).rotateX(Math.PI / 2)];
      geoRuedas.set(r, par);
    }
    return par;
  }
  function rueda(g: THREE.Group, d: DatosVehiculo, x: number, y: number, z: number, r: number, ancho = 0.25) {
    const [geoG, geoT] = geoRueda(r);
    const w = new THREE.Group();
    const goma = new THREE.Mesh(geoG, matGoma);
    goma.scale.z = ancho / 0.25;
    const tapa = new THREE.Mesh(geoT, matLlanta);
    tapa.position.z = z > 0 ? ancho / 2 : -ancho / 2;
    w.add(goma, tapa);
    w.position.set(x, y, z);
    goma.castShadow = true;
    g.add(w);
    d.ruedas.push(w);
  }

  function crearAuto(hex: string, tipo: Exclude<TipoVehiculo, "moto">) {
    const M = MODELOS[tipo] ?? MODELOS.sedan;
    const g = new THREE.Group();
    const d: DatosVehiculo = { ruedas: [], faros: [], propios: { geos: [], mats: [] }, enViaje: false };
    const propias = d.propios.geos;
    const cuerpo = new THREE.Mesh(M.cuerpo, pintura(hex));
    const cabina = new THREE.Mesh(M.cabina, matGlass);
    const techo = new THREE.Mesh(M.techo, pintura(hex));
    const bajo = new THREE.Mesh(new THREE.BoxGeometry(M.mitad * 2 - 0.5, 0.22, 1.6), matBajo);
    propias.push(bajo.geometry);
    bajo.position.y = M.alto0 - 0.04;
    for (const m of [cuerpo, cabina, techo, bajo]) {
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
    }
    const caja3 = (w: number, h: number, dd: number, x: number, y: number, z: number, mat: THREE.Material = pintura(hex)) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, dd), mat);
      propias.push(m.geometry);
      m.position.set(x, y, z);
      m.castShadow = true;
      g.add(m);
      return m;
    };
    if (tipo === "pickup") {
      // caja de carga abierta
      caja3(1.95, 0.3, 0.09, -1.6, 1.03, 0.82);
      caja3(1.95, 0.3, 0.09, -1.6, 1.03, -0.82);
      caja3(0.09, 0.3, 1.72, -2.58, 1.03, 0);
      caja3(1.9, 0.03, 1.55, -1.6, 0.92, 0, matCaja);
      // barra antivuelco detrás de la cabina
      caja3(0.06, 0.06, 1.5, -0.75, 1.42, 0, matBajo);
    }
    for (const x of M.ruedas) for (const z of [0.79, -0.79]) rueda(g, d, x, M.r, z, M.r);
    const frente = M.mitad - 0.05;
    const cola = -M.mitad;
    for (const z of [0.58, -0.58]) {
      const f = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.11, 0.36), matFaro.clone());
      f.position.set(frente, M.alto0 + 0.3, z);
      g.add(f);
      propias.push(f.geometry);
      const t = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 0.42), matStop.clone());
      t.position.set(cola, M.alto0 + 0.46, z);
      g.add(t);
      propias.push(t.geometry);
      d.propios.mats.push(f.material, t.material);
      caja3(0.16, 0.1, 0.14, tipo === "pickup" ? 1.15 : 0.78, M.alto0 + 0.68, z > 0 ? 0.97 : -0.97);
      d.faros.push(f);
    }
    const sombra = new THREE.Mesh(new THREE.PlaneGeometry(M.mitad * 2 + 0.6, 2.5), matSombra);
    propias.push(sombra.geometry);
    sombra.rotation.x = -Math.PI / 2;
    sombra.position.y = 0.02;
    g.add(sombra);
    datosDe.set(g, d);
    return g;
  }

  // Moto rutera estilo adventure: ruedas altas, tanque grande, parabrisas
  // alto y valijas laterales de aluminio con baúl.
  const matAlu = new THREE.MeshStandardMaterial({ color: 0x7d848a, metalness: 0.75, roughness: 0.4 });
  const matNegroMate = new THREE.MeshStandardMaterial({ color: 0x1c1d1f, roughness: 0.7 });
  const matParabrisas = new THREE.MeshPhysicalMaterial({ color: 0x9fb7c4, roughness: 0.05, metalness: 0.1, opacity: 0.45, transparent: true });
  function crearMoto(hex: string) {
    const g = new THREE.Group();
    const d: DatosVehiculo = { ruedas: [], faros: [], propios: { geos: [], mats: [] }, enViaje: false };
    const propias = d.propios.geos;
    const pieza = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rz = 0) => {
      const m = new THREE.Mesh(geo, mat);
      propias.push(geo);
      m.position.set(x, y, z);
      m.rotation.z = rz;
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
      return m;
    };
    rueda(g, d, 0.8, 0.44, 0.001, 0.44, 0.13);
    rueda(g, d, -0.74, 0.42, 0.001, 0.42, 0.17);
    // tanque y carenado (pintados)
    const tanque = extruir(perfil([[-0.25, 0.72], [0.5, 0.78], [0.66, 0.98, 0.45, 1.1], [-0.08, 1.06], [-0.26, 0.98, -0.25, 0.72]]), 0.36, 0.06, 0.06);
    pieza(tanque, pintura(hex), 0, 0, 0);
    const pico = extruir(perfil([[0.62, 0.86], [0.98, 0.9], [0.9, 1.05], [0.62, 1.05]]), 0.16, 0.03, 0.03);
    pieza(pico, pintura(hex), 0, 0, 0);
    pieza(new THREE.BoxGeometry(0.62, 0.36, 0.36), matNegroMate, 0.05, 0.5, 0); // motor
    pieza(new THREE.BoxGeometry(0.9, 0.12, 0.3), matNegroMate, -0.62, 1.0, 0, 0.06); // asiento
    pieza(new THREE.BoxGeometry(0.7, 0.06, 0.12), matNegroMate, -0.3, 0.62, 0, 0.35); // basculante
    for (const z of [0.09, -0.09]) pieza(new THREE.CylinderGeometry(0.03, 0.03, 0.85, 8), matAlu, 0.68, 0.8, z, 0.45); // horquilla
    const manubrio = pieza(new THREE.CylinderGeometry(0.022, 0.022, 0.86, 8), matNegroMate, 0.5, 1.2, 0);
    manubrio.rotation.x = Math.PI / 2;
    pieza(new THREE.BoxGeometry(0.03, 0.42, 0.36), matParabrisas, 0.7, 1.32, 0, -0.35); // parabrisas
    for (const z of [0.34, -0.34]) {
      // valijas con tapa negra
      pieza(new THREE.BoxGeometry(0.46, 0.3, 0.2), matAlu, -0.66, 0.7, z);
      pieza(new THREE.BoxGeometry(0.47, 0.05, 0.21), matNegroMate, -0.66, 0.87, z);
    }
    pieza(new THREE.BoxGeometry(0.38, 0.26, 0.38), matAlu, -1.02, 1.15, 0); // baúl
    pieza(new THREE.BoxGeometry(0.39, 0.05, 0.39), matNegroMate, -1.02, 1.3, 0);
    pieza(new THREE.BoxGeometry(0.42, 0.04, 0.16), pintura(hex), 0.86, 0.9, 0, -0.2); // guardabarros
    pieza(new THREE.CylinderGeometry(0.05, 0.05, 0.5, 10), matAlu, -0.5, 0.48, -0.2, Math.PI / 2 + 0.25); // escape
    const faro = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.1, 0.18), matFaro.clone());
    faro.position.set(0.97, 1.0, 0);
    g.add(faro);
    propias.push(faro.geometry);
    const stop = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.06, 0.16), matStop.clone());
    stop.position.set(-1.24, 1.12, 0);
    g.add(stop);
    propias.push(stop.geometry);
    d.faros.push(faro);
    d.propios.mats.push(faro.material, stop.material);
    const sombra = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 1.3), matSombra);
    propias.push(sombra.geometry);
    sombra.rotation.x = -Math.PI / 2;
    sombra.position.y = 0.02;
    g.add(sombra);
    datosDe.set(g, d);
    return g;
  }
  const crearVehiculo = (hex: string, tipo: TipoVehiculo) => (tipo === "moto" ? crearMoto(hex) : crearAuto(hex, tipo));
  function marcarVehiculo(g: THREE.Group, n: number) {
    g.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.userData.lugar = n;
    });
  }
  function quitarVehiculo(g: THREE.Group) {
    scene.remove(g);
    const d = datosDe.get(g);
    for (const geo of d?.propios.geos ?? []) geo.dispose();
    for (const mat of d?.propios.mats ?? []) mat.dispose();
  }
  const rumbo = (dx: number, dz: number) => Math.atan2(-dz, dx);
  function estacionar(st: EstadoLugar, v: VehiculoEscena) {
    const { l } = st;
    const g = crearVehiculo(colorDe(v.color).hex, v.tipo);
    const jit = (Math.random() - 0.5) * 0.14;
    g.position.set(l.x + jit, 0, l.z + (Math.random() - 0.5) * 0.18);
    // arriba de trompa contra la pared (o de culata, junto a la entrada); abajo de trompa
    g.rotation.y = (l.fila === "A" && !l.culata ? Math.PI / 2 : -Math.PI / 2) + (Math.random() - 0.5) * 0.04;
    marcarVehiculo(g, l.n);
    scene.add(g);
    st.g = g;
    st.v = v;
    return g;
  }

  // ================================================================ recorridos
  const viajes: Viaje[] = [];
  const V = (x: number, z: number) => new THREE.Vector3(x, 0, z);
  const camino = (...curvas: THREE.Curve<THREE.Vector3>[]) => {
    const p = new THREE.CurvePath<THREE.Vector3>();
    for (const c of curvas) p.add(c);
    return p;
  };
  // Un solo sentido: se entra por arriba a la izquierda, se recorre el
  // pasillo hacia la derecha y se sale por arriba a la derecha.
  function tramoEntrada(hastaX: number) {
    return camino(
      new THREE.LineCurve3(V(XI, -34), V(XI, -3.2)),
      new THREE.CubicBezierCurve3(V(XI, -3.2), V(XI, -0.6), V(XI + 1.4, 0), V(XI + 4.2, 0)),
      new THREE.LineCurve3(V(XI + 4.2, 0), V(hastaX, 0)),
    );
  }
  function tramoSalida(desdeX: number) {
    return camino(
      new THREE.LineCurve3(V(desdeX, 0), V(XS - 4.2, 0)),
      new THREE.CubicBezierCurve3(V(XS - 4.2, 0), V(XS - 1.4, 0), V(XS, -0.6), V(XS, -3.2)),
      new THREE.LineCurve3(V(XS, -3.2), V(XS, -34)),
    );
  }
  function caminoIngreso(l: LugarCochera): Tramo[] {
    const xs = l.x;
    if (l.culata) {
      // se pasa y entra marcha atrás
      const atras = camino(new THREE.CubicBezierCurve3(V(xs + 5.4, 0), V(xs + 1.8, 0), V(xs, -0.6), V(xs, -3.6)), new THREE.LineCurve3(V(xs, -3.6), V(xs, ZA)));
      return [
        { curva: tramoEntrada(xs + 5.4), reversa: false, vel: 6.5 },
        { curva: atras, reversa: true, vel: 2.6 },
      ];
    }
    const giro = xs - 4.6;
    const p = tramoEntrada(giro);
    if (l.fila === "A") {
      p.add(new THREE.CubicBezierCurve3(V(giro, 0), V(xs - 1.7, 0), V(xs, -0.5), V(xs, -3.6)));
      p.add(new THREE.LineCurve3(V(xs, -3.6), V(xs, ZA)));
    } else {
      p.add(new THREE.CubicBezierCurve3(V(giro, 0), V(xs - 1.7, 0), V(xs, 0.5), V(xs, 3.6)));
      p.add(new THREE.LineCurve3(V(xs, 3.6), V(xs, ZB)));
    }
    return [{ curva: p, reversa: false, vel: 6.5 }];
  }
  function caminosSalida(l: LugarCochera, desde: THREE.Vector3): Tramo[] {
    const xs = l.x;
    if (l.culata) {
      // estaba de culata: sale de trompa
      const p = camino(new THREE.LineCurve3(desde.clone(), V(xs, -3.6)), new THREE.CubicBezierCurve3(V(xs, -3.6), V(xs, -1.0), V(xs + 0.9, 0), V(xs + 3.8, 0)));
      return [
        { curva: p, reversa: false, vel: 3.2 },
        { curva: tramoSalida(xs + 3.8), reversa: false, vel: 7 },
      ];
    }
    const zBorde = l.fila === "A" ? -3.5 : 3.5;
    const atras = camino(
      new THREE.LineCurve3(desde.clone(), V(xs, zBorde)),
      new THREE.CubicBezierCurve3(V(xs, zBorde), V(xs, zBorde * 0.17), V(xs - 0.8, 0), V(xs - 3.6, 0)),
    );
    return [
      { curva: atras, reversa: true, vel: 2.6 },
      { curva: tramoSalida(xs - 3.6), reversa: false, vel: 7 },
    ];
  }
  function viajar(g: THREE.Group, tramos: Tramo[], alTerminar?: () => void, alTramo?: (i: number) => void) {
    viajes.push({ g, tramos, i: 0, s: 0, alTerminar, alTramo });
    const d = datosDe.get(g);
    if (d) {
      d.enViaje = true;
      for (const f of d.faros) f.material.emissiveIntensity = 2.2;
    }
  }
  function avanzarViajes(dt: number) {
    for (let n = viajes.length - 1; n >= 0; n--) {
      const v = viajes[n];
      const tr = v.tramos[v.i];
      const largo = tr.curva.getLength();
      // arranca y frena suave en cada tramo
      const u0 = v.s / largo;
      const factor = Math.min(1, 0.25 + Math.min(u0, 1 - u0) * (largo > 12 ? 6 : 3));
      const paso = tr.vel * dt * factor;
      v.s = Math.min(largo, v.s + paso);
      const u = v.s / largo;
      const p = tr.curva.getPointAt(u);
      const t = tr.curva.getTangentAt(u);
      v.g.position.set(p.x, 0, p.z);
      let r = rumbo(t.x, t.z);
      if (tr.reversa) r += Math.PI;
      v.g.rotation.y = r;
      const d = datosDe.get(v.g);
      for (const w of d?.ruedas ?? []) {
        w.children[0].rotation.z -= (tr.reversa ? -paso : paso) / 0.34;
        w.children[1].rotation.z = w.children[0].rotation.z;
      }
      if (v.s >= largo - 1e-4) {
        v.i += 1;
        v.s = 0;
        v.alTramo?.(v.i);
        if (v.i >= v.tramos.length) {
          viajes.splice(n, 1);
          if (d) {
            d.enViaje = false;
            for (const f of d.faros) f.material.emissiveIntensity = 0.4;
          }
          v.alTerminar?.();
        }
      }
    }
  }
  function avisarTransito() {
    op.alCambiarTransito([...estados.values()].filter((s) => s.entrando || s.saliendo).map((s) => s.l.n));
  }

  function ingresar(st: EstadoLugar, v: VehiculoEscena) {
    const g = crearVehiculo(colorDe(v.color).hex, v.tipo);
    marcarVehiculo(g, st.l.n);
    scene.add(g);
    st.v = v;
    st.g = g;
    st.entrando = true;
    const tramos = caminoIngreso(st.l);
    const p0 = tramos[0].curva.getPointAt(0);
    const t0 = tramos[0].curva.getTangentAt(0);
    g.position.copy(p0);
    g.rotation.y = rumbo(t0.x, t0.z);
    viajar(g, tramos, () => {
      if (st.g === g) {
        st.entrando = false;
        armarEtiquetas();
        avisarTransito();
      }
    });
  }
  function egresar(st: EstadoLugar) {
    const g = st.g;
    if (!g) {
      st.v = null;
      return;
    }
    // Si todavía estaba entrando, se corta ese viaje.
    const previo = viajes.findIndex((x) => x.g === g);
    if (previo >= 0) viajes.splice(previo, 1);
    st.entrando = false;
    st.saliendo = true;
    const tramos = caminosSalida(st.l, g.position.clone());
    viajar(
      g,
      tramos,
      () => quitarVehiculo(g),
      (i) => {
        // ya dejó el lugar: queda libre
        if (i === 1 && st.g === g) {
          st.v = null;
          st.g = null;
          st.saliendo = false;
          armarEtiquetas();
          avisarTransito();
        }
      },
    );
  }
  // Sacarlo sin recorrido (se movió de lugar, o cambió de tipo o color).
  function levantar(st: EstadoLugar) {
    if (st.g) {
      const i = viajes.findIndex((x) => x.g === st.g);
      if (i >= 0) viajes.splice(i, 1);
      quitarVehiculo(st.g);
    }
    st.g = null;
    st.v = null;
    st.entrando = false;
    st.saliendo = false;
  }

  // ================================================================ etiquetas (patente + hab)
  const etiquetas = new Map<number, HTMLDivElement>();
  let mostrarEtq = true;
  function etiquetaDe(n: number) {
    let el = etiquetas.get(n);
    if (!el) {
      el = document.createElement("div");
      el.className = "co-etq";
      el.addEventListener("click", () => op.alTocar(n, true));
      capa.appendChild(el);
      etiquetas.set(n, el);
    }
    return el;
  }
  function armarEtiquetas() {
    for (const [n, el] of etiquetas) {
      if (!estados.get(n)?.v) {
        el.remove();
        etiquetas.delete(n);
      }
    }
    for (const st of estados.values()) {
      const v = st.v;
      if (!v) continue;
      const el = etiquetaDe(st.l.n);
      el.classList.toggle("hoy", v.saleHoy);
      el.classList.toggle("vieja", esPatenteVieja(v.patente));
      el.replaceChildren();
      const b = document.createElement("b");
      b.textContent = v.patente;
      const s = document.createElement("span");
      s.textContent = `Hab ${v.hab}`;
      el.append(b, s);
      el.title = `${v.patente} · ${colorDe(v.color).nombre} · Hab ${v.hab}${v.saleHoy ? " · sale hoy" : ""}`;
    }
  }
  const tmp = new THREE.Vector3();
  const tmp2 = new THREE.Vector3();
  const hitos = (
    [
      ["Entrada", XI, 2.9, -9.2],
      ["Salida", XS, 2.9, -9.2],
      ["Ascensores", 0, 1.6, 6.4],
    ] as [string, number, number, number][]
  ).map(([txt, x, y, z]) => {
    const el = document.createElement("div");
    el.className = "co-hito";
    el.textContent = txt;
    capa.appendChild(el);
    return { el, p: new THREE.Vector3(x, y, z) };
  });
  let seleccion: number | null = null;
  let foco: number | null = null;
  function moverEtiquetas(r: DOMRect) {
    for (const h of hitos) {
      tmp.copy(h.p).project(camera);
      h.el.style.transform = `translate(${(tmp.x * 0.5 + 0.5) * r.width}px, ${(-tmp.y * 0.5 + 0.5) * r.height}px) translate(-50%, -100%)`;
    }
    tmp.set(0, 0, -3).project(camera);
    tmp2.set(W, 0, -3).project(camera);
    capa.classList.toggle("mini", Math.abs(tmp2.x - tmp.x) * 0.5 * r.width < 54);
    for (const [n, el] of etiquetas) {
      const st = estados.get(n);
      const g = st?.g;
      if (!st || !g || !st.v) {
        el.classList.add("oculta");
        continue;
      }
      // En la punta del lugar que da al pasillo, así no tapa los vehículos.
      tmp.set(g.position.x, 0.2, st.l.fila === "A" ? -3.05 : 3.05).project(camera);
      const x = (tmp.x * 0.5 + 0.5) * r.width;
      const y = (-tmp.y * 0.5 + 0.5) * r.height;
      el.style.transform = `translate(${x}px, ${y}px) translate(-50%, ${st.l.fila === "A" ? "-10%" : "-90%"})`;
      const visible = (mostrarEtq || n === seleccion) && tmp.z < 1 && !datosDe.get(g)?.enViaje;
      el.classList.toggle("oculta", !visible);
      el.classList.toggle("sel", n === seleccion);
      el.classList.toggle("atenuada", foco != null && n !== foco);
      el.style.zIndex = n === seleccion ? "3" : "1";
    }
  }

  // ================================================================ colores de las parcelas
  let hover: number | null = null;
  let resaltar = false;
  let osc = 0; // 0 = luz normal, 1 = cochera a oscuras con el reflector
  function pintarParcelas(t: number) {
    // Moviendo un vehículo: los libres laten para mostrar adónde puede ir.
    const latido = resaltar ? 0.16 + 0.16 * Math.sin(t * 5) ** 2 : 0;
    for (const st of estados.values()) {
      const ocupado = !!st.v && !st.saliendo;
      const c = st.entrando ? AMBAR : ocupado ? ROJO : VERDE;
      st.relleno.material.color.copy(c);
      const hoy = ocupado && !st.entrando && st.v?.saleHoy;
      const apagado = st.l.n === foco ? 1 : 1 - 0.78 * osc;
      st.relleno.material.opacity =
        ((ocupado ? 0.5 : 0.42) + (hover === st.l.n ? 0.18 : 0) + (ocupado ? 0 : latido)) * apagado + (st.l.n === foco ? 0.25 * osc : 0);
      st.borde.material.color.copy(hoy ? AMBAR : c).multiplyScalar(apagado);
    }
    const s = seleccion != null ? estados.get(seleccion) : undefined;
    selector.visible = !!s;
    if (s) {
      selector.position.x = s.l.x;
      selector.position.z = s.l.zc;
      selector.scale.x = s.l.ancho / W;
      selector.material.opacity = 0.55 + 0.4 * Math.sin(t * 4) ** 2;
      selector.scale.y = 1 + 0.06 * osc;
    }
  }

  // ================================================================ foco (buscar un vehículo)
  // Al encontrar un vehículo con la búsqueda (o tocando su gancho en el
  // tablero), la cochera se oscurece, un reflector ilumina el lugar, el borde
  // late con una onda que se abre y la cámara se acerca.
  const reflector = new THREE.SpotLight(0xfff3dc, 0, 34, 0.24, 0.5, 1.2);
  reflector.castShadow = true;
  reflector.shadow.mapSize.set(1024, 1024);
  reflector.shadow.bias = -0.0005;
  scene.add(reflector, reflector.target);
  const onda = new THREE.Mesh(marco(W + 0.05, D + 0.1, 0.12), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false }));
  onda.rotation.x = -Math.PI / 2;
  onda.position.y = 0.018;
  scene.add(onda);
  // Pintura del piso (líneas, números, flechas): se apaga con la luz.
  const pinturaPiso: { mat: THREE.MeshBasicMaterial; base: THREE.Color }[] = [];
  const parcelas = new Set<THREE.Object3D>([...estados.values()].flatMap((s) => [s.relleno, s.borde]));
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !(m.material instanceof THREE.MeshBasicMaterial) || m.material === matSombra) return;
    if (o === selector || o === onda || parcelas.has(o)) return;
    const mat = m.material;
    if (!pinturaPiso.some((p) => p.mat === mat)) pinturaPiso.push({ mat, base: mat.color.clone() });
  });

  let fondoBase = new THREE.Color(0xdadfe2);
  const fondo = new THREE.Color(0xdadfe2);
  scene.background = fondo;
  scene.fog = new THREE.Fog(fondo.clone(), 110, 200);
  function temaOscuro() {
    return document.documentElement.dataset.theme === "dark";
  }
  function aplicarTema() {
    const oscuro = temaOscuro();
    fondoBase = new THREE.Color(oscuro ? 0x0b0c0e : 0xdadfe2);
    fondo.copy(fondoBase);
    suelo.material.color.set(oscuro ? 0x15171a : 0x6c7075);
    hemiBase = oscuro ? 0.22 : 0.3;
    hemi.intensity = hemiBase;
  }

  function aplicarFoco(dt: number, t: number, r: DOMRect) {
    osc += ((foco != null ? 1 : 0) - osc) * Math.min(1, dt * 3.5);
    sol.intensity = 1.9 - 1.55 * osc;
    hemi.intensity = hemiBase * (1 - 0.8 * osc);
    fondo.copy(fondoBase).multiplyScalar(1 - 0.45 * osc);
    (scene.fog as THREE.Fog).color.copy(fondo);
    for (const p of pinturaPiso) p.mat.color.copy(p.base).multiplyScalar(1 - 0.72 * osc);
    const st = foco != null ? estados.get(foco) : undefined;
    if (st) {
      const g = st.g;
      const x = g ? g.position.x : st.l.x;
      const z = g ? g.position.z : st.l.z;
      reflector.position.set(x - 2, 15, z + 6);
      reflector.target.position.set(x, 0, z);
      onda.position.set(st.l.x, 0.018, st.l.zc);
      const fase = (t * 0.8) % 1;
      onda.scale.set((st.l.ancho / W) * (1 + fase * 0.45), 1 + fase * 0.3, 1);
      onda.material.opacity = 0.9 * (1 - fase) * osc;
    } else {
      onda.material.opacity = 0;
    }
    reflector.intensity = 4.2 * osc;
    vineta.style.opacity = String(osc);
    if (st) {
      tmp.set(st.l.x, 0.5, st.l.zc).project(camera);
      vineta.style.setProperty("--fx", `${(tmp.x * 0.5 + 0.5) * r.width}px`);
      vineta.style.setProperty("--fy", `${(-tmp.y * 0.5 + 0.5) * r.height}px`);
    }
  }

  // ================================================================ interacción
  const ray = new THREE.Raycaster();
  const puntero = new THREE.Vector2();
  let abajo: { x: number; y: number } | null = null;
  function lugarBajo(ev: PointerEvent): number | null {
    const r = renderer.domElement.getBoundingClientRect();
    puntero.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(puntero, camera);
    const objs = [...pickeables];
    for (const st of estados.values()) if (st.g) objs.push(st.g);
    const hit = ray.intersectObjects(objs, true)[0];
    const n = hit?.object.userData.lugar as number | undefined;
    return n ?? null;
  }
  const alMover = (ev: PointerEvent) => {
    hover = lugarBajo(ev);
    renderer.domElement.style.cursor = hover != null ? "pointer" : "grab";
  };
  const alBajar = (ev: PointerEvent) => {
    abajo = { x: ev.clientX, y: ev.clientY };
  };
  const alSoltar = (ev: PointerEvent) => {
    // Arrastrar es girar o correr la vista, no tocar.
    if (!abajo || Math.hypot(ev.clientX - abajo.x, ev.clientY - abajo.y) > 5) return;
    op.alTocar(lugarBajo(ev), false);
  };
  const alSalir = () => {
    hover = null;
  };
  renderer.domElement.addEventListener("pointermove", alMover);
  renderer.domElement.addEventListener("pointerdown", alBajar);
  renderer.domElement.addEventListener("pointerup", alSoltar);
  renderer.domElement.addEventListener("pointerleave", alSalir);

  function centrar() {
    distancia = distanciaQueEntra();
    const pol = THREE.MathUtils.degToRad(90 - angulo);
    camAnim = {
      desde: camera.position.clone(),
      hasta: new THREE.Vector3(0, Math.cos(pol), Math.sin(pol)).multiplyScalar(distancia).add(objetivo),
      tDesde: controls.target.clone(),
      tHasta: objetivo.clone(),
      t: 0,
    };
  }
  function acercarA(n: number) {
    const l = lugarDe(n);
    if (!l) return;
    const hacia = new THREE.Vector3(l.x * 0.55, 0, l.z * 0.35);
    const off = camera.position.clone().sub(controls.target);
    camAnim = { desde: camera.position.clone(), hasta: hacia.clone().add(off), tDesde: controls.target.clone(), tHasta: hacia, t: 0 };
  }

  // ficha flotante: al lado del vehículo elegido
  function moverFlota(r: DOMRect) {
    if (flota.hidden || seleccion == null) return;
    const st = estados.get(seleccion);
    if (!st) return;
    const g = st.g;
    tmp.set(g ? g.position.x : st.l.x, 1.0, g ? g.position.z : st.l.z).project(camera);
    const x = (tmp.x * 0.5 + 0.5) * r.width;
    const y = (-tmp.y * 0.5 + 0.5) * r.height;
    const w = flota.offsetWidth;
    const h = flota.offsetHeight;
    const derecha = x + 60 + w < r.width - 8;
    let left = derecha ? x + 60 : x - 60 - w;
    left = Math.max(8, Math.min(r.width - w - 8, left));
    const top = Math.max(8, Math.min(r.height - h - 8, y - 70));
    flota.classList.toggle("izq", !derecha);
    flota.style.transform = `translate(${left}px, ${top}px)`;
    flota.style.setProperty("--flecha", `${Math.max(16, Math.min(h - 24, y - top - 7))}px`);
  }

  // ================================================================ bucle
  function redimensionar() {
    const r = contenedor.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return;
    renderer.setSize(r.width, r.height, false);
    camera.aspect = r.width / r.height;
    camera.updateProjectionMatrix();
    if (!tocoCamara && !camAnim) {
      distancia = distanciaQueEntra();
      ponerAngulo(angulo, false);
    }
  }
  const ro = new ResizeObserver(redimensionar);
  ro.observe(contenedor);
  const mo = new MutationObserver(aplicarTema);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  const reloj = new THREE.Clock();
  let tiempo = 0;
  let raf = 0;
  function cuadro() {
    raf = requestAnimationFrame(cuadro);
    // Pestaña escondida: no se dibuja (el navegador ya frena el bucle).
    const dt = Math.min(0.05, reloj.getDelta());
    tiempo += dt;
    avanzarViajes(dt);
    // la barrera se abre cuando un vehículo está cerca del portón
    const cerca = (x: number) => viajes.some((v) => Math.hypot(v.g.position.x - x, v.g.position.z + 8.9) < 7.5);
    abreIn += ((cerca(XI) ? 1 : 0) - abreIn) * Math.min(1, dt * 4);
    abreOut += ((cerca(XS) ? 1 : 0) - abreOut) * Math.min(1, dt * 4);
    barreraIn.rotation.z = abreIn * Math.PI * 0.47;
    barreraOut.rotation.z = -abreOut * Math.PI * 0.47;
    if (camAnim) {
      camAnim.t = Math.min(1, camAnim.t + dt * 1.6);
      const k = camAnim.t * camAnim.t * (3 - 2 * camAnim.t);
      camera.position.lerpVectors(camAnim.desde, camAnim.hasta, k);
      if (camAnim.tHasta) controls.target.lerpVectors(camAnim.tDesde, camAnim.tHasta, k);
      if (camAnim.t >= 1) camAnim = null;
    }
    controls.update();
    const r = contenedor.getBoundingClientRect();
    aplicarFoco(dt, tiempo, r);
    pintarParcelas(tiempo);
    renderer.render(scene, camera);
    moverEtiquetas(r);
    moverFlota(r);
  }

  aplicarTema();
  redimensionar();
  ponerAngulo(45, false);
  raf = requestAnimationFrame(cuadro);

  // ================================================================ lo que usa React
  return {
    sincronizar(vehiculos, animar) {
      const nuevos = new Map(vehiculos.map((v) => [v.id, v]));
      // Los que ya estaban adentro (para no hacer entrar de nuevo al que
      // solo se corrió de lugar).
      const estaban = new Set<number>();
      for (const st of estados.values()) if (st.v && !st.saliendo) estaban.add(st.v.id);
      // 1) los que salieron, se movieron o cambiaron
      for (const st of estados.values()) {
        if (!st.v || st.saliendo) continue;
        const v = nuevos.get(st.v.id);
        if (!v) {
          if (animar) egresar(st);
          else levantar(st);
        } else if (v.lugar !== st.l.n) {
          levantar(st);
        } else if (v.tipo !== st.v.tipo || v.color !== st.v.color) {
          const entrando = st.entrando;
          levantar(st);
          if (entrando) ingresar(st, v);
          else estacionar(st, v);
        } else {
          st.v = v;
        }
      }
      // 2) los que entraron o llegaron de otro lugar
      for (const v of vehiculos) {
        const st = estados.get(v.lugar);
        if (!st || (st.v?.id === v.id && !st.saliendo)) continue;
        // El que estaba saliendo de ese lugar termina de irse de golpe.
        if (st.g) levantar(st);
        if (animar && !estaban.has(v.id)) ingresar(st, v);
        else estacionar(st, v);
      }
      armarEtiquetas();
      avisarTransito();
    },
    elegir(n) {
      seleccion = n;
    },
    enfocar(n, volverCamara = true) {
      const st = n != null ? estados.get(n) : undefined;
      if (!st || !st.v) {
        const habia = foco != null;
        foco = null;
        if (habia && volverCamara) centrar();
        return;
      }
      foco = n;
      seleccion = n;
      // la cámara se acerca al lugar, con el mismo ángulo
      const dir = camera.position.clone().sub(controls.target).normalize();
      const hacia = new THREE.Vector3(st.l.x, 0, st.l.zc * 0.72);
      camAnim = { desde: camera.position.clone(), hasta: hacia.clone().add(dir.multiplyScalar(27)), tDesde: controls.target.clone(), tHasta: hacia, t: 0 };
    },
    acercarA,
    ponerAngulo(grados) {
      distancia = camera.position.distanceTo(controls.target);
      ponerAngulo(grados, true);
    },
    centrar,
    mostrarEtiquetas(si) {
      mostrarEtq = si;
    },
    resaltarLibres(si) {
      resaltar = si;
    },
    destruir() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      mo.disconnect();
      renderer.domElement.removeEventListener("pointermove", alMover);
      renderer.domElement.removeEventListener("pointerdown", alBajar);
      renderer.domElement.removeEventListener("pointerup", alSoltar);
      renderer.domElement.removeEventListener("pointerleave", alSalir);
      controls.dispose();
      for (const el of etiquetas.values()) el.remove();
      for (const h of hitos) h.el.remove();
      const geos = new Set<THREE.BufferGeometry>();
      const mats = new Set<THREE.Material>();
      const texs = new Set<THREE.Texture>();
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        geos.add(m.geometry);
        for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
          mats.add(mat);
          const map = (mat as THREE.MeshStandardMaterial).map;
          if (map) texs.add(map);
        }
      });
      for (const M of Object.values(MODELOS)) for (const g of [M.cuerpo, M.cabina, M.techo]) geos.add(g);
      for (const par of geoRuedas.values()) for (const g of par) geos.add(g);
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
      for (const t of texs) t.dispose();
      entorno.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}
