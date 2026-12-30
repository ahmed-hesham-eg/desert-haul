# Byte-compare the live files against the local build. A corrupt loose object would ship a
# truncated file that still parses, so the deploy is only done when these match.
import hashlib, sys, urllib.request
BASE = 'https://ahmed-hesham-eg.github.io/desert-haul/'
FILES = sys.argv[1:] or ['src/controls.js', 'sw.js', 'assets/engine.ogg', 'assets/tyre.ogg', 'bundle.js', 'index.html']
ok = True
for f in FILES:
    try:
        live = urllib.request.urlopen(BASE + f + '?v=' + hashlib.md5(str(__import__('time').time()).encode()).hexdigest(), timeout=30).read()
    except Exception as e:
        print('%-22s LIVE FETCH FAILED %s' % (f, e)); ok = False; continue
    local = open(f, 'rb').read()
    same = hashlib.sha256(live).hexdigest() == hashlib.sha256(local).hexdigest()
    print('%-22s local %8d  live %8d  %s' % (f, len(local), len(live), 'MATCH' if same else 'MISMATCH'))
    ok = ok and same
print('ALL MATCH' if ok else 'MISMATCH PRESENT')
