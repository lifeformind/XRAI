import * as THREE from 'three';
import { initXRExperience } from './xr-experience.js';

// ==========================================================================
// 1. CONFIGURATION STATE
// ==========================================================================
const configState = {
  shape: 'box',
  color: '#8a2be2',
  scale: 0.20,
  metallic: 0.9,
  roughness: 0.1
};

// Expose configState getter for the WebXR immersive experience
export function getActiveConfig() {
  return { ...configState };
}

// ==========================================================================
// 2. 2D LIVE PREVIEW THREE.JS INSTANCE
// ==========================================================================
let previewScene, previewCamera, previewRenderer, previewMesh;
const canvasContainer = document.querySelector('.canvas-container');
const canvas = document.getElementById('preview-canvas');

function init2DPreview() {
  // Scene
  previewScene = new THREE.Scene();

  // Camera
  const width = canvasContainer.clientWidth;
  const height = canvasContainer.clientHeight;
  previewCamera = new THREE.PerspectiveCamera(45, width / height, 0.1, 10);
  previewCamera.position.set(0, 0.6, 1.5);
  previewCamera.lookAt(0, 0, 0);

  // Renderer
  previewRenderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  previewRenderer.setSize(width, height);
  previewRenderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

  // Expose for WebXR immersive session
  window.__previewRenderer = previewRenderer;
  window.__previewScene = previewScene;

  // Lights
  const ambientLight = new THREE.AmbientLight(0xffffff, 0.4);
  previewScene.add(ambientLight);

  const dirLight1 = new THREE.DirectionalLight(0x00f0ff, 1.5); // Cyan light from top-left
  dirLight1.position.set(-2, 3, 2);
  previewScene.add(dirLight1);

  const dirLight2 = new THREE.DirectionalLight(0x8a2be2, 1.5); // Purple light from bottom-right
  dirLight2.position.set(2, -2, -2);
  previewScene.add(dirLight2);

  const frontLight = new THREE.DirectionalLight(0xffffff, 0.8); // White fill light
  frontLight.position.set(0, 1, 3);
  previewScene.add(frontLight);

  // Grid/Base Helper
  const gridHelper = new THREE.GridHelper(2, 20, 0x8a2be2, 0x221a3a);
  gridHelper.position.y = -0.3;
  gridHelper.material.opacity = 0.25;
  gridHelper.material.transparent = true;
  previewScene.add(gridHelper);

  // Expose grid helper for WebXR immersive session
  window.__previewGridHelper = gridHelper;

  // Create Initial Preview Object
  updatePreviewObject();

  // Resize Handler
  window.addEventListener('resize', onResize);

  // Animation Loop
  animatePreview();
}

function onResize() {
  const width = canvasContainer.clientWidth;
  const height = canvasContainer.clientHeight;

  previewCamera.aspect = width / height;
  previewCamera.updateProjectionMatrix();

  previewRenderer.setSize(width, height);
}

// Generate geometry based on state
function getGeometry(shape, scale) {
  switch (shape) {
    case 'sphere':
      return new THREE.SphereGeometry(scale * 0.5, 32, 32);
    case 'cylinder':
      return new THREE.CylinderGeometry(scale * 0.4, scale * 0.4, scale * 0.8, 32);
    case 'torus':
      return new THREE.TorusGeometry(scale * 0.35, scale * 0.12, 16, 64);
    case 'cone':
      return new THREE.ConeGeometry(scale * 0.4, scale * 0.8, 32);
    case 'box':
    default:
      return new THREE.BoxGeometry(scale, scale, scale);
  }
}

// Update mesh in 2D preview
function updatePreviewObject() {
  if (previewMesh) {
    previewScene.remove(previewMesh);
    previewMesh.geometry.dispose();
    if (Array.isArray(previewMesh.material)) {
      previewMesh.material.forEach(m => m.dispose());
    } else {
      previewMesh.material.dispose();
    }
  }

  const geometry = getGeometry(configState.shape, configState.scale);
  const material = new THREE.MeshStandardMaterial({
    color: new THREE.Color(configState.color),
    metalness: configState.metallic,
    roughness: configState.roughness,
    envMapIntensity: 1.0
  });

  previewMesh = new THREE.Mesh(geometry, material);
  previewMesh.position.y = 0.1; // Float slightly above the grid
  previewScene.add(previewMesh);
  
  // Expose for WebXR immersive session visibility toggles
  window.__previewMesh = previewMesh;
}

// Animation loop
function animatePreview() {
  requestAnimationFrame(animatePreview);

  if (previewMesh) {
    previewMesh.rotation.y += 0.01;
    previewMesh.rotation.x += 0.005;
    
    // Gentle floating animation
    previewMesh.position.y = 0.05 + Math.sin(Date.now() * 0.002) * 0.04;
  }

  previewRenderer.render(previewScene, previewCamera);
}

