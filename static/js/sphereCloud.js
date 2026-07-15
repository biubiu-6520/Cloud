/* ============================================
   3D Spherical Word Cloud — Three.js + CSS2DRenderer
   Exposes window.SphereCloud singleton
   ============================================ */

import * as THREE from 'three';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';

// ── Dreamy pastel palette (matching the 2D theme) ──────────────
const DREAMY_COLORS = [
    '#ec78ab', '#a98cec', '#a0d2db', '#09f3a1', '#f3869c',
    '#ea76fd', '#86ddff', '#f4a6c0', '#7becca', '#e0c8e8',
    '#f3869c', '#f3a168', '#be8af6', '#6dceea'
];

// ── Fibonacci sphere: evenly distribute N points on a unit sphere ──
function fibonacciSpherePoints(n, radius) {
    const points = [];
    const phi = Math.PI * (3 - Math.sqrt(5)); // golden angle
    for (let i = 0; i < n; i++) {
        const y = 1 - (i / Math.max(n - 1, 1)) * 2;
        const rAtY = Math.sqrt(1 - y * y);
        const theta = phi * i;
        points.push(new THREE.Vector3(
            Math.cos(theta) * rAtY * radius,
            y * radius,
            Math.sin(theta) * rAtY * radius
        ));
    }
    return points;
}

// ── Linear size mapping from value to px ──
function computeSizes(data, minSize, maxSize) {
    if (!data || data.length === 0) return [];
    const vals = data.map(d => d.value);
    const vMin = Math.min(...vals);
    const vMax = Math.max(...vals);
    const range = vMax - vMin || 1;
    return data.map(d => minSize + ((d.value - vMin) / range) * (maxSize - minSize));
}

// ── Pick a random color from the palette ──
function pickColor() {
    return DREAMY_COLORS[Math.floor(Math.random() * DREAMY_COLORS.length)];
}

// ── Create a CSS2D label element ──
function createLabelDiv(word, size, color) {
    const div = document.createElement('div');
    div.className = 'sphere-word-label';
    div.textContent = word;
    div.style.fontSize = size + 'px';
    div.style.color = color;
    div.style.fontFamily = "'ZCOOL XiaoWei','Noto Serif SC','KaiTi','Microsoft YaHei',serif";
    div.style.cursor = 'pointer';
    div.style.userSelect = 'none';
    div.style.whiteSpace = 'nowrap';
    div.style.transition = 'opacity 0.3s ease, text-shadow 0.2s ease';
    div.style.textShadow = '0 0 8px rgba(200,180,220,0.25)';
    return div;
}

