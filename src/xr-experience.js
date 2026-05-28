import * as THREE from 'three';

// State variables for VR/AR session
let xrSession = null;
let hitTestSource = null;
let hitTestSourceRequested = false;
let currentFrame = null; // Stored each frame to avoid undefined getFrame() inside events

// Collection of placed anchored meshes and active anchors
const anchoredMeshes = [];

// VR-Specific active selections (defaults taken from 2D panel, can be changed via VR menu)
let vrActiveShape = null;
let vrActiveColor = null;

// VR UI Elements (Holographic Menu on Left Controller)
let leftControllerMenu = null;
const menuButtons = [];
let raycaster = null;
let hoveredButton = null;
let hoveredMesh = null; // For hovering placed meshes (to delete)

// Reference space of the XR session
let xrViewerSpace = null;
let reticleGroup = null;

// Dynamic controller roles mapping (Quest 3 handedness support)
let rightController = null;
let leftController = null;

// Haptic feedback helper
function triggerHaptics(controller, duration = 0.05, intensity = 0.5) {
  if (controller && controller.inputSource && controller.inputSource.gamepad) {
    const actuators = controller.inputSource.gamepad.hapticActuators;
    if (actuators && actuators.length > 0) {
      actuators[0].pulse(intensity, duration * 1000);
    }
  }
}

// Generate geometry helper
function getGeometry(shape, scale) {
  switch (shape) {
    case 'sphere':
      return new THREE.SphereGeometry(scale * 0.5, 24, 24);
    case 'cylinder':
      return new THREE.CylinderGeometry(scale * 0.4, scale * 0.4, scale * 0.8, 24);
    case 'torus':
      return new THREE.TorusGeometry(scale * 0.35, scale * 0.12, 12, 48);
    case 'cone':
      return new THREE.ConeGeometry(scale * 0.4, scale * 0.8, 24);
    case 'box':
    default:
      return new THREE.BoxGeometry(scale, scale, scale);
  }
}