// ==========================================================================
// 3. UI DASHBOARD INTERACTIVE HANDLERS
// ==========================================================================
function setupUIHandlers() {
  // local IP text update
  const localIpElement = document.getElementById('local-ip-address');
  if (localIpElement) {
    const host = window.location.hostname;
    localIpElement.textContent = `https://${host}:5173`;
  }

  // 1. Shape Selection
  const shapeButtons = document.querySelectorAll('.shape-btn');
  shapeButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      shapeButtons.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      
      configState.shape = btn.dataset.shape;
      updatePreviewObject();
    });
  });

  // 2. Color Selection: Presets
  const colorDots = document.querySelectorAll('.color-dot');
  const customColorInput = document.getElementById('color-picker');
  const colorHexVal = document.getElementById('color-hex-val');

  colorDots.forEach(dot => {
    dot.addEventListener('click', () => {
      colorDots.forEach(d => d.classList.remove('active'));
      dot.classList.add('active');
      
      const newColor = dot.dataset.color;
      configState.color = newColor;
      customColorInput.value = newColor;
      colorHexVal.textContent = newColor.toUpperCase();
      
      updatePreviewObject();
    });
  });

  // 3. Color Selection: Custom Input
  customColorInput.addEventListener('input', (e) => {
    colorDots.forEach(d => d.classList.remove('active'));
    
    const newColor = e.target.value;
    configState.color = newColor;
    colorHexVal.textContent = newColor.toUpperCase();
    
    updatePreviewObject();
  });

  // 4. Sliders: Scale, Metallic, Roughness
  const scaleSlider = document.getElementById('scale-slider');
  const scaleVal = document.getElementById('scale-val');
  scaleSlider.addEventListener('input', (e) => {
    const val = parseFloat(e.target.value);
    configState.scale = val;
    scaleVal.textContent = `${val.toFixed(2)}m`;
    updatePreviewObject();
  });

  const metallicSlider = document.getElementById('metallic-slider');
  const metallicVal = document.getElementById('metallic-val');
  metallicSlider.addEventListener('input', (e) => {
    const val = parseFloat(e.target.value);
    configState.metallic = val;
    metallicVal.textContent = val.toFixed(1);
    updatePreviewObject();
  });

  const roughnessSlider = document.getElementById('roughness-slider');
  const roughnessVal = document.getElementById('roughness-val');
  roughnessSlider.addEventListener('input', (e) => {
    const val = parseFloat(e.target.value);
    configState.roughness = val;
    roughnessVal.textContent = val.toFixed(1);
    updatePreviewObject();
  });
}

// ==========================================================================
// 4. WEBXR PASSTHROUGH CAPABILITY SYSTEM CHECK
// ==========================================================================
async function checkWebXRSupport() {
  const xrStatusPanel = document.getElementById('xr-status-panel');
  const xrStatusMessage = document.getElementById('xr-status-message');
  const enterArBtn = document.getElementById('btn-enter-ar');

  if (!navigator.xr) {
    xrStatusPanel.className = 'status-alert warning';
    xrStatusMessage.textContent = 'WebXR is NOT supported on this browser. Use Chrome/Edge with Immersive Web Emulator, or Oculus Browser on Quest 3.';
    enterArBtn.disabled = true;
    return;
  }

  try {
    const isSupported = await navigator.xr.isSessionSupported('immersive-ar');
    if (isSupported) {
      xrStatusPanel.className = 'status-alert success';
      xrStatusMessage.innerHTML = '<strong>WebXR Ready!</strong> Compatible AR device detected. Ready to enter spatial editing.';
      enterArBtn.disabled = false;
      
      // Initialize WebXR core experience links
      initXRExperience(enterArBtn, getActiveConfig);
    } else {
      xrStatusPanel.className = 'status-alert warning';
      xrStatusMessage.textContent = 'Immersive AR (passthrough) session is not supported by your system or browser config.';
      enterArBtn.disabled = true;
    }
  } catch (error) {
    console.error('Error checking WebXR support:', error);
    xrStatusPanel.className = 'status-alert warning';
    xrStatusMessage.textContent = 'Failed to verify WebXR support. Ensure you are visiting via HTTPS.';
    enterArBtn.disabled = true;
  }
}

// ==========================================================================
// 5. APPLICATION INITIALIZATION ENTRYPOINT
// ==========================================================================
window.addEventListener('DOMContentLoaded', () => {
  init2DPreview();
  setupUIHandlers();
  checkWebXRSupport();
});