// ────────────────────────────────────────────────────────────
//  SphereCloud singleton
// ────────────────────────────────────────────────────────────
const SphereCloud = (function () {
    // ── Private state ──
    let scene, camera, renderer, labelRenderer;
    let sphereGroup;
    let wireframeSphere;
    let wordObjects = [];         // { object: CSS2DObject, name, value, url }
    let container = null;
    let animationId = null;
    let isDragging = false;
    let prevMouse = { x: 0, y: 0 };
    let autoRotate = false;
    let rotationSpeed = 0.004;
    let inited = false;

    // ── Hover-to-front state ──
    let hoverWordObj = null;
    let targetQuaternion = new THREE.Quaternion();
    let wasAutoRotate = true;

    // ── Callbacks ──
    let onWordClick = null;
    let onWordRightClick = null;

    // ── Options ──
    let opts = {
        radius: 8,
        showWireframe: true,
        minFontSize: 18,
        maxFontSize: 80,
        bgColor: 0x000000,
        wireframeColor: 0x9b8ec4,
        wireframeOpacity: 0.08
    };

    // ── Render loop ──
    function animate() {
        animationId = requestAnimationFrame(animate);

        if (hoverWordObj) {
            // Smoothly rotate to bring hovered word to front
            sphereGroup.quaternion.slerp(targetQuaternion, 0.06);
        } else if (autoRotate && !isDragging) {
            sphereGroup.rotation.y += rotationSpeed;
        }

        updateWordVisibility();

        renderer.render(scene, camera);
        labelRenderer.render(scene, camera);
    }

    // ── Occlusion: fade back-facing words ──
    function updateWordVisibility() {
        if (!camera || wordObjects.length === 0) return;

        const camFwd = new THREE.Vector3();
        camera.getWorldDirection(camFwd);
        const origin = new THREE.Vector3(0, 0, 0);

        wordObjects.forEach(wo => {
            if (!wo.object || !wo.object.element) return;
            const wp = new THREE.Vector3();
            wo.object.getWorldPosition(wp);

            // Normal from origin to word
            const fromOrigin = wp.clone().normalize();
            // Dot product: > 0 = front-facing, < 0 = back-facing
            const dot = fromOrigin.dot(camFwd);

            const isFront = dot > 0.15;
            wo.object.element.style.opacity = isFront ? '1' : '0.18';
            wo.object.element.style.pointerEvents = isFront ? 'auto' : 'none';
        });
    }

    // ── Mouse / touch drag handlers ──
    function onPointerDown(e) {
        // Only respond to primary button or touch
        if (e.button !== undefined && e.button !== 0) return;
        isDragging = true;
        const pos = e.touches ? e.touches[0] : e;
        prevMouse.x = pos.clientX;
        prevMouse.y = pos.clientY;
    }

    function onPointerMove(e) {
        if (!isDragging) return;
        const pos = e.touches ? e.touches[0] : e;
        const dx = pos.clientX - prevMouse.x;
        const dy = pos.clientY - prevMouse.y;

        sphereGroup.rotation.y += dx * 0.005;
        sphereGroup.rotation.x += dy * 0.005;

        // Clamp X rotation to avoid full flip
        sphereGroup.rotation.x = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, sphereGroup.rotation.x));

        prevMouse.x = pos.clientX;
        prevMouse.y = pos.clientY;
    }

    function onPointerUp() {
        isDragging = false;
    }

    // ── Resize ──
    function onWindowResize() {
        if (!container || !camera || !renderer || !labelRenderer) return;
        const w = container.clientWidth;
        const h = container.clientHeight;
        camera.aspect = w / Math.max(h, 1);
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
        labelRenderer.setSize(w, h);
    }

    // ────────────────────────────────────────────────
    //  Public API
    // ────────────────────────────────────────────────

    function init(containerId, userOpts) {
        if (inited) return;

        if (userOpts) Object.assign(opts, userOpts);

        container = document.getElementById(containerId);
        if (!container) {
            console.error('SphereCloud: container #' + containerId + ' not found');
            return;
        }

        const w = container.clientWidth;
        const h = container.clientHeight;

        // ── Scene ──
        scene = new THREE.Scene();

        // ── Camera ──
        camera = new THREE.PerspectiveCamera(45, w / Math.max(h, 1), 0.1, 100);
        camera.position.set(0, 0, 22);
        camera.lookAt(0, 0, 0);

        // ── WebGL Renderer ──
        renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
        renderer.setSize(w, h);
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        renderer.setClearColor(opts.bgColor, 0);
        container.appendChild(renderer.domElement);

        // ── CSS2D Renderer for crisp text ──
        labelRenderer = new CSS2DRenderer();
        labelRenderer.setSize(w, h);
        labelRenderer.domElement.style.position = 'absolute';
        labelRenderer.domElement.style.top = '0';
        labelRenderer.domElement.style.left = '0';
        labelRenderer.domElement.style.pointerEvents = 'none'; // let clicks pass to divs
        container.appendChild(labelRenderer.domElement);

        // ── Sphere group (all content rotates together) ──
        sphereGroup = new THREE.Group();
        scene.add(sphereGroup);

        // ── Optional wireframe sphere ──
        if (opts.showWireframe) {
            const geo = new THREE.SphereGeometry(opts.radius, 48, 32);
            const mat = new THREE.MeshBasicMaterial({
                color: opts.wireframeColor,
                wireframe: true,
                transparent: true,
                opacity: opts.wireframeOpacity,
                depthWrite: false
            });
            wireframeSphere = new THREE.Mesh(geo, mat);
            sphereGroup.add(wireframeSphere);
        }

        // ── Ambient particles / stars for atmosphere (tiny dots on sphere) ──
        const dotsGeo = new THREE.BufferGeometry();
        const dotCount = 200;
        const dotPositions = new Float32Array(dotCount * 3);
        const dotPoints = fibonacciSpherePoints(dotCount, opts.radius + 0.15);
        dotPoints.forEach((p, i) => {
            dotPositions[i * 3] = p.x;
            dotPositions[i * 3 + 1] = p.y;
            dotPositions[i * 3 + 2] = p.z;
        });
        dotsGeo.setAttribute('position', new THREE.BufferAttribute(dotPositions, 3));
        const dotsMat = new THREE.PointsMaterial({
            color: 0xc9b1ff,
            size: 0.06,
            transparent: true,
            opacity: 0.4,
            depthWrite: false
        });
        const dots = new THREE.Points(dotsGeo, dotsMat);
        sphereGroup.add(dots);

        // ── Event listeners ──
        container.addEventListener('mousedown', onPointerDown);
        container.addEventListener('touchstart', onPointerDown, { passive: false });
        window.addEventListener('mousemove', onPointerMove);
        window.addEventListener('touchmove', onPointerMove, { passive: false });
        window.addEventListener('mouseup', onPointerUp);
        window.addEventListener('touchend', onPointerUp);

        inited = true;
    }

    function setWords(data) {
        if (!sphereGroup) return;

        // ── Remove old word objects ──
        wordObjects.forEach(wo => {
            if (wo.object.element && wo.object.element.parentNode) {
                wo.object.element.parentNode.removeChild(wo.object.element);
            }
            if (wo.object.parent) {
                wo.object.parent.remove(wo.object);
            }
        });
        wordObjects = [];

        if (!data || data.length === 0) return;

        const points = fibonacciSpherePoints(data.length, opts.radius);
        const sizes = computeSizes(data, opts.minFontSize, opts.maxFontSize);

        data.forEach((d, i) => {
            const color = pickColor();
            const div = createLabelDiv(d.name, sizes[i], color);
            const label = new CSS2DObject(div);
            label.position.copy(points[i]);
            label.userData = { name: d.name, value: d.value, url: d.url || '' };

            // ── Click handler ──
            div.addEventListener('click', (e) => {
                e.stopPropagation();
                if (div.style.pointerEvents === 'none') return;
                if (onWordClick) onWordClick(d.name, d.value, d.url || '');
            });

            // ── Right-click handler ──
            div.addEventListener('contextmenu', (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (div.style.pointerEvents === 'none') return;
                if (onWordRightClick) {
                    onWordRightClick(d.name, d.value, d.url || '', e.clientX, e.clientY);
                }
            });

            // ── Hover: glow + rotate sphere to bring word to front ──
            div.addEventListener('mouseenter', () => {
                if (div.style.pointerEvents === 'none') return;
                div.style.textShadow = '0 0 16px rgba(200,170,220,0.55), 0 0 32px rgba(200,170,220,0.25)';
                div.style.animation = 'none';
                div.style.transform = 'scale(1.15)';

                // Rotate sphere to bring this word to face camera
                wasAutoRotate = autoRotate;
                autoRotate = false;
                hoverWordObj = label;

                const localPos = label.position.clone().normalize();
                const targetDir = new THREE.Vector3(0, 0, 1);
                targetQuaternion.setFromUnitVectors(localPos, targetDir);
            });
            div.addEventListener('mouseleave', () => {
                div.style.textShadow = '0 0 8px rgba(200,180,220,0.25)';
                div.style.animation = '';
                div.style.transform = 'scale(1)';

                hoverWordObj = null;
                autoRotate = wasAutoRotate;
            });

            sphereGroup.add(label);
            wordObjects.push({
                object: label,
                name: d.name,
                value: d.value,
                url: d.url || ''
            });
        });
    }

    function resume() {
        if (!inited) return;
        if (animationId) cancelAnimationFrame(animationId);
        animate();
    }

    function pause() {
        if (animationId) {
            cancelAnimationFrame(animationId);
            animationId = null;
        }
    }

    function resize() {
        onWindowResize();
    }

    function dispose() {
        pause();

        // Remove word DOM elements
        wordObjects.forEach(wo => {
            if (wo.object.element && wo.object.element.parentNode) {
                wo.object.element.parentNode.removeChild(wo.object.element);
            }
        });
        wordObjects = [];

        // Remove event listeners
        if (container) {
            container.removeEventListener('mousedown', onPointerDown);
            container.removeEventListener('touchstart', onPointerDown);
        }
        window.removeEventListener('mousemove', onPointerMove);
        window.removeEventListener('touchmove', onPointerMove);
        window.removeEventListener('mouseup', onPointerUp);
        window.removeEventListener('touchend', onPointerUp);

        // Dispose Three.js resources
        if (renderer) {
            renderer.dispose();
            if (renderer.domElement && renderer.domElement.parentNode) {
                renderer.domElement.parentNode.removeChild(renderer.domElement);
            }
        }
        if (labelRenderer && labelRenderer.domElement && labelRenderer.domElement.parentNode) {
            labelRenderer.domElement.parentNode.removeChild(labelRenderer.domElement);
        }
        if (sphereGroup && wireframeSphere) {
            wireframeSphere.geometry.dispose();
            wireframeSphere.material.dispose();
        }

        scene = null;
        camera = null;
        renderer = null;
        labelRenderer = null;
        sphereGroup = null;
        wireframeSphere = null;
        container = null;
        inited = false;
    }

    function setOnWordClick(fn) {
        onWordClick = fn;
    }

    function setOnWordRightClick(fn) {
        onWordRightClick = fn;
    }

    function setRotationSpeed(speed) {
        rotationSpeed = speed;
    }

    function setAutoRotate(val) {
        autoRotate = val;
    }

    // ── Public API ──
    return {
        init: init,
        setWords: setWords,
        resume: resume,
        pause: pause,
        resize: resize,
        dispose: dispose,
        setOnWordClick: setOnWordClick,
        setOnWordRightClick: setOnWordRightClick,
        setRotationSpeed: setRotationSpeed,
        setAutoRotate: setAutoRotate
    };
})();

// Expose globally
window.SphereCloud = SphereCloud;