// Create mesh based on current config
function createMesh(shape, color, scale, metallic = 0.9, roughness = 0.1) {
  const geom = getGeometry(shape, scale);
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(color),
    metalness: metallic,
    roughness: roughness,
    shadowSide: THREE.DoubleSide
  });
  const mesh = new THREE.Mesh(geom, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

// Color palettes for cycling in VR
const VR_COLORS = ['#8A2BE2', '#00F0FF', '#39FF14', '#FF007F', '#FFD700', '#FFFFFF'];
let colorIndex = 0;

// Main export to bind WebXR to HTML launcher
export function initXRExperience(enterArBtn, getActiveConfig) {
  enterArBtn.addEventListener('click', async () => {
    // If WebXR is already running, end the session
    if (xrSession) {
      xrSession.end();
      return;
    }

    // Sync initial config from 2D dashboard
    const initialConfig = getActiveConfig();
    vrActiveShape = initialConfig.shape;
    vrActiveColor = initialConfig.color;
    colorIndex = VR_COLORS.indexOf(vrActiveColor.toUpperCase());
    if (colorIndex === -1) colorIndex = 0;

    // Request WebXR Immersive AR session
    try {
      const session = await navigator.xr.requestSession('immersive-ar', {
        requiredFeatures: ['hit-test', 'anchors'],
        optionalFeatures: ['local-floor', 'viewer']
      });

      onSessionStarted(session, getActiveConfig);
    } catch (error) {
      console.error('Failed to start WebXR session:', error);
      alert('Error entering AR: Ensure HTTPS is enabled and permission is granted.');
    }
  });
}

async function onSessionStarted(session, getActiveConfig) {
  xrSession = session;
  const enterArBtn = document.getElementById('btn-enter-ar');
  enterArBtn.textContent = 'EXIT SPATIAL AR';
  enterArBtn.classList.add('active');

  const renderer = window.__previewRenderer;
  const scene = window.__previewScene;
  const mainMesh = window.__previewMesh; // The spinning preview object
  const gridHelper = window.__previewGridHelper; // The grid helper mesh

  if (!renderer || !scene) {
    console.error('Core Three.js instances not found on window object.');
    return;
  }

  // Hide the standard spinning preview object and grid helper in AR
  if (mainMesh) mainMesh.visible = false;
  if (gridHelper) gridHelper.visible = false;

  // Enable XR on the Three.js renderer
  renderer.xr.enabled = true;

  // Create glowing hit-test reticle
  reticleGroup = new THREE.Group();
  
  const ringGeom = new THREE.RingGeometry(0.06, 0.08, 32).rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0x00f0ff, side: THREE.DoubleSide });
  const ring = new THREE.Mesh(ringGeom, ringMat);
  reticleGroup.add(ring);

  const centerDotGeom = new THREE.SphereGeometry(0.012, 16, 16);
  const centerDotMat = new THREE.MeshBasicMaterial({ color: 0x8a2be2 });
  const centerDot = new THREE.Mesh(centerDotGeom, centerDotMat);
  reticleGroup.add(centerDot);

  reticleGroup.matrixAutoUpdate = false;
  reticleGroup.visible = false;
  scene.add(reticleGroup);

  // Initialize VR Raycaster for pointer
  raycaster = new THREE.Raycaster();

  // Setup Left Controller Menu Base Group
  leftControllerMenu = new THREE.Group();
  leftControllerMenu.position.set(0.02, 0.08, -0.05); // Float slightly above and in front of the hand
  leftControllerMenu.rotation.set(-Math.PI / 4, 0, 0); // Tilt towards eyes
  leftControllerMenu.scale.set(0.8, 0.8, 0.8);

  // Create Menu Panel
  const panelGeom = new THREE.BoxGeometry(0.18, 0.22, 0.005);
  const panelMat = new THREE.MeshStandardMaterial({
    color: 0x0c0b1a,
    transparent: true,
    opacity: 0.85,
    metalness: 0.8,
    roughness: 0.2
  });
  const backgroundPanel = new THREE.Mesh(panelGeom, panelMat);
  backgroundPanel.position.set(0, 0, -0.005);
  leftControllerMenu.add(backgroundPanel);

  // Menu Title Bar
  const titleGeom = new THREE.BoxGeometry(0.16, 0.025, 0.002);
  const titleMat = new THREE.MeshBasicMaterial({ color: 0x8a2be2 });
  const titleMesh = new THREE.Mesh(titleGeom, titleMat);
  titleMesh.position.set(0, 0.085, 0.002);
  leftControllerMenu.add(titleMesh);

  // Row 1: Primitive Selector Buttons
  const btnCube = createMenuButton('box', 0.02, '#ffffff');
  btnCube.position.set(-0.06, 0.04, 0.005);
  btnCube.userData = { action: 'shape', value: 'box' };
  leftControllerMenu.add(btnCube);
  menuButtons.push(btnCube);

  const btnSphere = createMenuButton('sphere', 0.02, '#ffffff');
  btnSphere.position.set(-0.02, 0.04, 0.005);
  btnSphere.userData = { action: 'shape', value: 'sphere' };
  leftControllerMenu.add(btnSphere);
  menuButtons.push(btnSphere);

  const btnCylinder = createMenuButton('cylinder', 0.02, '#ffffff');
  btnCylinder.position.set(0.02, 0.04, 0.005);
  btnCylinder.userData = { action: 'shape', value: 'cylinder' };
  leftControllerMenu.add(btnCylinder);
  menuButtons.push(btnCylinder);

  const btnTorus = createMenuButton('torus', 0.02, '#ffffff');
  btnTorus.position.set(0.06, 0.04, 0.005);
  btnTorus.userData = { action: 'shape', value: 'torus' };
  leftControllerMenu.add(btnTorus);
  menuButtons.push(btnTorus);

  const btnCone = createMenuButton('cone', 0.02, '#ffffff');
  btnCone.position.set(-0.06, -0.01, 0.005);
  btnCone.userData = { action: 'shape', value: 'cone' };
  leftControllerMenu.add(btnCone);
  menuButtons.push(btnCone);

  // Row 2: Color Picker Cycler
  const btnColor = createMenuButton('sphere', 0.022, vrActiveColor);
  btnColor.position.set(0.02, -0.01, 0.005);
  btnColor.userData = { action: 'color' };
  leftControllerMenu.add(btnColor);
  menuButtons.push(btnColor);

  // Row 3: "CLEAR ALL" Button
  const clearGeom = new THREE.BoxGeometry(0.14, 0.03, 0.01);
  const clearMat = new THREE.MeshBasicMaterial({ color: 0xff003c });
  const btnClear = new THREE.Mesh(clearGeom, clearMat);
  btnClear.position.set(0, -0.065, 0.005);
  btnClear.userData = { action: 'clear' };
  leftControllerMenu.add(btnClear);
  menuButtons.push(btnClear);

  highlightActiveMenuButton();

  // Helper to create buttons inside menu
  function createMenuButton(shape, size, color) {
    const geom = getGeometry(shape, size);
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(color),
      metalness: 0.6,
      roughness: 0.4
    });
    const mesh = new THREE.Mesh(geom, mat);
    return mesh;
  }

  // Set up both controller input slots from Three.js
  const controller1 = renderer.xr.getController(0);
  const controller2 = renderer.xr.getController(1);

  scene.add(controller1);
  scene.add(controller2);

  // Add event listeners immediately before yielding control
  controller1.addEventListener('selectstart', onSelectStart);
  controller1.addEventListener('squeezestart', onSqueezestart);
  controller1.addEventListener('connected', onControllerConnected);
  controller1.addEventListener('disconnected', onControllerDisconnected);
  
  controller2.addEventListener('selectstart', onSelectStart);
  controller2.addEventListener('squeezestart', onSqueezestart);
  controller2.addEventListener('connected', onControllerConnected);
  controller2.addEventListener('disconnected', onControllerDisconnected);

  // Activate session
  await renderer.xr.setSession(session);
  xrViewerSpace = renderer.xr.getReferenceSpace();

  // Bind WebXR frame animation loop sync dynamically
  renderer.setAnimationLoop(xrAnimationLoop);
}

