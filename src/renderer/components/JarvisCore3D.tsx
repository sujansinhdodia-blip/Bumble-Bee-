import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import type { AssistantState } from '../../shared/types';

interface JarvisCore3DProps {
  state: AssistantState;
  audioLevel: number;
}

const STATE_COLORS: Record<AssistantState, { primary: number; secondary: number; speed: number }> = {
  idle: { primary: 0xf5b700, secondary: 0x00e5ff, speed: 0.45 },
  listening: { primary: 0x00e5ff, secondary: 0x38bdf8, speed: 1.1 },
  verifying: { primary: 0xfbbf24, secondary: 0xf59e0b, speed: 1.8 },
  thinking: { primary: 0x60a5fa, secondary: 0xf5b700, speed: 1.6 },
  speaking: { primary: 0xf5b700, secondary: 0x22d3ee, speed: 1.35 },
  executing: { primary: 0xf97316, secondary: 0xf5b700, speed: 2.0 },
  vision_active: { primary: 0x10b981, secondary: 0x00e5ff, speed: 1.4 },
  emergency_stop: { primary: 0xef4444, secondary: 0xf97316, speed: 0.2 },
};

export const JarvisCore3D: React.FC<JarvisCore3DProps> = ({ state, audioLevel }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef(state);
  const levelRef = useRef(audioLevel);

  stateRef.current = state;
  levelRef.current = audioLevel;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const width = el.clientWidth || 260;
    const height = el.clientHeight || 260;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 100);
    camera.position.z = 5.4;

    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    el.innerHTML = '';
    el.appendChild(renderer.domElement);

    const coreGeo = new THREE.IcosahedronGeometry(1.15, 2);
    const coreMat = new THREE.MeshBasicMaterial({
      color: STATE_COLORS.idle.primary,
      wireframe: true,
      transparent: true,
      opacity: 0.72,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    scene.add(coreMesh);

    const innerGeo = new THREE.OctahedronGeometry(0.62, 1);
    const innerMat = new THREE.MeshBasicMaterial({
      color: STATE_COLORS.idle.secondary,
      wireframe: true,
      transparent: true,
      opacity: 0.9,
    });
    const innerMesh = new THREE.Mesh(innerGeo, innerMat);
    scene.add(innerMesh);

    const ringGeo = new THREE.TorusGeometry(1.68, 0.025, 16, 100);
    const ringMat = new THREE.MeshBasicMaterial({
      color: STATE_COLORS.idle.secondary,
      transparent: true,
      opacity: 0.65,
    });
    const ring1 = new THREE.Mesh(ringGeo, ringMat);
    ring1.rotation.x = Math.PI / 3;
    scene.add(ring1);

    const ring2 = new THREE.Mesh(
      new THREE.TorusGeometry(1.92, 0.018, 12, 100),
      new THREE.MeshBasicMaterial({ color: STATE_COLORS.idle.primary, transparent: true, opacity: 0.45 })
    );
    ring2.rotation.y = Math.PI / 4;
    scene.add(ring2);

    // Particle halo
    const particleCount = 160;
    const positions = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount; i++) {
      const r = 2.0 + Math.random() * 0.9;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      positions[i * 3 + 2] = r * Math.cos(phi);
    }
    const partGeo = new THREE.BufferGeometry();
    partGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const partMat = new THREE.PointsMaterial({ color: 0xf5b700, size: 0.045, transparent: true, opacity: 0.75 });
    const particles = new THREE.Points(partGeo, partMat);
    scene.add(particles);

    let rafId = 0;
    const clock = new THREE.Clock();

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const dt = clock.getDelta();
      const t = clock.elapsedTime;
      const palette = STATE_COLORS[stateRef.current] || STATE_COLORS.idle;
      const lvl = Math.min(1, levelRef.current * 2.5);

      coreMat.color.lerp(new THREE.Color(palette.primary), 0.08);
      innerMat.color.lerp(new THREE.Color(palette.secondary), 0.08);
      ringMat.color.lerp(new THREE.Color(palette.secondary), 0.08);
      partMat.color.lerp(new THREE.Color(palette.primary), 0.08);

      const pulse = 1 + Math.sin(t * 2.4) * 0.04 + lvl * 0.28;
      coreMesh.scale.setScalar(pulse);
      innerMesh.scale.setScalar(1 + lvl * 0.35);

      coreMesh.rotation.y += dt * 0.45 * palette.speed;
      coreMesh.rotation.x += dt * 0.22 * palette.speed;
      innerMesh.rotation.y -= dt * 0.85 * palette.speed;
      innerMesh.rotation.z += dt * 0.4 * palette.speed;
      ring1.rotation.z += dt * 0.55 * palette.speed;
      ring2.rotation.x -= dt * 0.4 * palette.speed;
      particles.rotation.y += dt * 0.18 * palette.speed;

      renderer.render(scene, camera);
    };

    animate();

    const handleResize = () => {
      if (!el) return;
      const w = el.clientWidth || 260;
      const h = el.clientHeight || 260;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      cancelAnimationFrame(rafId);
      coreGeo.dispose();
      coreMat.dispose();
      innerGeo.dispose();
      innerMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      partGeo.dispose();
      partMat.dispose();
      renderer.dispose();
    };
  }, []);

  return <div ref={containerRef} className="w-full h-full min-h-[220px]" />;
};

