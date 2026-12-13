import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { ChevronDown, ChevronUp, Zap } from "lucide-react";
import type { ClusterNodeTelemetry } from "../types/analytics";
import {
  createArchitecturalGridTexture,
  createCentralLakehouseHub,
  createComputeRack,
  createContactShadowTexture,
  type CoreHubAssembly,
  type RackAssembly,
} from "../three/clusterSceneBuilders";
import { callFastTriage } from "../lib/apiClient";
import { MarkdownView } from "./MarkdownView";

interface ClusterTopology3DViewProps {
  nodes: ClusterNodeTelemetry[];
  liveThroughputMeps: number;
  isStreaming: boolean;
}

type CameraPresetId = "overview" | "core" | "east" | "top";

const CAMERA_PRESETS: Record<
  CameraPresetId,
  { label: string; pos: [number, number, number]; target: [number, number, number] }
> = {
  overview: { label: "Overview", pos: [14.5, 10.5, 15.5], target: [0, 1.8, 0] },
  core: { label: "Lakehouse Core", pos: [5.4, 4.8, 6.2], target: [0, 2.2, 0] },
  east: { label: "Ingress Wing", pos: [12.5, 4.4, 5.0], target: [7.6, 1.5, 0] },
  top: { label: "Top-Down Map", pos: [0.1, 21.0, 5.5], target: [0, 0.5, 0] },
};