// ==========================================================================
// CONTROLLER EVENT HANDLING MODULES
// ==========================================================================

function onControllerConnected(event) {
  const inputSource = event.data;
  const controller = event.target;

  console.log(`WebXR Controller connected: handedness = ${inputSource.handedness}`);

  if (inputSource.handedness === 'right') {
    rightController = controller;

    // Add pointer line
    let pointer = controller.getObjectByName('pointerLine');
    if (!pointer) {
      const lineGeom = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0, 0, -1)
      ]);
      const lineMat = new THREE.LineBasicMaterial({ color: 0x00f0ff });
      const pointerLine = new THREE.Line(lineGeom, lineMat);
      pointerLine.scale.z = 4;
      pointerLine.name = 'pointerLine';
      controller.add(pointerLine);
    }
    
  } else if (inputSource.handedness === 'left') {
    leftController = controller;
    
    // Attach floating menu
    if (leftControllerMenu) {
      controller.add(leftControllerMenu);
    }
  }
}

function onControllerDisconnected(event) {
  const inputSource = event.data;
  const controller = event.target;

  if (inputSource.handedness === 'right') {
    if (rightController === controller) rightController = null;
  } else if (inputSource.handedness === 'left') {
    if (leftControllerMenu) {
      controller.remove(leftControllerMenu);
    }
    if (leftController === controller) leftController = null;
  }
}

function onSelectStart(event) {
  const inputSource = event.data;
  const controller = event.target;

  if (inputSource && inputSource.handedness === 'right') {
    triggerHaptics(controller, 0.06, 0.7);
    handleRightTriggerSelect(controller);
  }
}

function onSqueezestart(event) {
  const inputSource = event.data;
  const controller = event.target;
  const scene = window.__previewScene;

  if (inputSource && inputSource.handedness === 'right' && scene) {
    if (hoveredMesh) {
      triggerHaptics(controller, 0.25, 1.0);
      deletePrimitive(hoveredMesh, scene);
      hoveredMesh = null;
    }
  }
}

