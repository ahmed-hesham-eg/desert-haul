# Assets and licences

| Asset | Source | Licence |
|---|---|---|
| Semi truck + trailer model (`assets/semi.glb`, LOD1, 23,928 tris measured) | tevy.dev "Semi Truck and Trailer" v1 (https://tevy.dev/models/semi-truck/v1/lod1.glb) | CC0 1.0 |
| Truck cabin interior (`assets/cab-interior.glb`, light tier, 16,828 tris, 1.1 MB) | Grab3D "Truck Cabin Interior" (https://grab3d.com/models/vehicles/truck-cabin-interior/), downloaded 2026-12-29 | CC0 1.0, no attribution required |
| Scania R440 truck with interior (`assets/scania-v8.glb`, 204,840 tris, 10.8 MB) - **shipped, this is the truck on the live build** | Sketchfab "Scania R440" by **zairiq-123** (https://sketchfab.com/3d-models/scania-r440-02b3b13f266f464681b2e5fe03e582d7); downloaded from r34maxpro's re-upload "Scania Truck+Interior" (https://sketchfab.com/3d-models/scania-truckinterior-61fb8e301ea34f92a0b7e8bfc38ed7b4), 2026-12-29 | **CC BY 4.0** (https://creativecommons.org/licenses/by/4.0/) - attribution required. Credit shown in the build: "Scania R440 by zairiq-123, CC BY 4.0, via Sketchfab - modified: atlases split, wheels and needles separated, gauge faces repainted, interior details added." **Changes made:** atlases split into separate textures; wheels and gauge needles separated from the body mesh; gauge faces repainted (new cluster face and centre display); interior details added (centre display, cab fit). |
| Engine loop (`assets/engine.ogg`, 9.0 s, 71 KB, mono 48 kHz Ogg Vorbis) | BigSoundBank sound #967 "Big diesel engine" by Joseph SARDIN (https://bigsoundbank.com/big-diesel-engine-s0967.html), 50 s field recording cut to a 9 s seamless loop (0.35 s equal-power crossfade), firing note ~33 Hz | CC0 1.0 public domain - no attribution required; credit kept anyway: "Big diesel engine by Joseph SARDIN, CC0, via BigSoundBank" |
| Air release (`assets/air.ogg`, 3.00 s, 16 KB) | Freesound sound 457294 by **brunoboselli** (https://freesound.org/s/457294/), first 3.00 s | **CC0 1.0** - no attribution required |
| Tyre / road noise loop (`assets/tyre.ogg`, 4.0 s, 35 KB, mono 48 kHz Ogg Vorbis) | Freesound sound 685233 by **felix.blume**, "Car driving at fast speed on dirt road" (https://freesound.org/s/685233/), 4.0 s taken from 8.0 s with 0.10 s fades at each end | **CC0 1.0** (https://creativecommons.org/publicdomain/zero/1.0/) - no attribution required |
| Worn asphalt PBR set (`assets/asp_*.webp`, from 1k JPGs) | Poly Haven "worn_asphalt" (https://polyhaven.com/a/worn_asphalt) | CC0 |
| Dense sand PBR set (`assets/sand_*.webp`, from 1k JPGs) | Poly Haven "dense_sand" (https://polyhaven.com/a/dense_sand) | CC0 |
| Sky (`assets/sky.jpg`, 2k equirect) | tevy.dev "Golden Hour" (https://tevy.dev/skies/golden-hour) | CC0 1.0 |
| three.js r170 (`bundle.js`) | https://threejs.org | MIT |
| Basis/KTX2 transcoder (`assets/basis/`) | Binomial / three.js examples | Apache-2.0 |
| meshopt decoder (in `bundle.js`) | https://github.com/zeux/meshoptimizer | MIT |

Truck file sha256 (the file actually shipped, `assets/scania-v8.glb`): 72437e1a20a4f2714a25fb013441b35db7a3ed34ce5d765b9d80f769ead22ca0
(the previous record carried 67975fe9... against a filename that did not exist - both corrected 2026-12-30)
