import RAPIER from '@dimforge/rapier3d-compat';
import { CART_HALF_X, CART_HALF_Z, CART_SPEED, OX_HALF_X, OX_HALF_Z, OX_OFFSET_Z, PLAYER_RADIUS, PLAYER_SPEED, PLAYER_SPRINT_SPEED, WALK_LIMIT_X, resolvePlayer } from '@forge/shared';

/**
 * Local physics: a Rapier kinematic character controller for the local player,
 * static road-boundary walls and the (moving) cart / ox colliders.
 * Rapier is initialised via WebAssembly (`-compat` bundles the wasm inline).
 */
export class LocalPhysics {
  private world: RAPIER.World;
  private body: RAPIER.RigidBody;
  private collider: RAPIER.Collider;
  private controller: RAPIER.KinematicCharacterController;
  private cartCollider: RAPIER.Collider;
  private oxCollider: RAPIER.Collider;

  static async create(): Promise<LocalPhysics> {
    await RAPIER.init();
    return new LocalPhysics();
  }

  private constructor() {
    this.world = new RAPIER.World({ x: 0, y: 0, z: 0 });

    // road boundary walls (very long along Z)
    const L = 100000;
    for (const side of [-1, 1]) {
      const wall = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(side * (WALK_LIMIT_X + 1), 1, 0));
      this.world.createCollider(RAPIER.ColliderDesc.cuboid(1, 2, L), wall);
    }

    const mk = (hx: number, hz: number) => {
      const b = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, 1, 0));
      return this.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, 1, hz), b);
    };
    this.cartCollider = mk(CART_HALF_X, CART_HALF_Z);
    this.oxCollider = mk(OX_HALF_X, OX_HALF_Z);

    this.body = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, 0.5, -4));
    this.collider = this.world.createCollider(RAPIER.ColliderDesc.capsule(0.3, PLAYER_RADIUS), this.body);
    this.controller = this.world.createCharacterController(0.02);
    this.controller.setSlideEnabled(true);
    this.world.step();
  }

  get position(): { x: number; z: number } {
    const t = this.body.translation();
    return { x: t.x, z: t.z };
  }

  teleport(x: number, z: number): void {
    this.body.setTranslation({ x, y: 0.5, z }, true);
  }

  /** Moves the cart colliders to the (predicted) cart position. Call once per frame before `move`. */
  syncCart(cartZ: number): void {
    this.cartCollider.setTranslation({ x: 0, y: 1, z: cartZ });
    this.oxCollider.setTranslation({ x: 0, y: 1, z: cartZ + OX_OFFSET_Z });
    this.world.step(); // refreshes the query pipeline
  }

  /** Apply movement intent (axes in world space) for `dt` seconds with collision. */
  move(dx: number, dz: number, dt: number, cartZ: number, sprint = false): { x: number; z: number } {
    const len = Math.hypot(dx, dz);
    if (len > 1) {
      dx /= len;
      dz /= len;
    }
    const speed = sprint ? PLAYER_SPRINT_SPEED : PLAYER_SPEED;
    this.controller.computeColliderMovement(this.collider, { x: dx * speed * dt, y: 0, z: dz * speed * dt });
    const m = this.controller.computedMovement();
    const t = this.body.translation();
    const p = { x: t.x + m.x, z: t.z + m.z };
    resolvePlayer(p, cartZ); // same rules as server (leash etc.)
    this.body.setTranslation({ x: p.x, y: 0.5, z: p.z }, true);
    return p;
  }
}