function handleRightTriggerSelect(controller) {
  const scene = window.__previewScene;
  if (!scene) return;

  // 1. Menu buttons click handler
  if (hoveredButton) {
    const action = hoveredButton.userData.action;
    triggerHaptics(controller, 0.15, 0.9);
    if (leftController) {
      triggerHaptics(leftController, 0.12, 0.5);
    }

    if (action === 'shape') {
      vrActiveShape = hoveredButton.userData.value;
      highlightActiveMenuButton();
      
      const shapeBtn = document.getElementById(`btn-shape-${vrActiveShape}`);
      if (shapeBtn) shapeBtn.click();
    } else if (action === 'color') {
      colorIndex = (colorIndex + 1) % VR_COLORS.length;
      vrActiveColor = VR_COLORS[colorIndex];
      highlightActiveMenuButton();
      
      const customColorInput = document.getElementById('color-picker');
      if (customColorInput) {
        customColorInput.value = vrActiveColor;
        customColorInput.dispatchEvent(new Event('input'));
      }
    } else if (action === 'clear') {
      clearAllAnchoredPrimitives(scene);
    }
    return;
  }

  // 2. Click placed primitive handler
  if (hoveredMesh) {
    triggerHaptics(controller, 0.08, 0.8);
    hoveredMesh.material.color.set(new THREE.Color(vrActiveColor));
    return;
  }

  // 3. Spawning primitive placement logic
  const currentConfig = getActiveConfig();
  const shapeToPlace = vrActiveShape || currentConfig.shape;
  const colorToPlace = vrActiveColor || currentConfig.color;
  const scaleToPlace = currentConfig.scale;
  const metallicToPlace = currentConfig.metallic;
  const roughnessToPlace = currentConfig.roughness;

  const spawnPosition = new THREE.Vector3();
  const spawnQuaternion = new THREE.Quaternion();
  const spawnScale = new THREE.Vector3(1, 1, 1);

  let useHitTest = false;

  if (reticleGroup && reticleGroup.visible) {
    reticleGroup.matrix.decompose(spawnPosition, spawnQuaternion, spawnScale);
    useHitTest = true;
  } else {
    // Fallback placement: Spawns the shape directly 0.4m in front of the controller pointer
    const tempMatrix = new THREE.Matrix4();
    tempMatrix.identity().extractRotation(controller.matrixWorld);
    spawnPosition.setFromMatrixPosition(controller.matrixWorld);
    
    const forwardDir = new THREE.Vector3(0, 0, -1).applyMatrix4(tempMatrix);
    spawnPosition.addScaledVector(forwardDir, 0.4);
    spawnQuaternion.setFromRotationMatrix(tempMatrix);
  }

  const placedMesh = createMesh(shapeToPlace, colorToPlace, scaleToPlace, metallicToPlace, roughnessToPlace);
  placedMesh.position.copy(spawnPosition);
  placedMesh.quaternion.copy(spawnQuaternion);
  scene.add(placedMesh);
  triggerHaptics(controller, 0.1, 0.6);

  let anchorCreated = false;

  if (useHitTest && currentFrame && hitTestSource) {
    const hitTestResults = currentFrame.getHitTestResults(hitTestSource);
    if (hitTestResults.length > 0) {
      const hit = hitTestResults[0];

      if (typeof hit.createAnchor === 'function') {
        placedMesh.visible = false;

        hit.createAnchor().then((anchor) => {
          placedMesh.userData.anchor = anchor;
          placedMesh.matrixAutoUpdate = false;
          placedMesh.visible = true;
          anchoredMeshes.push(placedMesh);
          triggerHaptics(controller, 0.05, 0.9);
        }).catch((err) => {
          console.warn('hit.createAnchor failed, falling back to standard tracking:', err);
          placedMesh.visible = true;
          anchoredMeshes.push(placedMesh);
        });
        anchorCreated = true;
      }
    }
  }

  if (!anchorCreated) {
    anchoredMeshes.push(placedMesh);
  }
}