// Module-scope reusable scratch objects (zero GC in animation loop)
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _color = new THREE.Color();
const _targetPos = new THREE.Vector3();
const _targetLook = new THREE.Vector3();

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2");
    if (!gl) return true;
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export const ClusterTopology3DView: React.FC<ClusterTopology3DViewProps> = ({
  nodes,
  liveThroughputMeps,
  isStreaming,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [dockExpanded, setDockExpanded] = useState(true);
  const [activePreset, setActivePreset] = useState<CameraPresetId>("overview");
  const [exploded, setExploded] = useState<number>(0);
  const [speedMult, setSpeedMult] = useState<number>(1);
  const [selectedNodeId, setSelectedNodeId] = useState<string>("core-hub");
  const [webglError, setWebglError] = useState<string | null>(null);

  // Fast Gemini triage for selected 3D node
  const [triageLoading, setTriageLoading] = useState(false);
  const [triageResult, setTriageResult] = useState<{
    nodeName: string;
    text: string;
    model: string;
    latencyMs: number;
  } | null>(null);

  // Mutable refs for zero-teardown React -> Three.js synchronization
  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;
  const throughputRef = useRef(liveThroughputMeps);
  throughputRef.current = liveThroughputMeps;
  const streamingRef = useRef(isStreaming);
  streamingRef.current = isStreaming;
  const explodedTargetRef = useRef(exploded);
  explodedTargetRef.current = exploded;
  const speedMultRef = useRef(speedMult);
  speedMultRef.current = speedMult;
  const cameraGoalRef = useRef<{
    pos: [number, number, number];
    target: [number, number, number];
  } | null>(null);

  const selectedNode = nodes.find((n) => n.id === selectedNodeId);

  // Keyboard shortcut 'H' to collapse/expand bottom HUD
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key.toLowerCase() === "h" &&
        document.activeElement?.tagName !== "INPUT" &&
        document.activeElement?.tagName !== "TEXTAREA"
      ) {
        setDockExpanded((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Main Three.js WebGL lifecycle
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: "high-performance",
      });
    } catch {
      setWebglError("WebGL2 rendering is unavailable in this browser context.");
      return;
    }

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    container.appendChild(renderer.domElement);

    const onContextLost = (ev: Event) => {
      ev.preventDefault();
      setWebglError("WebGL context paused. Reload or resize to restore.");
    };
    const onContextRestored = () => setWebglError(null);
    renderer.domElement.addEventListener("webglcontextlost", onContextLost);
    renderer.domElement.addEventListener("webglcontextrestored", onContextRestored);

    // Scene & Studio Atmosphere
    const scene = new THREE.Scene();
    const bgHex = 0x0b1120;
    scene.background = new THREE.Color(bgHex);
    scene.fog = new THREE.FogExp2(bgHex, 0.022);

    // Procedural Studio RoomEnvironment
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmrem.dispose();

    // Camera & Damped OrbitControls
    const camera = new THREE.PerspectiveCamera(44, width / height, 0.2, 140);
    camera.position.set(...CAMERA_PRESETS.overview.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...CAMERA_PRESETS.overview.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minDistance = 4.2;
    controls.maxDistance = 32;
    controls.maxPolarAngle = Math.PI * 0.47;
    controls.update();

    const cancelPreset = () => {
      cameraGoalRef.current = null;
    };
    controls.addEventListener("start", cancelPreset);

    // 3-Point Warm/Cool Studio Lighting Rig
    const hemiLight = new THREE.HemisphereLight(0xc7dcff, 0x1e293b, 0.85);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff4e6, 2.2);
    keyLight.position.set(14, 22, 12);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 55;
    const d = 16;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 1.15);
    rimLight.position.set(-14, 12, -14);
    scene.add(rimLight);

    // Architectural Precision Floor Plane
    const gridTexture = createArchitecturalGridTexture(renderer.capabilities.getMaxAnisotropy());
    const floorMat = new THREE.MeshStandardMaterial({
      map: gridTexture,
      roughness: 0.68,
      metalness: 0.22,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    const floor = new THREE.Mesh(new THREE.CircleGeometry(46, 64), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = !isSoftwareGl;
    scene.add(floor);

    // Concentric Ring Guide Inlay (slightly offset on Y to prevent Z-fighting)
    const ringGuide = new THREE.Mesh(
      new THREE.RingGeometry(8.45, 8.75, 64),
      new THREE.MeshBasicMaterial({
        color: 0x1e3a8a,
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    ringGuide.rotation.x = -Math.PI / 2;
    ringGuide.position.y = 0.03;
    scene.add(ringGuide);

    // Build Composite Hero Models
    const shadowTex = createContactShadowTexture();
    const coreHub: CoreHubAssembly = createCentralLakehouseHub(isSoftwareGl, shadowTex);
    scene.add(coreHub.group);

    const initialNodes = nodesRef.current;
    const racks: RackAssembly[] = [];
    const fiberCurves: THREE.CatmullRomCurve3[] = [];
    const clickTargets: THREE.Object3D[] = [coreHub.proxyMesh];

    const tubeMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.35,
      metalness: 0.78,
    });

    initialNodes.forEach((node, idx) => {
      const rack = createComputeRack(node, idx, initialNodes.length, isSoftwareGl, shadowTex);
      scene.add(rack.group);
      racks.push(rack);
      clickTargets.push(rack.proxyMesh);

      // Curved fiber data conduit from rack to hub
      const mid = rack.anchorPoint.clone().multiplyScalar(0.5);
      mid.y = 2.6 + (idx % 2) * 0.55;
      const hubAnchor = new THREE.Vector3(
        Math.cos(rack.angle) * 1.72,
        1.65 + (idx % 3) * 0.52,
        Math.sin(rack.angle) * 1.72
      );
      const curve = new THREE.CatmullRomCurve3([rack.anchorPoint, mid, hubAnchor]);
      fiberCurves.push(curve);

      const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 28, 0.048, 8, false), tubeMat);
      scene.add(tube);
    });

    // Instanced Streaming Event Packets (320 particles flowing along fiber curves)
    const PACKETS_PER_LINK = 40;
    const totalPackets = fiberCurves.length * PACKETS_PER_LINK;
    const packetGeo = new THREE.OctahedronGeometry(0.11, 0);
    const packetMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0x2563eb,
      emissiveIntensity: 0.75,
      roughness: 0.2,
      metalness: 0.4,
    });
    const packetsMesh = new THREE.InstancedMesh(packetGeo, packetMat, totalPackets);
    packetsMesh.frustumCulled = false;

    const packetPhases = new Float32Array(totalPackets);
    const packetSpeeds = new Float32Array(totalPackets);
    const packetLinkIndex = new Uint16Array(totalPackets);

    for (let i = 0; i < totalPackets; i++) {
      packetLinkIndex[i] = Math.floor(i / PACKETS_PER_LINK);
      packetPhases[i] = (i % PACKETS_PER_LINK) / PACKETS_PER_LINK;
      packetSpeeds[i] = 0.24 + ((i * 17) % 10) * 0.018;
      _color.setHex(i % 9 === 0 ? 0x38bdf8 : 0x3b82f6);
      packetsMesh.setColorAt(i, _color);
    }
    if (packetsMesh.instanceColor) packetsMesh.instanceColor.needsUpdate = true;
    scene.add(packetsMesh);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Raycasting for node selection on Layer 1
    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const onPointerDown = (ev: PointerEvent) => {
      downX = ev.clientX;
      downY = ev.clientY;
    };

    const onPointerUp = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - downX, ev.clientY - downY) > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickTargets, false);
      if (hits.length > 0) {
        const hitId = String(hits[0].object.userData.nodeId || "core-hub");
        setSelectedNodeId(hitId);
      }
    };
    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointerup", onPointerUp);

    // Resize Observer
    const resizeObserver = new ResizeObserver(() => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w <= 0 || h <= 0) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    // Animation Loop with Software WebGL Fence Pacing
    let frameId = 0;
    let disposed = false;
    let currentExploded = 0;
    let lastTime = performance.now();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick() {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.08, (now - lastTime) / 1000);
      lastTime = now;

      // Smoothly damp Exploded View separation
      currentExploded = THREE.MathUtils.damp(currentExploded, explodedTargetRef.current, 6, dt);

      // Animate Core Hub collector rings & top cap
      coreHub.rings.forEach((ring, idx) => {
        ring.rotation.z += dt * (0.28 + idx * 0.12) * speedMultRef.current;
        ring.position.y = (ring.userData.baseY as number) + currentExploded * (0.45 * (idx + 1));
      });
      coreHub.topCap.position.y =
        (coreHub.topCap.userData.baseY as number) + currentExploded * 1.45;

      // Sync live node statuses and rack blade tray exploded view
      const liveNodes = nodesRef.current;
      for (let i = 0; i < racks.length; i++) {
        const rack = racks[i];
        const live = liveNodes[i];
        if (live) {
          const hex =
            live.status === "Degraded"
              ? 0xdc2626
              : live.status === "Elevated"
                ? 0xd97706
                : 0x3b82f6;
          rack.statusBarMat.color.setHex(hex);
          rack.statusBarMat.emissive.setHex(hex);
        }
        for (let b = 0; b < rack.blades.length; b++) {
          const blade = rack.blades[b];
          const baseZ = blade.userData.baseZ as number;
          blade.position.z = baseZ + currentExploded * (0.35 + b * 0.18);
        }
      }

      // Advance instanced event packets along curved conduits
      const activeRate = streamingRef.current
        ? (0.6 + throughputRef.current * 0.35) * speedMultRef.current
        : 0.06;

      for (let i = 0; i < totalPackets; i++) {
        const linkIdx = packetLinkIndex[i];
        packetPhases[i] = (packetPhases[i] + dt * packetSpeeds[i] * activeRate) % 1;
        const t = packetPhases[i];
        fiberCurves[linkIdx].getPointAt(t, _pos);
        const pulseScale = 0.72 + Math.sin(t * Math.PI) * 0.55;
        _scale.setScalar(pulseScale);
        _quat.identity();
        _mat4.compose(_pos, _quat, _scale);
        packetsMesh.setMatrixAt(i, _mat4);

        const nodeStatus = liveNodes[linkIdx]?.status;
        if (nodeStatus === "Degraded") _color.setHex(0xef4444);
        else if (nodeStatus === "Elevated") _color.setHex(0xf59e0b);
        else _color.setHex(i % 4 === 0 ? 0x38bdf8 : 0x3b82f6);
        packetsMesh.setColorAt(i, _color);
      }
      packetsMesh.instanceMatrix.needsUpdate = true;
      if (packetsMesh.instanceColor) packetsMesh.instanceColor.needsUpdate = true;

      // Smoothly damp camera preset transitions
      if (cameraGoalRef.current) {
        _targetPos.set(...cameraGoalRef.current.pos);
        _targetLook.set(...cameraGoalRef.current.target);
        const alpha = 1 - Math.exp(-5.5 * dt);
        camera.position.lerp(_targetPos, alpha);
        controls.target.lerp(_targetLook, alpha);
        if (
          camera.position.distanceTo(_targetPos) < 0.08 &&
          controls.target.distanceTo(_targetLook) < 0.08
        ) {
          cameraGoalRef.current = null;
        }
      }

      controls.update();
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener("start", cancelPreset);
      controls.dispose();
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      renderer.domElement.removeEventListener("webglcontextlost", onContextLost);
      renderer.domElement.removeEventListener("webglcontextrestored", onContextRestored);

      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          mesh.geometry.dispose();
          if (Array.isArray(mesh.material)) {
            mesh.material.forEach((m) => m.dispose());
          } else {
            mesh.material.dispose();
          }
        }
      });
      gridTexture.dispose();
      shadowTex.dispose();
      envTarget.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  function selectCameraPreset(id: CameraPresetId) {
    setActivePreset(id);
    cameraGoalRef.current = {
      pos: CAMERA_PRESETS[id].pos,
      target: CAMERA_PRESETS[id].target,
    };
  }

  async function handleTriageSelectedNode() {
    setTriageLoading(true);
    try {
      const targetName = selectedNode ? selectedNode.name : "Central Lakehouse Aggregator Hub";
      const payload = selectedNode
        ? selectedNode
        : {
            role: "Central Lakehouse Hub",
            aggregateThroughputMeps: liveThroughputMeps,
            connectedNodes: nodes.length,
            elevatedNodes: nodes.filter((n) => n.status !== "Nominal").map((n) => n.name),
          };
      const res = await callFastTriage(`3D Cluster Node Inspection: ${targetName}`, payload);
      setTriageResult({
        nodeName: targetName,
        text: res.text,
        model: res.model,
        latencyMs: res.latencyMs,
      });
    } catch (err) {
      setTriageResult({
        nodeName: "Diagnostic Error",
        text: err instanceof Error ? err.message : "Unable to run node diagnostic.",
        model: "gemini-3.5-flash-lite",
        latencyMs: 0,
      });
    } finally {
      setTriageLoading(false);
    }
  }

  return (
    <div className="relative w-full h-[calc(100vh-56px)] bg-slate-950 overflow-hidden select-none">
      {/* Dedicated isolated WebGL canvas mount */}
      <div ref={mountRef} className="absolute inset-0" />

      {webglError && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-950 text-slate-300 text-sm p-6">
          <div className="max-w-md text-center space-y-2 border border-slate-800 bg-slate-900 p-6 rounded-xl">
            <div className="font-semibold text-white">3D Topology Viewport Notice</div>
            <p className="text-xs text-slate-400">{webglError}</p>
          </div>
        </div>
      )}

      {/* Minimal Top-Left Static Spec Header (solid rgba surface, no backdrop-filter over WebGL) */}
      <div className="pointer-events-none absolute top-4 left-4 z-10 px-4 py-2.5 rounded-lg bg-slate-950/90 border border-slate-800 text-slate-100">
        <div className="text-sm font-display font-semibold tracking-tight">
          3D Enterprise Cluster Topology
        </div>
        <div className="text-[11px] font-mono tabular-nums text-slate-400 mt-0.5">
          {liveThroughputMeps.toFixed(2)}M events/sec · {nodes.length} compute racks · Click any rack to inspect
        </div>
      </div>

      {/* Expandable Fast-Triage Drawer (anchored directly above bottom dock only when active) */}
      {triageResult && (
        <div className="absolute bottom-32 left-1/2 -translate-x-1/2 z-20 w-[min(640px,92vw)] rounded-xl bg-slate-950/95 border border-slate-700 p-4 text-slate-100 shadow-2xl">
          <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-800">
            <div>
              <div className="text-xs font-semibold text-white">
                Low-Latency Node Triage — {triageResult.nodeName}
              </div>
              <div className="text-[11px] font-mono text-slate-400">
                {triageResult.model} · {triageResult.latencyMs} ms
              </div>
            </div>
            <button
              onClick={() => setTriageResult(null)}
              className="text-xs text-slate-400 hover:text-white cursor-pointer"
            >
              Close
            </button>
          </div>
          <div className="max-h-44 overflow-y-auto text-slate-200">
            <MarkdownView content={triageResult.text} compact />
          </div>
        </div>
      )}

      {/* Collapsible Unified Bottom Control Dock */}
      <div
        className={`absolute left-1/2 -translate-x-1/2 z-20 w-[min(920px,94vw)] transition-transform duration-300 ease-out ${
          dockExpanded ? "bottom-5 translate-y-0" : "bottom-5 translate-y-[calc(100%-30px)]"
        }`}
      >
        <div className="flex justify-center">
          <button
            onClick={() => setDockExpanded((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3 py-1 text-[11px] font-medium rounded-t-lg bg-slate-900/95 border border-b-0 border-slate-700 text-slate-300 hover:text-white cursor-pointer"
          >
            {dockExpanded ? (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                Hide Controls (H)
              </>
            ) : (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                Show Controls (H)
              </>
            )}
          </button>
        </div>

        <div className="rounded-xl bg-slate-950/94 border border-slate-800 px-4 py-3 text-slate-200 shadow-2xl">
          <div className="flex flex-wrap items-center justify-between gap-4">
            {/* Camera Preset Segmented Control */}
            <div className="flex items-center gap-1 p-0.5 bg-slate-900 border border-slate-800 rounded-lg">
              {(Object.keys(CAMERA_PRESETS) as CameraPresetId[]).map((preset) => (
                <button
                  key={preset}
                  onClick={() => selectCameraPreset(preset)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    activePreset === preset
                      ? "bg-blue-600 text-white"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  {CAMERA_PRESETS[preset].label}
                </button>
              ))}
            </div>

            {/* Exploded View Slider */}
            <div className="flex items-center gap-2 text-[11px] text-slate-300">
              <label htmlFor="exploded-slider" className="whitespace-nowrap text-slate-400">
                Exploded
              </label>
              <input
                id="exploded-slider"
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={exploded}
                onChange={(e) => setExploded(parseFloat(e.target.value))}
                className="w-20 accent-blue-500 cursor-pointer"
              />
              <span className="font-mono tabular-nums w-8">{Math.round(exploded * 100)}%</span>
            </div>

            {/* Stream Velocity Selector */}
            <div className="flex items-center gap-1 p-0.5 bg-slate-900 border border-slate-800 rounded-lg">
              {[0.5, 1, 2].map((mult) => (
                <button
                  key={mult}
                  onClick={() => setSpeedMult(mult)}
                  className={`px-2 py-1 text-[11px] font-mono rounded-md cursor-pointer ${
                    speedMult === mult ? "bg-slate-700 text-white" : "text-slate-400 hover:text-white"
                  }`}
                >
                  {mult}x
                </button>
              ))}
            </div>

            {/* Selected Node Readout + Fast Gemini Triage */}
            <div className="flex items-center gap-3 ml-auto">
              <div className="text-right">
                <div className="text-xs font-medium text-white truncate max-w-[165px]">
                  {selectedNode ? selectedNode.name : "Central Lakehouse Hub"}
                </div>
                <div className="text-[11px] font-mono tabular-nums text-slate-400">
                  {selectedNode
                    ? `${Math.round(selectedNode.throughputEps / 1000)}K eps · CPU ${selectedNode.cpuPct.toFixed(0)}% · ${selectedNode.status}`
                    : `${liveThroughputMeps.toFixed(2)}M eps aggregate`}
                </div>
              </div>
              <button
                onClick={handleTriageSelectedNode}
                disabled={triageLoading}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Zap className="w-3.5 h-3.5" />
                {triageLoading ? "Triaging..." : "Inspect AI"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
