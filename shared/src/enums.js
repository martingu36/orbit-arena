"use strict";
/**
 * Canonical identifiers shared by the server, client, and test harnesses.
 *
 * Enum values are numeric so they can be stored in compact Colyseus schema
 * fields (`uint8`). Never persist or transmit the enum *name*; use the value.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.TEAM_IDS = exports.ALL_GAME_MODES = exports.ALL_POWER_UP_IDS = exports.ALL_WEAPON_IDS = exports.ALL_CHASSIS_IDS = exports.PickupKind = exports.DestructibleKind = exports.ProjectileKind = exports.SocketSlot = exports.TeamId = exports.MatchPhase = exports.GameMode = exports.PowerUpId = exports.RecoilLevel = exports.WeaponCategory = exports.WeaponId = exports.ChassisId = void 0;
exports.isTeamMode = isTeamMode;
var ChassisId;
(function (ChassisId) {
    ChassisId[ChassisId["Standard"] = 0] = "Standard";
    ChassisId[ChassisId["Scout"] = 1] = "Scout";
    ChassisId[ChassisId["Heavy"] = 2] = "Heavy";
})(ChassisId || (exports.ChassisId = ChassisId = {}));
var WeaponId;
(function (WeaponId) {
    WeaponId[WeaponId["BasePistol"] = 0] = "BasePistol";
    WeaponId[WeaponId["Shotgun"] = 1] = "Shotgun";
    WeaponId[WeaponId["MachineGun"] = 2] = "MachineGun";
    WeaponId[WeaponId["SniperRifle"] = 3] = "SniperRifle";
    WeaponId[WeaponId["MissileLauncher"] = 4] = "MissileLauncher";
    WeaponId[WeaponId["GrenadeLauncher"] = 5] = "GrenadeLauncher";
    WeaponId[WeaponId["LaserCannon"] = 6] = "LaserCannon";
    WeaponId[WeaponId["CircularSaw"] = 7] = "CircularSaw";
})(WeaponId || (exports.WeaponId = WeaponId = {}));
var WeaponCategory;
(function (WeaponCategory) {
    WeaponCategory[WeaponCategory["Ballistic"] = 0] = "Ballistic";
    WeaponCategory[WeaponCategory["Explosive"] = 1] = "Explosive";
    WeaponCategory[WeaponCategory["Special"] = 2] = "Special";
    WeaponCategory[WeaponCategory["Melee"] = 3] = "Melee";
})(WeaponCategory || (exports.WeaponCategory = WeaponCategory = {}));
var RecoilLevel;
(function (RecoilLevel) {
    RecoilLevel[RecoilLevel["None"] = 0] = "None";
    RecoilLevel[RecoilLevel["Low"] = 1] = "Low";
    RecoilLevel[RecoilLevel["Medium"] = 2] = "Medium";
    RecoilLevel[RecoilLevel["High"] = 3] = "High";
})(RecoilLevel || (exports.RecoilLevel = RecoilLevel = {}));
var PowerUpId;
(function (PowerUpId) {
    PowerUpId[PowerUpId["Repair"] = 0] = "Repair";
    PowerUpId[PowerUpId["Overdrive"] = 1] = "Overdrive";
    PowerUpId[PowerUpId["MagneticShield"] = 2] = "MagneticShield";
    PowerUpId[PowerUpId["Multiplier"] = 3] = "Multiplier";
})(PowerUpId || (exports.PowerUpId = PowerUpId = {}));
var GameMode;
(function (GameMode) {
    GameMode[GameMode["FFA"] = 0] = "FFA";
    GameMode[GameMode["TDM"] = 1] = "TDM";
    GameMode[GameMode["GunGame"] = 2] = "GunGame";
})(GameMode || (exports.GameMode = GameMode = {}));
var MatchPhase;
(function (MatchPhase) {
    MatchPhase[MatchPhase["Waiting"] = 0] = "Waiting";
    MatchPhase[MatchPhase["Warmup"] = 1] = "Warmup";
    MatchPhase[MatchPhase["Active"] = 2] = "Active";
    MatchPhase[MatchPhase["SuddenDeath"] = 3] = "SuddenDeath";
    MatchPhase[MatchPhase["Results"] = 4] = "Results";
})(MatchPhase || (exports.MatchPhase = MatchPhase = {}));
var TeamId;
(function (TeamId) {
    TeamId[TeamId["None"] = 0] = "None";
    TeamId[TeamId["Blue"] = 1] = "Blue";
    TeamId[TeamId["Red"] = 2] = "Red";
})(TeamId || (exports.TeamId = TeamId = {}));
var SocketSlot;
(function (SocketSlot) {
    SocketSlot[SocketSlot["Front"] = 0] = "Front";
    SocketSlot[SocketSlot["Left"] = 1] = "Left";
    SocketSlot[SocketSlot["Right"] = 2] = "Right";
    SocketSlot[SocketSlot["Rear"] = 3] = "Rear";
})(SocketSlot || (exports.SocketSlot = SocketSlot = {}));
var ProjectileKind;
(function (ProjectileKind) {
    ProjectileKind[ProjectileKind["Bullet"] = 0] = "Bullet";
    ProjectileKind[ProjectileKind["Explosive"] = 1] = "Explosive";
    ProjectileKind[ProjectileKind["Grenade"] = 2] = "Grenade";
    ProjectileKind[ProjectileKind["Beam"] = 3] = "Beam";
    ProjectileKind[ProjectileKind["Saw"] = 4] = "Saw";
})(ProjectileKind || (exports.ProjectileKind = ProjectileKind = {}));
var DestructibleKind;
(function (DestructibleKind) {
    DestructibleKind[DestructibleKind["SupplyCrate"] = 0] = "SupplyCrate";
    DestructibleKind[DestructibleKind["PlasmaBarrel"] = 1] = "PlasmaBarrel";
})(DestructibleKind || (exports.DestructibleKind = DestructibleKind = {}));
var PickupKind;
(function (PickupKind) {
    PickupKind[PickupKind["None"] = 0] = "None";
    PickupKind[PickupKind["Weapon"] = 1] = "Weapon";
    PickupKind[PickupKind["PowerUp"] = 2] = "PowerUp";
})(PickupKind || (exports.PickupKind = PickupKind = {}));
exports.ALL_CHASSIS_IDS = [
    ChassisId.Standard,
    ChassisId.Scout,
    ChassisId.Heavy,
];
exports.ALL_WEAPON_IDS = [
    WeaponId.BasePistol,
    WeaponId.Shotgun,
    WeaponId.MachineGun,
    WeaponId.SniperRifle,
    WeaponId.MissileLauncher,
    WeaponId.GrenadeLauncher,
    WeaponId.LaserCannon,
    WeaponId.CircularSaw,
];
exports.ALL_POWER_UP_IDS = [
    PowerUpId.Repair,
    PowerUpId.Overdrive,
    PowerUpId.MagneticShield,
    PowerUpId.Multiplier,
];
exports.ALL_GAME_MODES = [
    GameMode.FFA,
    GameMode.TDM,
    GameMode.GunGame,
];
exports.TEAM_IDS = [TeamId.Blue, TeamId.Red];
function isTeamMode(mode) {
    return mode === GameMode.TDM;
}
//# sourceMappingURL=enums.js.map