function highlightActiveMenuButton() {
  menuButtons.forEach(btn => {
    if (btn.userData.action === 'shape') {
      if (btn.userData.value === vrActiveShape) {
        btn.material.color.setHex(0x00f0ff);
        btn.scale.set(1.2, 1.2, 1.2);
      } else {
        btn.material.color.setHex(0xffffff);
        btn.scale.set(1.0, 1.0, 1.0);
      }
    } else if (btn.userData.action === 'color') {
      btn.material.color.set(vrActiveColor);
    }
  });
}

function deletePrimitive(mesh, scene) {
  const index = anchoredMeshes.indexOf(mesh);
  if (index > -1) {
    anchoredMeshes.splice(index, 1);
  }
  
  if (mesh.userData.anchor) {
    try {
      mesh.userData.anchor.delete();
    } catch (err) {
      console.warn('Anchor delete failed:', err);
    }
  }

  scene.remove(mesh);
  mesh.geometry.dispose();
  mesh.material.dispose();
}

function clearAllAnchoredPrimitives(scene) {
  if (rightController) triggerHaptics(rightController, 0.2, 0.9);
  if (leftController) triggerHaptics(leftController, 0.2, 0.9);

  while (anchoredMeshes.length > 0) {
    deletePrimitive(anchoredMeshes[0], scene);
  }
}

function getActiveConfig() {
  if (window.getActiveConfig) {
    return window.getActiveConfig();
  }
  return { shape: 'box', color: '#8A2BE2', scale: 0.2, metallic: 0.9, roughness: 0.1 };
}

// ==========================================================================
// WEBXR RENDERING FRAME SYNC LOOP (DYNAMICALLY ATTACHED)
// ==========================================================================
function xrAnimationLoop(timestamp, frame) {
  currentFrame = frame;
  if (!frame) return;

  const rendererInstance = window.__previewRenderer;
  const sceneInstance = window.__previewScene;

  if (!rendererInstance || !sceneInstance) return;

  // 1. Handle session-wide Hit Testing setup
  const session = rendererInstance.xr.getSession();
  if (session) {
    if (!hitTestSourceRequested) {
      session.requestReferenceSpace('viewer').then((referenceSpace) => {
        session.requestHitTestSource({ space: referenceSpace }).then((source) => {
          hitTestSource = source;
        });
      });
      hitTestSourceRequested = true;
    }

    // Perform real-time hit testing
    if (hitTestSource) {
      const hitTestResults = frame.getHitTestResults(hitTestSource);
      if (hitTestResults.length > 0) {
        const hit = hitTestResults[0];
        const pose = hit.getPose(rendererInstance.xr.getReferenceSpace());
        
        if (pose) {
          reticleGroup.visible = true;
          reticleGroup.matrix.fromArray(pose.transform.matrix);
          
          // Gentle pulsing animation on reticle center dot
          const scale = 1.0 + Math.sin(timestamp * 0.005) * 0.15;
          const centerDot = reticleGroup.children[1];
          if (centerDot) centerDot.scale.set(scale, scale, scale);
        } else {
          reticleGroup.visible = false;
        }
      } else {
        reticleGroup.visible = false;
      }
    }
  }

  // 2. Track & Align Spatial Anchors
  const referenceSpace = rendererInstance.xr.getReferenceSpace();
  anchoredMeshes.forEach((mesh) => {
    const anchor = mesh.userData.anchor;
    if (anchor) {
      const anchorPose = frame.getPose(anchor.anchorSpace, referenceSpace);
      if (anchorPose) {
        mesh.visible = true;
        mesh.matrix.fromArray(anchorPose.transform.matrix);
      } else {
        mesh.visible = false;
      }
    }
  });

  // 3. Pointer Raycasting & Menu Selection Interactions
  let intersectedMenu = false;
  let intersectedMesh = null;

  if (rightController && rightController.visible) {
    const pointer = rightController.getObjectByName('pointerLine');
    
    // Form rotation matrix from controller orientation
    const tempMatrix = new THREE.Matrix4();
    tempMatrix.identity().extractRotation(rightController.matrixWorld);
    
    raycaster.ray.origin.setFromMatrixPosition(rightController.matrixWorld);
    raycaster.ray.direction.set(0, 0, -1).applyMatrix4(tempMatrix);

    // A. Intersect with holographic menu buttons
    const menuIntersects = raycaster.intersectObjects(menuButtons);
    if (menuIntersects.length > 0) {
      intersectedMenu = true;
      const targetBtn = menuIntersects[0].object;
      
      if (hoveredButton !== targetBtn) {
        if (hoveredButton) hoveredButton.scale.multiplyScalar(0.85); // Shrink old
        hoveredButton = targetBtn;
        hoveredButton.scale.multiplyScalar(1.15); // Grow new
        triggerHaptics(rightController, 0.05, 0.4);
      }
      if (pointer) pointer.material.color.setHex(0x8a2be2);
    } else {
      if (hoveredButton) {
        hoveredButton.scale.set(1.0, 1.0, 1.0);
        highlightActiveMenuButton();
        hoveredButton = null;
      }
    }

    // B. Intersect with placed primitives (to delete)
    if (!intersectedMenu) {
      const meshIntersects = raycaster.intersectObjects(anchoredMeshes);
      if (meshIntersects.length > 0) {
        intersectedMesh = meshIntersects[0].object;
        
        if (hoveredMesh !== intersectedMesh) {
          hoveredMesh = intersectedMesh;
          triggerHaptics(rightController, 0.03, 0.3);
        }
        if (pointer) pointer.material.color.setHex(0xff003c);
        
        if (hoveredMesh) {
          hoveredMesh.material.emissive.setHex(0xff003c);
          hoveredMesh.material.emissiveIntensity = 0.35;
        }
      } else {
        if (hoveredMesh) {
          hoveredMesh.material.emissive.setHex(0x000000);
          hoveredMesh.material.emissiveIntensity = 0.0;
          hoveredMesh = null;
        }
      }
    }

    // C. Default pointer color (Cyan) if nothing intersected
    if (!intersectedMenu && !intersectedMesh) {
      if (pointer) pointer.material.color.setHex(0x00f0ff);
    }
  }

  // Render loop sync
  rendererInstance.render(sceneInstance, rendererInstance.xr.getCamera());
}

