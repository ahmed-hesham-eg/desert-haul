// What a surface actually costs, from the build's own power and drag constants.
const wheelP = 456000 * 0.92;              // heavy engine 456 kW x driveline efficiency
const drag = (v) => 0.5 * 1.225 * 5.5 * v * v;
const roll = (v, crr) => crr * 40000 * 9.81;
function top(crr) { let v = 1; for (; v < 60; v += 0.001) if ((roll(v, crr) + drag(v)) * v > wheelP) return v - 0.001; return v; }
for (const crr of [0.0055, 0.02, 0.03, 0.055, 0.10, 0.15, 0.30]) {
  const v = top(crr);
  console.log('Crr ' + crr.toFixed(4) + '  (' + (crr / 0.0055).toFixed(1) + 'x road)   top speed ' + (v * 3.6).toFixed(1) + ' km/h');
}
// force available at 60 km/h in top gear, for the "can it hold 60" question
const wheelRpm = (16.667 / (2 * Math.PI * 0.52)) * 60;
console.log('\nat 60 km/h the engine is at ' + Math.round(wheelRpm * 2.71) + ' rpm; rolling at Crr 0.03 needs ' +
  Math.round(0.03 * 40000 * 9.81 + drag(16.667)) + ' N against about 12,500 N of tractive force');
