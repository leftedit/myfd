// First-person controller with late-90s feel: Quake-style acceleration/friction,
// step-up for stairs, gravity, head bob, crouch. No jumping — this is an explorer.

import * as THREE from 'three';
import { World } from './world';

export interface InputState {
  forward: number; // -1..1
  strafe: number; // -1..1 (right positive)
  run: boolean;
  crouch: boolean;
}

const RADIUS = 0.28;
const STAND_HEIGHT = 1.75;
const CROUCH_HEIGHT = 1.1;
const EYE_STAND = 1.62;
const EYE_CROUCH = 1.0;
const STEP = 0.42;
const GRAVITY = 18;
const WALK = 2.7;
const RUN = 6.8;
const CROUCH_SPEED = 1.3;
const ACCEL = 10;
const FRICTION = 7;

export class Player {
  pos = new THREE.Vector3(); // feet
  vel = new THREE.Vector3();
  yaw = 0; // radians, 0 = facing -Z (north)
  pitch = 0;
  onGround = true;
  crouching = false;
  private eyeHeight = EYE_STAND;
  private stepSmooth = 0; // camera lags behind sudden step-ups
  private bobPhase = 0;
  private stepAcc = 0;
  private lastStepPhase = 0;
  noclip = false;

  /** Fired each time a foot lands. */
  onFootstep: ((running: boolean) => void) | null = null;

  constructor(private world: World) {}

  setLook(dx: number, dy: number, sensitivity: number) {
    this.yaw -= dx * sensitivity;
    this.pitch -= dy * sensitivity;
    const lim = Math.PI / 2 - 0.05;
    this.pitch = Math.max(-lim, Math.min(lim, this.pitch));
  }

  update(dt: number, input: InputState) {
    const w = this.world;
    // Crouch: only stand up if there is headroom
    if (input.crouch) this.crouching = true;
    else if (this.crouching && !w.blocked(this.pos.x, this.pos.z, RADIUS, this.pos.y + STEP, this.pos.y + STAND_HEIGHT))
      this.crouching = false;
    const height = this.crouching ? CROUCH_HEIGHT : STAND_HEIGHT;

    // Wish direction from input, in the horizontal plane
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    const fx = -sin, fz = -cos; // forward
    const rx = cos, rz = -sin; // right
    let wx = fx * input.forward + rx * input.strafe;
    let wz = fz * input.forward + rz * input.strafe;
    const wl = Math.hypot(wx, wz);
    if (wl > 0) { wx /= wl; wz /= wl; }
    const maxSpeed = this.crouching ? CROUCH_SPEED : input.run ? RUN : WALK;

    if (this.noclip) {
      const fly = 8 * (input.run ? 2 : 1);
      this.pos.x += (wx * fly) * dt;
      this.pos.z += (wz * fly) * dt;
      this.pos.y += -Math.sin(this.pitch) * 0 + (input.forward * Math.sin(this.pitch) * fly) * dt;
      return;
    }

    // Friction (ground only)
    if (this.onGround) {
      const speed = Math.hypot(this.vel.x, this.vel.z);
      if (speed > 0) {
        const drop = Math.max(speed, 0.8) * FRICTION * dt;
        const ns = Math.max(0, speed - drop) / speed;
        this.vel.x *= ns;
        this.vel.z *= ns;
      }
    }
    // Acceleration (Quake: accelerate along wishdir up to maxSpeed)
    const cur = this.vel.x * wx + this.vel.z * wz;
    const add = maxSpeed - cur;
    if (add > 0 && wl > 0) {
      const a = Math.min(ACCEL * maxSpeed * dt * (this.onGround ? 1 : 0.15), add);
      this.vel.x += wx * a;
      this.vel.z += wz * a;
    }

    // Horizontal move, axis-separated so we slide along walls
    const y0 = this.pos.y + STEP;
    const y1 = this.pos.y + height;
    const nx = this.pos.x + this.vel.x * dt;
    if (!w.blocked(nx, this.pos.z, RADIUS, y0, y1)) this.pos.x = nx;
    else this.vel.x = 0;
    const nz = this.pos.z + this.vel.z * dt;
    if (!w.blocked(this.pos.x, nz, RADIUS, y0, y1)) this.pos.z = nz;
    else this.vel.z = 0;

    // Vertical: step up onto ground within STEP, otherwise fall
    const ground = w.groundAt(this.pos.x, this.pos.z, RADIUS * 0.7, this.pos.y + STEP);
    if (ground > this.pos.y + 0.001 && this.vel.y <= 0) {
      this.stepSmooth -= ground - this.pos.y;
      this.pos.y = ground;
      this.vel.y = 0;
      this.onGround = true;
    } else if (ground > this.pos.y - 0.05 && this.vel.y <= 0) {
      // Stick to slopes/stairs going down
      this.stepSmooth -= ground - this.pos.y;
      this.pos.y = ground;
      this.vel.y = 0;
      this.onGround = true;
    } else {
      this.onGround = false;
      this.vel.y -= GRAVITY * dt;
      this.pos.y += this.vel.y * dt;
      if (this.pos.y <= ground) {
        this.pos.y = ground;
        this.vel.y = 0;
        this.onGround = true;
      }
      if (this.pos.y < -20) this.pos.y = 0; // safety
    }
    this.stepSmooth *= Math.exp(-14 * dt);
    if (Math.abs(this.stepSmooth) > 0.6) this.stepSmooth = Math.sign(this.stepSmooth) * 0.6;

    // Head bob + footsteps
    const hs = Math.hypot(this.vel.x, this.vel.z);
    if (this.onGround && hs > 0.4) {
      this.bobPhase += dt * hs * 2.2;
      this.stepAcc += dt * hs * 3.6; // quicker, lighter steps than the head bob
      const stepPhase = Math.floor(this.stepAcc / Math.PI);
      if (stepPhase !== this.lastStepPhase) {
        this.lastStepPhase = stepPhase;
        this.onFootstep?.(input.run && !this.crouching);
      }
    } else {
      this.bobPhase += (Math.round(this.bobPhase / Math.PI) * Math.PI - this.bobPhase) * Math.min(1, dt * 8);
    }
    const targetEye = this.crouching ? EYE_CROUCH : EYE_STAND;
    this.eyeHeight += (targetEye - this.eyeHeight) * Math.min(1, dt * 10);
  }

  speed(): number {
    return Math.hypot(this.vel.x, this.vel.z);
  }

  applyCamera(cam: THREE.PerspectiveCamera) {
    const bob = Math.abs(Math.sin(this.bobPhase)) * 0.04 * Math.min(1, this.speed() / 3);
    const sway = Math.cos(this.bobPhase) * 0.015 * Math.min(1, this.speed() / 3);
    cam.position.set(
      this.pos.x + Math.cos(this.yaw) * sway,
      this.pos.y + this.eyeHeight + this.stepSmooth + bob,
      this.pos.z - Math.sin(this.yaw) * sway,
    );
    cam.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }
}