function onSessionEnded(scene, reticleGroup) {
  xrSession = null;
  hitTestSource = null;
  hitTestSourceRequested = false;
  currentFrame = null;

  const enterArBtn = document.getElementById('btn-enter-ar');
  enterArBtn.textContent = 'ENTER SPATIAL AR';
  enterArBtn.classList.remove('active');

  const renderer = window.__previewRenderer;
  const mainMesh = window.__previewMesh;
  const gridHelper = window.__previewGridHelper;

  if (renderer) {
    renderer.xr.enabled = false;
    renderer.setAnimationLoop(null); // Detach XR sync loop
  }
  
  if (mainMesh) mainMesh.visible = true;
  if (gridHelper) gridHelper.visible = true;

  if (reticleGroup) {
    scene.remove(reticleGroup);
  }

  // Clean up controller event listeners
  if (renderer) {
    const controller1 = renderer.xr.getController(0);
    const controller2 = renderer.xr.getController(1);

    if (controller1) {
      const pointer = controller1.getObjectByName('pointerLine');
      if (pointer) controller1.remove(pointer);
      controller1.removeEventListener('selectstart', onSelectStart);
      controller1.removeEventListener('squeezestart', onSqueezestart);
      controller1.removeEventListener('connected', onControllerConnected);
      controller1.removeEventListener('disconnected', onControllerDisconnected);
    }

    if (controller2) {
      const pointer = controller2.getObjectByName('pointerLine');
      if (pointer) controller2.remove(pointer);
      controller2.removeEventListener('selectstart', onSelectStart);
      controller2.removeEventListener('squeezestart', onSqueezestart);
      controller2.removeEventListener('connected', onControllerConnected);
      controller2.removeEventListener('disconnected', onControllerDisconnected);
    }
  }

  if (leftController) {
    if (leftControllerMenu) leftController.remove(leftControllerMenu);
  }

  rightController = null;
  leftController = null;
  leftControllerMenu = null;
  menuButtons.length = 0;
}
