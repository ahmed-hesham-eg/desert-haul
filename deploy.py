import base64, json, os, sys, urllib.request, urllib.error, mimetypes

TOKEN_PATH = '/home/sandbox/.vault/github-pages-deploy-token-9b77bf/password'
OWNER, REPO = 'ahmed-hesham-eg', 'desert-haul'
ROOT = '/workspace/tp-fresh'

token = open(TOKEN_PATH).read().strip()

def api(method, path, body=None):
    url = 'https://api.github.com' + path
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header('Authorization', 'token ' + token)
    req.add_header('Accept', 'application/vnd.github+json')
    req.add_header('Content-Type', 'application/json')
    try:
        with urllib.request.urlopen(req) as r:
            return json.loads(r.read().decode() or '{}')
    except urllib.error.HTTPError as e:
        msg = e.read().decode()
        raise SystemExit('%s %s -> %s %s' % (method, path, e.code, msg[:400]))

FILES = [
    'index.html', 'bundle.js', 'README.md', 'LICENSES.md', 'manifest.webmanifest', 'sw.js',
    'assets/icon-192.png', 'assets/icon-512.png',
    'assets/sky.jpg', 'assets/semi.glb', 'assets/cab-interior.glb', 'assets/scania-v8.glb', 'assets/semi_trailer_v2.glb', 'assets/asp_d.webp', 'assets/asp_n.webp', 'assets/asp_a.webp',
    'assets/sand_d.webp', 'assets/sand_n.webp', 'assets/sand_r.webp',
    'assets/engine.ogg', 'assets/tyre.ogg', 'assets/brake-friction-light.ogg', 'assets/brake-friction-hard.ogg', 'assets/air-leak.ogg', 'assets/air-compressor.ogg',
    # the three files that were missing on live and made QA report no wind hiss, no brake squeal
    # and no air release. They exist in public/assets and would have been left behind by a deploy
    # that used the old list: any new file has to be added here or it never reaches the site.
    'assets/brake-air-release.ogg', 'assets/brake-squeal-loop.ogg', 'assets/tyre-scrub.ogg', 'assets/wind-hiss-loop.ogg', 'assets/impact-metal.ogg', 'assets/impact-car.ogg', 'assets/impact-barrier.ogg', 'assets/wind-roar-loop.ogg', 'assets/road-noise-loop.ogg',
    'assets/basis/basis_transcoder.js', 'assets/basis/basis_transcoder.wasm',
    'src/index.html', 'src/main.js', 'src/world.js', 'src/truck.js', 'src/veh.js',
    'src/interior.js', 'src/cabkit.js', 'src/controls.js', 'src/wheel.js', 'src/wheelsplit.js',
    'src/driveline.js', 'src/road.js', 'src/track.js', 'src/version.js',
    # These three were MISSING from this list while main.js imported them: the repo could not
    # rebuild the bundle it was serving. The FILES check only validates referenced ASSETS, not
    # module imports, so it failed closed on every missing asset and silently on every missing
    # module. Add any new src/*.js here at the same time as the import.
    'src/mirrors.js', 'src/lamps.js', 'src/minimap.js',
    'src/jobs.js', 'src/run.js',
    'assets/ui/hud.css', 'assets/ui/hud.js', 'assets/ui/garage.css', 'assets/ui/garage.js',
]

# --- the list must match the tree ---------------------------------------------------
# The three audio files existed, the game requested them, and FILES did not contain them, so
# a deploy shipped a site with three 404s while every table said the audio was fine. That was
# invisible from the tree. This check FAILS CLOSED: if it cannot run, nothing is uploaded.
try:
    _missing = [f for f in FILES if not os.path.exists(os.path.join(ROOT, f))]
    if _missing:
        raise SystemExit('deploy aborted: %d file(s) in FILES do not exist:' % len(_missing) + ' ' + ', '.join(_missing))
    import re as _re
    _pat = _re.compile(r'[./](assets/[A-Za-z0-9_./-]+)')
    _refs = set()
    for _f in ('index.html', 'bundle.js', 'sw.js'):
        _p = os.path.join(ROOT, _f)
        if os.path.exists(_p):
            _refs.update(_pat.findall(open(_p, 'r', errors='ignore').read()))
    # a trailing slash is a directory path (setTranscoderPath('./assets/basis/')), not a file
    _unlisted = sorted(r for r in _refs if not r.endswith('/') and r not in FILES)
    if _unlisted:
        raise SystemExit('deploy aborted: the build references %d file(s) not in FILES:' % len(_unlisted) + ' ' + ', '.join(_unlisted))
    print('list check: %d entries on disk, every referenced asset listed' % len(FILES))
except SystemExit:
    raise
except Exception as _e:
    raise SystemExit('deploy aborted: the FILES check itself failed (%s) - failing closed' % _e)

tree = []
total = 0

# An empty repository rejects the git data API, so make the first commit through the contents API.
try:
    head = api('GET', '/repos/%s/%s/git/ref/heads/main' % (OWNER, REPO))['object']['sha']
    print('existing head', head)
except SystemExit:
    seed = api('PUT', '/repos/%s/%s/contents/README.md' % (OWNER, REPO), {
        'message': 'init',
        'content': base64.b64encode(open(os.path.join(ROOT, 'README.md'), 'rb').read()).decode(),
    })
    head = seed['commit']['sha']
    print('seed commit', head)

for rel in FILES:
    p = os.path.join(ROOT, rel)
    raw = open(p, 'rb').read()
    total += len(raw)
    blob = api('POST', '/repos/%s/%s/git/blobs' % (OWNER, REPO),
               {'content': base64.b64encode(raw).decode(), 'encoding': 'base64'})
    mode = '100755' if rel.endswith('.wasm') else '100644'
    tree.append({'path': rel, 'mode': mode, 'type': 'blob', 'sha': blob['sha']})
    print('blob', rel, len(raw))

t = api('POST', '/repos/%s/%s/git/trees' % (OWNER, REPO), {'tree': tree})
c = api('POST', '/repos/%s/%s/git/commits' % (OWNER, REPO),
        {'message': 'Phase 0: desert truck driving prototype', 'tree': t['sha'], 'parents': [head]})
api('PATCH', '/repos/%s/%s/git/refs/heads/main' % (OWNER, REPO), {'sha': c['sha'], 'force': True})
print('commit', c['sha'], 'files', len(FILES), 'bytes', total)

try:
    r = api('POST', '/repos/%s/%s/pages' % (OWNER, REPO), {'source': {'branch': 'main', 'path': '/'}})
    print('pages created', r.get('html_url'))
except SystemExit as e:
    print('pages:', e)
    r = api('GET', '/repos/%s/%s/pages' % (OWNER, REPO))
    print('pages existing', r.get('status'), r.get('html_url'))
