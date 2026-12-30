// The road's own numbers, in one place.
//
// These used to be written out three times: world.js had ROAD_W and SHOULDER_W for the
// geometry, track.js had WIDTH and SHOULDER for the test track, and truck.js compared
// |pos.x| against a hand-written 5.6 for the offroad test. Three copies of one number is
// three chances for the physics to disagree with the thing it is standing on.
export const ROAD_W = 8.4;                 // asphalt width, metres
export const SHOULDER_W = 2.0;             // gravel verge each side, metres
// Past the verge the truck is on sand: grip drops and the ride gets rough. Measured from the
// centre line, so the asphalt edge is ROAD_W/2 = 4.2 and the verge ends at 6.2.
export const OFFROAD_X = ROAD_W / 2 + SHOULDER_W;
