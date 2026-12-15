/**
 * Canonical identifiers shared by the server, client, and test harnesses.
 *
 * Enum values are numeric so they can be stored in compact Colyseus schema
 * fields (`uint8`). Never persist or transmit the enum *name*; use the value.
 */
export declare enum ChassisId {
    Standard = 0,
    Scout = 1,
    Heavy = 2
}
export declare enum WeaponId {
    BasePistol = 0,
    Shotgun = 1,
    MachineGun = 2,
    SniperRifle = 3,
    MissileLauncher = 4,
    GrenadeLauncher = 5,
    LaserCannon = 6,
    CircularSaw = 7
}
export declare enum WeaponCategory {
    Ballistic = 0,
    Explosive = 1,
    Special = 2,
    Melee = 3
}
export declare enum RecoilLevel {
    None = 0,
    Low = 1,
    Medium = 2,
    High = 3
}
export declare enum PowerUpId {
    Repair = 0,
    Overdrive = 1,
    MagneticShield = 2,
    Multiplier = 3
}
export declare enum GameMode {
    FFA = 0,
    TDM = 1,
    GunGame = 2
}
export declare enum MatchPhase {
    Waiting = 0,
    Warmup = 1,
    Active = 2,
    SuddenDeath = 3,
    Results = 4
}
export declare enum TeamId {
    None = 0,
    Blue = 1,
    Red = 2
}
export declare enum SocketSlot {
    Front = 0,
    Left = 1,
    Right = 2,
    Rear = 3
}
export declare enum ProjectileKind {
    Bullet = 0,
    Explosive = 1,
    Grenade = 2,
    Beam = 3,
    Saw = 4
}
export declare enum DestructibleKind {
    SupplyCrate = 0,
    PlasmaBarrel = 1
}
export declare enum PickupKind {
    None = 0,
    Weapon = 1,
    PowerUp = 2
}
export declare const ALL_CHASSIS_IDS: readonly ChassisId[];
export declare const ALL_WEAPON_IDS: readonly WeaponId[];
export declare const ALL_POWER_UP_IDS: readonly PowerUpId[];
export declare const ALL_GAME_MODES: readonly GameMode[];
export declare const TEAM_IDS: readonly TeamId[];
export declare function isTeamMode(mode: GameMode): boolean;
//# sourceMappingURL=enums.d.ts.map